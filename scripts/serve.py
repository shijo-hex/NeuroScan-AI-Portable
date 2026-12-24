"""Supervise this copy's two loopback services. Ctrl+C closes only our children."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import threading
import uvicorn
import json
import urllib.request
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
base = os.environ["VITE_API_BASE_URL"].rstrip("/")
url = urlsplit(base)
ui_port = int(os.environ["MRI_UI_PORT"])
if (url.scheme != "http" or url.hostname not in ("127.0.0.1", "localhost")
        or not url.port or url.path or url.username or url.query or url.fragment):
    raise SystemExit("Use a loopback http API URL with an explicit port.")
if not 1024 <= ui_port <= 65535 or url.port == ui_port:
    raise SystemExit("Choose two different valid ports.")
ui = f"http://localhost:{ui_port}"
os.environ["MRI_ORIGINS"] = f"{ui},http://127.0.0.1:{ui_port}"
for port in (url.port, ui_port):
    for host in ("127.0.0.1", "::1"):
        try:
            with socket.create_connection((host, port), timeout=.25):
                raise SystemExit(f"Port {port} is busy. Choose -ApiPort and -UiPort. No servers started.")
        except OSError:
            pass

children = []
local = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def wait(endpoint, backend=False):
    for _ in range(180):
        if not worker.is_alive() or any(c.poll() is not None for c in children):
            raise RuntimeError("A service exited during startup.")
        try:
            with local.open(endpoint, timeout=2) as r:
                if not backend:
                    return
                data = json.load(r)
                if data["status"] == "ready" and all(data[k] for k in ("models_loaded","ensemble","gradcam")):
                    print("Inference ready on",data["device"])
                    return
        except urllib.error.HTTPError as exc:
            raise RuntimeError("Service unavailable. Verify hashes, environment and device.") from exc
        except OSError:
            pass
        time.sleep(.5)
    raise RuntimeError("Startup timed out.")


server = uvicorn.Server(uvicorn.Config("backend.main:app", host="127.0.0.1",port=url.port,
                                       workers=1,access_log=False))
worker = threading.Thread(target=server.run,daemon=True)
worker.start()
stop = ROOT / ".runtime" / f"stop-{url.port}"
stamp = stop.stat().st_mtime_ns if stop.exists() else None
try:
    wait(base + "/api/v1/ready", True)
    children.append(subprocess.Popen([sys.argv[1],"node_modules/vite/bin/vite.js","--host","localhost",
                    "--port",str(ui_port),"--strictPort"],cwd=ROOT/"frontend"))
    wait(ui)
    print(f"Application {ui}\nAPI {base}/docs\nPress Ctrl+C in this window to stop both.")
    while worker.is_alive() and all(c.poll() is None for c in children):
        if stop.exists() and stop.stat().st_mtime_ns != stamp:
            raise KeyboardInterrupt
        time.sleep(1)
    raise RuntimeError("One service stopped.")
except KeyboardInterrupt:
    pass
finally:
    server.should_exit = True
    for child in reversed(children):
        if child.poll() is None:
            child.terminate()
        child.wait(timeout=15)
    worker.join(timeout=20)

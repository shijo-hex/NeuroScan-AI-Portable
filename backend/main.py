import asyncio
import logging
from contextlib import asynccontextmanager
from importlib.metadata import distribution
from uuid import uuid4
from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html, get_redoc_html
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from .config import TITLE, VERSION, DISCLAIMER, WARNING, LIMIT, Settings, Problem
from .routes import router
from .dicom_routes import router as dicom_router
from .service import Service
from .segmentation_routes import router as segmentation_router


def error(request,status,code,message):
    return JSONResponse(dict(request_id=request.state.uid,code=code,message=message),status_code=status)


def create_app(settings=None, factory=Service):
    cfg = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        app.state.settings = cfg
        app.state.slot = asyncio.Lock()
        app.state.service = None
        try:
            app.state.service = await run_in_threadpool(factory,cfg)
        except Exception:
            logging.error("Inference initialization failed. Check device and frozen assets.")
        try:
            yield
        finally:
            app.state.service = None

    api = FastAPI(title=TITLE,version=VERSION,lifespan=lifespan,docs_url=None,redoc_url=None,
        description=f"{DISCLAIMER} {WARNING} {LIMIT} Upload one JPEG or PNG as file, maximum "
                    f"{cfg.max_bytes} bytes, {cfg.max_side} pixels per side, {cfg.max_pixels} pixels total. "
                    "For classic MR use the separate DICOM routes. Examples are illustrative. Check explanations.available before displaying any overlays.")
    api.include_router(router)
    api.include_router(dicom_router)
    api.include_router(segmentation_router)
    assets = distribution("fastapi-offline").locate_file("fastapi_offline/static")
    api.mount("/assets",StaticFiles(directory=assets),name="assets")

    @api.get("/docs",include_in_schema=False)
    async def docs():
        return get_swagger_ui_html(openapi_url="/openapi.json",title=TITLE,
            swagger_js_url="/assets/swagger-ui-bundle.js",swagger_css_url="/assets/swagger-ui.css",
            swagger_favicon_url="/assets/favicon.png",swagger_ui_parameters={"validatorUrl":None})

    @api.get("/redoc",include_in_schema=False)
    async def redoc():
        return get_redoc_html(openapi_url="/openapi.json",title=TITLE,with_google_fonts=False,
            redoc_js_url="/assets/redoc.standalone.js",redoc_favicon_url="/assets/favicon.png")

    @api.exception_handler(Problem)
    async def known(request,exc):
        return error(request,exc.status,exc.code,exc.message)

    @api.exception_handler(RequestValidationError)
    async def invalid(request,exc):
        return error(request,422,"validation","Invalid request parameters.")

    @api.exception_handler(HTTPException)
    async def http_error(request,exc):
        return error(request,exc.status_code,"http_error","Request cannot be served.")

    @api.middleware("http")
    async def protect(request,call_next):
        request.state.uid = str(uuid4())
        origin = request.headers.get("origin")
        try:
            if origin and origin not in cfg.origins and origin!=str(request.base_url).rstrip("/"):
                response = error(request,403,"origin","Origin not allowed.")
            else:
                response = await call_next(request)
        except MemoryError:
            response = error(request,503,"capacity","Insufficient memory.")
        except Exception:
            response = error(request,500,"internal","Processing failed.")
        response.headers["Cache-Control"]="no-store"
        response.headers["X-Request-ID"]=request.state.uid
        response.headers["Content-Security-Policy"]="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'"
        return response

    api.add_middleware(CORSMiddleware,allow_origins=list(cfg.origins),allow_methods=["POST","GET"],
                       allow_headers=["Content-Type"])
    api.add_middleware(TrustedHostMiddleware,allowed_hosts=["localhost","127.0.0.1","testserver"])
    return api


app = create_app()

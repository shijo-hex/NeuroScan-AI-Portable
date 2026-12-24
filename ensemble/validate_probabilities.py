"""Runtime paths and integrity primitives only. Historical dataset tools are excluded."""
import hashlib
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = ("resnet50", "efficientnet_b7")
CONFIG_DIR = (ROOT / os.environ.get("MRI_CONFIG_DIR", "configs")).resolve()
CHECKPOINT_DIR = (ROOT / os.environ.get("MRI_CHECKPOINT_DIR", "checkpoints")).resolve()
OUTPUT_DIR = (ROOT / os.environ.get("MRI_OUTPUT_DIR", "results")).resolve()


def checkpoint_path(spec):
    key = Path(spec["checkpoint"]).relative_to("artifacts/checkpoints")
    return CHECKPOINT_DIR / key


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


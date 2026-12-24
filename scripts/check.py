"""Check native imports and the frozen runtime without constructing a model."""
from pathlib import Path
import sys
import torch
import torchvision
from backend.main import app
from backend.segmentation_routes import Segmenter
from backend.service import verified_config
from ensemble.validate_probabilities import ROOT, checkpoint_path, sha256

for spec in verified_config()["models"].values():
    assert sha256(checkpoint_path(spec)) == spec["sha256"]
print('Segmentation model verified',Segmenter('cpu').version)
for name, module in list(sys.modules.items()):
    if name.split(".")[0] in {"backend","ensemble","training","models","explainability","scripts","segmentation"}:
        assert Path(module.__file__).resolve().is_relative_to(ROOT), name
assert {"/api/v1/dicom/analyze","/api/v1/segment","/api/v1/dicom/segment"} <= app.openapi()["paths"].keys()
print("Local imports, metadata and weights verified", torch.__version__, torchvision.__version__)


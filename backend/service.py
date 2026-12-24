"""One frozen engine and one explainer sharing a single execution lock."""
import base64
import io
import json
import time
import torch
from ensemble.ensemble_inference import EnsembleInference, load_config
from ensemble.validate_probabilities import ROOT, CONFIG_DIR, MODELS, sha256
from ensemble.weighted_ensemble import CLASSES
from explainability.ensemble_explainer import EnsembleExplainer
from explainability.gradcam import InvalidMap
from explainability.visualization import overlay
from .config import Problem
from .images import decode
from .schemas import Prediction, Analysis, Fusion, Explanation

PIN = "b8c8fb4e30475e501828deed880866926e960d8aa8938a5309bca04ca078b7b3"


def verified_config():
    path = ROOT/"artifacts/explainability/gradcam_metadata.json"
    if sha256(path)!=PIN:
        raise ValueError("Unverified Stage 6 metadata")
    hashes = json.loads(path.read_text())["inputs"]
    for name in ("configs/ensemble_config.yaml","configs/gradcam_config.yaml","artifacts/ensemble/ensemble_metadata.json"):
        if sha256(CONFIG_DIR/name.split("/",1)[1] if name.startswith("configs/") else ROOT/name)!=hashes[name]:
            raise ValueError("Configuration drift")
    cfg = load_config()
    if cfg["weights"]!=dict.fromkeys(MODELS,.5):
        raise ValueError("Fusion drift")
    for spec in cfg["models"].values():
        if spec["sha256"]!=hashes[spec["checkpoint"]]:
            raise ValueError("Checkpoint reference mismatch")
    return cfg


def prediction(probs):
    name = max(CLASSES,key=probs.get)
    return Prediction(class_id=CLASSES.index(name),class_name=name,
                      confidence=probs[name],probabilities=probs)


def encode(image):
    stream = io.BytesIO()
    image.save(stream,format="PNG")
    return base64.b64encode(stream.getvalue()).decode("ascii")


class Service:
    def __init__(self, settings):
        self.settings = settings
        self.device = settings.device
        if self.device=="auto":
            self.device = "cuda" if torch.cuda.is_available() else "cpu"
        start = time.perf_counter()
        self.engine = EnsembleInference(verified_config(),device=self.device)
        self.cam = EnsembleExplainer(self.engine)
        self.sync()
        self.load_ms = (time.perf_counter()-start)*1000

    def sync(self):
        if self.device=="cuda":
            torch.cuda.synchronize()

    def ready(self):
        models = all(m in self.engine.models and not self.engine.models[m].training for m in MODELS)
        return dict(models_loaded=models,ensemble=models and callable(self.engine.predict),
                    gradcam=models and all(self.cam.layers.get(m) is not None for m in MODELS),
                    device=self.device)

    def explain(self, image, target):
        images, metadata = {}, {}
        for name in MODELS:
            cam = self.cam.attribute(image,name,target)
            metadata[name] = cam["metadata"]
            images[name+"_overlay"] = encode(overlay(image,cam["normalized"]))
        return Explanation(available=True,target_class=target,status="valid",metadata=metadata,**images)

    def analyze(self, data, mime, include, uid):
        start = time.perf_counter()
        with decode(data,mime,self.settings) as image, self.cam.lock:
            self.sync()
            t = time.perf_counter()
            try:
                result = self.engine.predict(image)
                self.sync()
            except torch.cuda.OutOfMemoryError as exc:
                raise Problem(503,"capacity","Insufficient device memory.") from exc
            elapsed = (time.perf_counter()-t)*1000
            target = result["class"]
            info = Explanation(available=False,target_class=target,status="not_requested")
            duration = 0.
            if include:
                t = time.perf_counter()
                try:
                    info = self.explain(image,target)
                    self.sync()
                except InvalidMap:
                    info.status = "invalid_map"
                except (torch.cuda.OutOfMemoryError,MemoryError):
                    info.status = "capacity"
                except Exception:
                    info.status = "failed"
                duration = (time.perf_counter()-t)*1000
            return Analysis(request_id=uid,status="partial" if include and not info.available else "success",
                prediction=prediction(result["probabilities"]),
                individual_models={m:prediction(result["individual_probabilities"][m]) for m in MODELS},
                ensemble=Fusion(models_agree=not result["disagreement"]),explanations=info,
                processing_time_ms=(time.perf_counter()-start)*1000,prediction_ms=elapsed,gradcam_ms=duration)

"""Inference from frozen checkpoints with model-specific preprocessing."""
from pathlib import Path
from typing import Sequence
import numpy as np
import torch
import yaml
from PIL import Image, ImageOps
from ensemble.weighted_ensemble import CLASSES, CLASS_TO_INDEX, fuse
from ensemble.validate_probabilities import CONFIG_DIR, checkpoint_path, sha256, MODELS
from models.resnet50 import build_resnet50
from models.efficientnet_b7 import build_efficientnet_b7
from training.dataset import make_transform

def load_config(path: Path = CONFIG_DIR / "ensemble_config.yaml") -> dict:
    config = yaml.safe_load(path.read_text(encoding="utf-8"))
    if config["class_mapping"] != CLASS_TO_INDEX:
        raise ValueError("Configuration class mapping mismatch")
    fuse([1,0,0,0], [1,0,0,0], config["weights"]["resnet50"])
    if not np.isclose(config["weights"]["resnet50"]+config["weights"]["efficientnet_b7"],1):
        raise ValueError("Weights must sum to one")
    return config

def preprocess(image: Image.Image, size: int) -> torch.Tensor:
    """Match Stage 2 EXIF correction, aspect-preserving resize and black padding."""
    fitted = ImageOps.contain(ImageOps.exif_transpose(image).convert("RGB"),
                              (size,size), method=Image.Resampling.BILINEAR)
    canvas = Image.new("RGB",(size,size))
    canvas.paste(fitted,((size-fitted.width)//2,(size-fitted.height)//2))
    return make_transform(False,size)(canvas)

class EnsembleInference:
    """Load both frozen models for sequential inference, with no optimizer."""
    def __init__(self, config: dict, device: str = "cuda"):
        self.config = config
        self.device = torch.device(device)
        self.models = {}
        for name, factory in zip(MODELS, (build_resnet50, build_efficientnet_b7)):
            spec = config["models"][name]
            path = checkpoint_path(spec)
            if sha256(path) != spec["sha256"]:
                raise ValueError(f"Checkpoint digest mismatch: {name}")
            state = torch.load(path,map_location="cpu",weights_only=False)
            if state["class_to_index"] != CLASS_TO_INDEX or state["epoch"] != spec["epoch"]:
                raise ValueError(f"Checkpoint metadata mismatch: {name}")
            model = factory(pretrained=False)
            model.load_state_dict(state["model_state_dict"],strict=True)
            self.models[name] = model.eval().requires_grad_(False).to(self.device)
            del state

    def probabilities(self, tensors: dict[str, torch.Tensor]) -> dict[str,np.ndarray]:
        """Use original evaluator batch sizes and AMP; return FP32 softmax values."""
        result = {}
        for name in MODELS:
            batch = tensors[name]
            size = self.config["models"][name]["resolution"]
            if batch.ndim != 4 or tuple(batch.shape[1:]) != (3,size,size) or not len(batch):
                raise ValueError(f"Unexpected input shape: {name}")
            chunks = []
            with torch.inference_mode():
                for part in batch.split(self.config["models"][name]["batch_size"]):
                    with torch.amp.autocast(self.device.type, enabled=self.device.type=="cuda", dtype=torch.float16):
                        logits = self.models[name](part.to(self.device))
                    chunks.append(torch.softmax(logits.float(),dim=1).cpu().numpy())
            result[name] = np.concatenate(chunks)
        return result

    def predict_batch(self, images: Sequence[Image.Image]) -> list[dict]:
        if not images:
            raise ValueError("Empty image batch")
        tensors = {name: torch.stack([preprocess(image,self.config["models"][name]["resolution"]) for image in images]) for name in MODELS}
        return self.format_predictions(self.probabilities(tensors))

    def format_predictions(self, probabilities: dict) -> list[dict]:
        r,e = (probabilities[name] for name in MODELS)
        final = fuse(r,e,self.config["weights"]["resnet50"])
        return [{"class":CLASSES[f.argmax()],"probabilities":dict(zip(CLASSES,map(float,f))),
                 "individual_probabilities":{name:dict(zip(CLASSES,map(float,p))) for name,p in zip(MODELS,(a,b))},
                 "resnet50_class":CLASSES[a.argmax()],"efficientnet_b7_class":CLASSES[b.argmax()],
                 "disagreement":bool(a.argmax()!=b.argmax())} for a,b,f in zip(r,e,final)]

    def predict(self, image: Image.Image) -> dict:
        return self.predict_batch([image])[0]

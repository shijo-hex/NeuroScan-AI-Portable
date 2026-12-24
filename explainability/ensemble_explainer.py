"""Reuse one inference engine per worker. Serialize hook and prediction calls."""
from threading import RLock
from PIL import ImageOps
from ensemble.ensemble_inference import EnsembleInference, load_config, preprocess
from ensemble.validate_probabilities import MODELS
from ensemble.weighted_ensemble import CLASSES
from explainability.gradcam import capture
from explainability.spatial_alignment import align


class EnsembleExplainer:
    def __init__(self, engine=None):
        self.engine = engine or EnsembleInference(load_config())
        self.lock = RLock()
        self.layers = dict(zip(MODELS, (self.engine.models[MODELS[0]].backbone.layer4[-1],
                                        self.engine.models[MODELS[1]].backbone.features[-1])))

    def attribute(self, image, name, target):
        with self.lock:
            spec = self.engine.config['models'][name]
            side = spec['resolution']
            x = preprocess(image,side)[None].to(self.engine.device)
            raw, meta = capture(self.engine.models[name],self.layers[name],x,CLASSES.index(target))
            aligned, box = align(raw,ImageOps.exif_transpose(image).convert('RGB'),side)
            return dict(raw=raw,normalized=aligned,metadata=dict(meta,model=name,target=target,
                        layer=spec['gradcam_target'],side=side,content_box=box))

    def explain(self, image):
        """Return unnormalized oriented RGB, prediction dict and per-target CPU arrays."""
        with self.lock:
            prediction = self.engine.predict(image)
            maps = {}
            for name in MODELS:
                for target in dict.fromkeys([prediction['class'],prediction[name+'_class']]):
                    maps[name,target] = self.attribute(image,name,target)
            if self.engine.predict(image)!=prediction:
                raise RuntimeError('Classification changed')
            return ImageOps.exif_transpose(image).convert('RGB'), prediction, maps

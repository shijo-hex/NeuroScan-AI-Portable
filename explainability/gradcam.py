"""Single-image Grad-CAM for a frozen classifier."""
import torch
import numpy as np


class InvalidMap(ValueError):
    """A target has no interpretable spatial signal."""


def normalize(raw):
    if raw.ndim != 2 or not raw.size or not np.isfinite(raw).all():
        raise InvalidMap('Invalid heatmap')
    span = float(np.ptp(raw))
    if not np.isfinite(span) or span <= 1e-12:
        raise InvalidMap('Empty or constant heatmap')
    return (raw-raw.min())/span


def capture(model, layer, x, target):
    if type(target) is not int or not 0 <= target < 4:
        raise ValueError('Invalid class index')
    if x.ndim != 4 or x.shape[0] != 1 or any(m.training for m in model.modules()):
        raise ValueError('Expected one image and eval mode')
    activations = []

    def tap(module, inputs, output):
        # Cut the graph here. Only the classifier suffix needs differentiation.
        leaf = output.detach().requires_grad_(True)
        activations.append(leaf)
        return leaf

    with torch.inference_mode(False), torch.enable_grad(), torch.autocast(x.device.type,enabled=False):
        hook = layer.register_forward_hook(tap)
        try:
            logits = model(x.float().clone())
            if len(activations)!=1 or activations[0].ndim!=4:
                raise InvalidMap('Expected a single spatial activation')
            a = activations[0]
            if logits.shape != (1,4) or not logits.requires_grad:
                raise InvalidMap('Missing class gradient')
            g, = torch.autograd.grad(logits[0,target], a, allow_unused=True)
            if g is None or not all(torch.isfinite(t).all() for t in (a,g,logits)):
                raise InvalidMap('Missing gradient or nonfinite values')
            if not g.abs().max():
                raise InvalidMap('Zero gradient')
            raw = (g.mean((2,3),keepdim=True)*a.detach()).sum(1).relu()[0].cpu().numpy()
            normalize(raw)
            return raw, dict(target_index=target,logit=logits[0,target].item(),
                             activation_shape=list(a.shape),gradient_max=g.abs().max().item())
        finally:
            hook.remove()

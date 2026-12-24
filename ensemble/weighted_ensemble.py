"""Probability fusion in the frozen four-class order."""
import numpy as np

CLASSES = ("glioma", "meningioma", "no_tumor", "pituitary")
CLASS_TO_INDEX = dict(zip(CLASSES, range(4)))

def validate_probabilities(values, class_order=CLASSES) -> np.ndarray:
    """Validate one vector or an N-by-4 probability matrix."""
    if tuple(class_order) != CLASSES:
        raise ValueError("Class order mismatch")
    array = np.asarray(values, dtype=np.float64)
    if array.ndim not in (1, 2) or array.shape[-1] != 4 or not array.size:
        raise ValueError("Expected four probabilities per sample")
    if not np.isfinite(array).all() or (array < 0).any() or (array > 1).any():
        raise ValueError("Invalid probabilities")
    if not np.allclose(array.sum(axis=-1), 1, atol=1e-6, rtol=0):
        raise ValueError("Probability sum differs from one")
    return array

def fuse(resnet, efficientnet, alpha: float, resnet_order=CLASSES,
         efficientnet_order=CLASSES) -> np.ndarray:
    """Return weighted probabilities for one image or equally shaped batches."""
    if not np.isfinite(alpha) or not 0 <= alpha <= 1:
        raise ValueError("Alpha must be finite and in [0, 1]")
    r = validate_probabilities(resnet, resnet_order)
    e = validate_probabilities(efficientnet, efficientnet_order)
    if r.shape != e.shape:
        raise ValueError("Model probability shapes differ")
    return alpha * r + (1 - alpha) * e

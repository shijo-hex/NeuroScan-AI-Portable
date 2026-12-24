"""Invert the Stage 5 letterbox in EXIF-corrected RGB coordinates."""
from PIL import Image, ImageOps
from explainability.gradcam import normalize
import numpy as np


def align(raw, image, side):
    fitted = ImageOps.contain(image,(side,side),method=Image.Resampling.BILINEAR)
    left, top = (side-fitted.width)//2, (side-fitted.height)//2
    box = (left,top,left+fitted.width,top+fitted.height)
    square = Image.fromarray(raw).resize((side,side),Image.Resampling.BILINEAR)
    restored = square.crop(box).resize(image.size,Image.Resampling.BILINEAR)
    return normalize(np.asarray(restored)), box

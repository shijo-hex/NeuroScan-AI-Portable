import matplotlib
import numpy as np
import yaml
from PIL import Image
from ensemble.validate_probabilities import CONFIG_DIR

CFG = yaml.safe_load((CONFIG_DIR/'gradcam_config.yaml').read_text(encoding='utf-8-sig'))
CMAP = matplotlib.colormaps[CFG['colormap']]


def overlay(original, values):
    rgb = CMAP(values)[...,:3]*255
    alpha = CFG['opacity']*values[...,None]
    return Image.fromarray(np.rint((1-alpha)*np.asarray(original)+alpha*rgb).astype('uint8'))

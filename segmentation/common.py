from ensemble.validate_probabilities import CHECKPOINT_DIR, CONFIG_DIR
import hashlib
import numpy as np
from PIL import Image, ImageOps

FREEZE=CONFIG_DIR/'segmentation.json'
WEIGHTS=CHECKPOINT_DIR/'segmentation'
SIDE=160

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def display(a):
    a=np.asarray(a,dtype=np.float32)
    if not np.isfinite(a).all() or np.ptp(a)==0:
        raise ValueError('Invalid intensity range')
    return Image.fromarray(np.rint((a-a.min())*(255/np.ptp(a))).astype('uint8'))

def fit(im,mask=False):
    method=Image.Resampling.NEAREST if mask else Image.Resampling.BILINEAR
    r=ImageOps.contain(im,(SIDE,SIDE),method=method)
    x,y=(SIDE-r.width)//2,(SIDE-r.height)//2
    b=Image.new('L',(SIDE,SIDE))
    b.paste(r,(x,y))
    return np.asarray(b),(x,y,x+r.width,y+r.height)

def pair(image,mask):
    if image.ndim!=2 or image.shape!=mask.shape or mask.max()!=1 or mask.min()!=0 or not np.isin(mask,[0,1]).all():
        raise ValueError('Invalid pair')
    x,box=fit(display(image))
    y,box2=fit(Image.fromarray(mask.astype('uint8')),True)
    if box!=box2 or not y.any(): raise ValueError('Mask alignment failed')
    return np.stack([x,y])


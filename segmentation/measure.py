"""Geometry must accompany binary masks. No slice-to-volume extrapolation."""
import numpy as np

def valid(mask,ndim):
    a=np.asarray(mask)
    if a.ndim!=ndim or min(a.shape)<1 or not np.isin(a,[0,1]).all():
        raise ValueError("Expected a nonempty binary mask grid")
    return int(a.sum())

def area(mask,spacing=None):
    n=valid(mask,2)
    if spacing is None:return None
    v=np.asarray(spacing,dtype=float)
    if v.shape!=(2,) or not np.isfinite(v).all() or not (v>0).all():
        raise ValueError("Invalid in-plane spacing")
    return float(n*np.prod(v))

def volume(mask,affine_mm):
    n=valid(mask,3)
    a=np.asarray(affine_mm,dtype=float)
    if (len(mask)<2 or a.shape!=(4,4) or not np.isfinite(a).all()
        or not np.allclose(a[3],[0,0,0,1]) or np.linalg.matrix_rank(a[:3,:3])!=3):
        raise ValueError("Contiguous 3D mask and valid voxel-to-mm affine required")
    return float(n*abs(np.linalg.det(a[:3,:3]))/1000)

def metrics(counts):
    tp,fp,fn=map(int,counts)
    return dict(dice=2*tp/max(1,2*tp+fp+fn),iou=tp/max(1,tp+fp+fn),
                precision=tp/max(1,tp+fp),recall=tp/max(1,tp+fn))


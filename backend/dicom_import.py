"""Bounded classic MR conversion. No attributes from the source travel with rendered pixels."""
from dataclasses import dataclass
import base64
import hashlib
import io
import logging
import warnings

import numpy as np
from PIL import Image, ImageOps
from pydicom.datadict import tag_for_keyword
from pydicom.filereader import read_preamble, _read_file_meta_info, read_dataset
from pydicom.uid import UID, MRImageStorage, ImplicitVRLittleEndian, ExplicitVRLittleEndian
from pydantic import BaseModel
from .config import Problem

MAX_FILES = 64
MAX_FILE = 8 * 1024**2
MAX_REQUEST = 48 * 1024**2
MAX_PIXELS = 8 * 1024**2
WARNING = ("One converted slice only. Brain anatomy, sequence, contrast and similarity to the "
           "training JPEGs are unverified. Scores are research outputs, not clinical certainty.")

# Do not emit parser diagnostics containing source bytes or identifying metadata.
logging.getLogger("pydicom").disabled = True
TAGS = [tag_for_keyword(k) for k in """
SOPClassUID SOPInstanceUID StudyInstanceUID SeriesInstanceUID FrameOfReferenceUID
Modality ImageType MRAcquisitionType BodyPartExamined ContrastBolusAgent
BurnedInAnnotation RecognizableVisualFeatures AnatomicalOrientationType
ImageOrientationPatient ImagePositionPatient PixelSpacing Rows Columns
SamplesPerPixel PhotometricInterpretation NumberOfFrames BitsAllocated BitsStored
HighBit PixelRepresentation RescaleIntercept RescaleSlope WindowCenter WindowWidth
VOILUTFunction PixelPaddingValue PixelPaddingRangeLimit PixelData
ModalityLUTSequence VOILUTSequence PresentationLUTShape
""".split()]


class SliceInfo(BaseModel):
    ordinal: int
    offset_mm: float
    eligible: bool
    reason: str
    scaling: str
    preview_png: str


class Inspection(BaseModel):
    modality: str = "MR"
    count: int
    rows: int
    columns: int
    spacing_mm: tuple[float,float]
    step_mm: float | None
    width: int
    height: int
    plane: str
    pixel_format: str
    acquisition: str
    contrast: str
    transforms: dict[str,dict[str,int]]
    slices: list[SliceInfo]
    warning: str = WARNING


@dataclass
class Frame:
    ds: object
    axes: np.ndarray
    pos: np.ndarray
    spacing: np.ndarray
    geometry: tuple
    reason: str


def require(condition, code='invalid_dicom', message='Incomplete or invalid MR DICOM file.', status=400):
    if not condition:
        raise Problem(status,code,message)


def vector(value,n):
    a=np.asarray(value,dtype=np.float64)
    require(a.shape==(n,) and np.isfinite(a).all() and (abs(a)<1e6).all())
    return a


def parse(raw):
    f=io.BytesIO(raw)
    read_preamble(f,force=False)
    meta=_read_file_meta_info(f)
    ts=meta.TransferSyntaxUID
    require(ts in (ImplicitVRLittleEndian,ExplicitVRLittleEndian),'syntax',
            'Use uncompressed Explicit or Implicit VR Little Endian.',415)
    # Syntax is checked before any dataset decompression. Skip all non-allowlisted tags.
    ds=read_dataset(f,ts==ImplicitVRLittleEndian,True,specific_tags=TAGS)
    require(ds.Modality=='MR' and ds.SOPClassUID==MRImageStorage and
            meta.MediaStorageSOPClassUID==ds.SOPClassUID,'modality','Only classic single-frame MR Image Storage is supported.',415)
    require(int(ds.get('NumberOfFrames',1))==1,'frames','Multiframe images are unsupported.',415)
    require(meta.MediaStorageSOPInstanceUID==ds.SOPInstanceUID)
    for uid in (ds.SOPInstanceUID,ds.StudyInstanceUID,ds.SeriesInstanceUID,ds.FrameOfReferenceUID):
        require(UID(str(uid)).is_valid)
    require(ds.get('BurnedInAnnotation','NO')=='NO' and ds.get('RecognizableVisualFeatures','NO')=='NO',
            'annotations','Images marked with burned-in text or recognizable features are not accepted.',415)
    require(ds.get('AnatomicalOrientationType','BIPED')=='BIPED')
    photo=ds.PhotometricInterpretation
    require(ds.SamplesPerPixel==1 and photo in ('MONOCHROME1','MONOCHROME2') and
            ds.BitsAllocated in (8,16) and 1<=ds.BitsStored<=ds.BitsAllocated and
            ds.HighBit==ds.BitsStored-1 and ds.PixelRepresentation in (0,1),
            'pixels','Use 8 or 16 bit integer monochrome MR data.',415)
    require(not any(k in ds for k in ['ModalityLUTSequence','VOILUTSequence','PresentationLUTShape'])
            and ds.get('VOILUTFunction','LINEAR')=='LINEAR','lut','Unsupported intensity transform.',415)
    h,w=ds.Rows,ds.Columns
    require(16<=h<=2048 and 16<=w<=2048 and h*w<=2097152,'dimensions','Slice exceeds supported dimensions.',413)
    n=h*w*(ds.BitsAllocated//8)
    require('PixelData' in ds and isinstance(ds.PixelData,bytes) and len(ds.PixelData)==n+n%2,
            'missing_pixels','Missing or truncated pixel data.')
    axes=vector(ds.ImageOrientationPatient,6).reshape(2,3)
    pos=vector(ds.ImagePositionPatient,3)
    spacing=vector(ds.PixelSpacing,2)
    require(np.allclose(axes@axes.T,np.eye(2),atol=1e-4) and (spacing>0).all() and (spacing<=100).all(),
            'geometry','Invalid orientation or spacing.')
    acquisition=str(ds.get('MRAcquisitionType',''))
    contrast=bool(str(ds.get('ContrastBolusAgent','')).strip())
    geometry=(ds.StudyInstanceUID,ds.SeriesInstanceUID,ds.FrameOfReferenceUID,h,w,
              ds.BitsAllocated,ds.BitsStored,ds.PixelRepresentation,photo,acquisition,contrast)
    reason=''
    if not np.allclose(axes,[[1,0,0],[0,1,0]],atol=1e-3):
        reason='Preview only. Classification requires standard axial orientation.'
    elif str(ds.get('BodyPartExamined','')).upper() not in ('','HEAD','BRAIN','SKULL'):
        reason='Preview only. The declared body region is not head or brain.'
    elif any(t in str(ds.get('ImageType','')).upper() for t in ('LOCALIZER','SCOUT','DERIVED','SECONDARY','MOSAIC')):
        reason='Preview only. Derived images, mosaics and scouts are excluded.'
    return Frame(ds,axes,pos,spacing,geometry,reason)


def first(v):
    return float(v[0] if getattr(v,'__len__',None) and not isinstance(v,str) else v)


def convert(frame,size):
    ds=frame.ds
    bits=ds.BitsStored
    count=ds.Rows*ds.Columns
    a=np.frombuffer(ds.PixelData,dtype='<u2' if ds.BitsAllocated==16 else 'u1',count=count)
    a=a.astype(np.int32).reshape(ds.Rows,ds.Columns)&((1<<bits)-1)
    if ds.PixelRepresentation:
        sign=1<<(bits-1)
        a=(a^sign)-sign
    valid=np.ones(a.shape,dtype=bool)
    if 'PixelPaddingValue' in ds:
        lo,hi=sorted([int(ds.PixelPaddingValue),int(ds.get('PixelPaddingRangeLimit',ds.PixelPaddingValue))])
        valid=(a<lo)|(a>hi)
    require(valid.any(),'padding','Slice contains only padding.')
    require(('RescaleSlope' in ds)==('RescaleIntercept' in ds))
    slope,intercept=float(ds.get('RescaleSlope',1)),float(ds.get('RescaleIntercept',0))
    require(np.isfinite([slope,intercept]).all() and slope!=0)
    a=a*slope+intercept
    require(np.isfinite(a).all())
    require(('WindowCenter' in ds)==('WindowWidth' in ds))
    if 'WindowCenter' in ds:
        c,w=first(ds.WindowCenter),first(ds.WindowWidth)
        require(np.isfinite([c,w]).all() and w>=1)
        v=(a>c-.5).astype(float) if w==1 else (a-(c-.5))/(w-1)+.5
        scaling='First LINEAR window'
    else:
        lo,hi=np.percentile(a[valid],[1,99])
        scaling='Percentile 1–99'
        if hi<=lo:
            lo,hi=a[valid].min(),a[valid].max()
            scaling='Full range' if hi>lo else 'Constant'
        v=(a-lo)/(hi-lo) if hi>lo else np.zeros_like(a)
    require(np.isfinite(v).all())
    if ds.PhotometricInterpretation=='MONOCHROME1':
        v=1-v
    pixels=np.rint(np.clip(v,0,1)*255).astype('uint8')
    if np.ptp(pixels[valid])==0:
        frame.reason='Preview only. Constant or fully clipped slice.'
    pixels[~valid]=0
    image=Image.fromarray(pixels).resize(size,Image.Resampling.BILINEAR)
    buf=io.BytesIO()
    image.save(buf,format='PNG')
    return buf.getvalue(),scaling


def geometry(frames):
    ref=frames[0]
    normal=np.cross(*ref.axes)
    normal/=np.linalg.norm(normal)
    seen=set()
    pixels=set()
    for frame in frames:
        d=frame.ds
        require(frame.geometry[:3]==ref.geometry[:3],'mixed_series','Select one study, series and spatial reference.')
        require(frame.geometry==ref.geometry and np.allclose(ref.axes,frame.axes,atol=1e-4)
                and np.allclose(ref.spacing,frame.spacing,atol=1e-5),'geometry','Inconsistent slice geometry or encoding.')
        key=hashlib.sha256(d.PixelData).digest()
        require(d.SOPInstanceUID not in seen and key not in pixels,'duplicate','Duplicate slice or pixel content.')
        seen.add(d.SOPInstanceUID)
        pixels.add(key)
    frames.sort(key=lambda x:float(x.pos@normal))
    delta=np.stack([x.pos-frames[0].pos for x in frames])
    offsets=delta@normal
    require(np.all(np.linalg.norm(delta-offsets[:,None]*normal,axis=1)<.1),'geometry','In-plane offsets are inconsistent.')
    step=None
    if len(frames)>1:
        gaps=np.diff(offsets)
        require((gaps>.001).all(),'duplicate','Duplicate slice position.')
        step=float(np.median(gaps))
        require(np.allclose(gaps,step,rtol=.01,atol=.01),'geometry','Irregular slice spacing.')
    return normal,offsets,step


def inspect_series(files):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error')
            require(0<len(files)<=MAX_FILES,'count','Select one to 64 instances.',413)
            frames=[]
            total=0
            for data in files:
                require(len(data)<=MAX_FILE,'too_large','Instance exceeds 8 MiB.',413)
                frame=parse(data)
                total+=frame.ds.Rows*frame.ds.Columns
                require(total<=MAX_PIXELS,'too_large','Series exceeds decoded pixel budget.',413)
                frames.append(frame)
            normal,offsets,step=geometry(frames)
            ref=frames[0]
            d=ref.ds
            # Shrink the finer sampling axis to preserve physical aspect without upsampling.
            h,w=np.rint(np.array([d.Rows,d.Columns])*ref.spacing/ref.spacing.max()).astype(int)
            require(min(h,w)>=16 and max(h,w)<=224*min(h,w),'geometry','Unsupported pixel aspect ratio.')
            slices=[]
            for i,frame in enumerate(frames):
                image,scale=convert(frame,(int(w),int(h)))
                slices.append(SliceInfo(ordinal=i+1,offset_mm=round(float(offsets[i]),4),
                              eligible=not frame.reason,reason=frame.reason,scaling=scale,
                              preview_png=base64.b64encode(image).decode('ascii')))
            transforms={}
            for name,side in [('resnet50',224),('efficientnet_b7',600)]:
                fitted=ImageOps.contain(Image.new('L',(int(w),int(h))),(side,side))
                x,y=(side-fitted.width)//2,(side-fitted.height)//2
                transforms[name]=dict(side=side,width=fitted.width,height=fitted.height,left=x,top=y,
                                     right=side-fitted.width-x,bottom=side-fitted.height-y)
            plane=['Sagittal','Coronal','Axial'][int(abs(normal).argmax())] if max(abs(normal))>.999 else 'Oblique'
            return Inspection(count=len(slices),rows=d.Rows,columns=d.Columns,spacing_mm=tuple(ref.spacing),
                width=int(w),height=int(h),step_mm=step,plane=plane,
                acquisition=ref.geometry[-2] if ref.geometry[-2] in ('2D','3D') else 'Unknown',
                contrast='Agent tag present' if ref.geometry[-1] else 'Unknown',
                pixel_format=f"{d.BitsStored}-bit {'signed' if d.PixelRepresentation else 'unsigned'} {d.PhotometricInterpretation}",
                slices=slices,transforms=transforms)
    except Problem:
        raise
    except MemoryError:
        raise
    except Exception:
        raise Problem(400,'invalid_dicom','Malformed DICOM or missing required MR metadata.') from None

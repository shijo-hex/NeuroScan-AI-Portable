"""Opt-in, single-slice T1 contrast-enhanced research inference."""
import asyncio
import base64
import hashlib
import json
from uuid import UUID

from fastapi import APIRouter, Request, Query
from fastapi.concurrency import run_in_threadpool
import numpy as np
from PIL import Image
from pydantic import BaseModel
import torch

from segmentation.common import FREEZE,WEIGHTS,digest,fit,display
from segmentation.measure import area
from segmentation.model import UNet
from . import dicom_routes, images
from .config import Problem
from .dicom_import import inspect_series,require
from .routes import errors,upload
from .service import encode

router=APIRouter(prefix="/api/v1",tags=["Research segmentation"])
WARNING=("T1 contrast-enhanced brain slices only. Trained on tumor-positive slices of glioma, "
         "meningioma and pituitary tumor. May miss lesions or mark healthy tissue. "
         "One slice only. No volume, growth or clinical validity.")

class Mask(BaseModel):
    request_id: UUID
    model_version: str
    modality: str="T1 post-contrast brain MRI"
    warning: str=WARNING
    mask_png: str
    overlay_png: str
    width: int
    height: int
    foreground_pixels: int
    area_mm2: float|None
    source_sha256: str
    slice_number: int|None

class Segmenter:
    def __init__(self,device):
        path=WEIGHTS/'best.pt'
        try:
            freeze=json.loads(FREEZE.read_text())
            sha=freeze['files']['artifacts/segmentation/best.pt']
            if sha!='a2753cfcd0a87aa03be47c60ece40c42740919c6d3eaa842b0f0cdf73f21fe05' or digest(path)!=sha:
                raise ValueError('Unexpected segmentation checkpoint')
            state=torch.load(path,map_location='cpu',weights_only=True)
            self.model=UNet()
            self.model.load_state_dict(state['model'])
            self.version='UNet-T1CE-v1-'+sha[:12]
            self.device=device
            self.model.eval().requires_grad_(False).to(device)
        except torch.cuda.OutOfMemoryError:raise
        except Exception:
            raise Problem(503,'segmentation_unavailable','Verified segmentation model unavailable.') from None

    @torch.inference_mode()
    def predict(self,image):
        try:x,box=fit(display(np.asarray(image.convert('L'))))
        except ValueError:raise Problem(400,'blank','No intensity variation.') from None
        inp=torch.tensor(x,device=self.device,dtype=torch.float32)[None,None]/255
        mask=(self.model(inp)[0,0]>=0).cpu().numpy().astype('uint8')
        return np.asarray(Image.fromarray(mask).crop(box).resize(image.size,Image.Resampling.NEAREST))

def infer(state,raw,uid,number):
    spacing=None
    if number is None:
        data,mime=raw
    else:
        series=inspect_series(raw)
        require(number<=series.count,'selection','Select an existing slice.',422)
        item=series.slices[number-1]
        require(item.eligible,'preview_only',item.reason,422)
        data,mime=base64.b64decode(item.preview_png),'image/png'
        spacing=(series.spacing_mm[0]*series.rows/series.height,series.spacing_mm[1]*series.columns/series.width)
    with images.decode(data,mime,state.settings) as image:
        require(min(image.size)>=64 and max(image.size)<=2*min(image.size),'size','Use a full brain slice at least 64 pixels per side and aspect ratio up to 2:1.',422)
        try:
            if getattr(state,'segmenter',None) is None:
                state.segmenter=Segmenter(state.service.device)
            model=state.segmenter
            m=model.predict(image)
        except torch.cuda.OutOfMemoryError:
            raise Problem(503,'capacity','Insufficient GPU memory.') from None
        alpha=Image.fromarray(m*255)
        overlay=Image.composite(Image.blend(image,Image.new('RGB',image.size,(255,115,36)),.55),image,alpha)
        return Mask(request_id=uid,model_version=model.version,width=image.width,height=image.height,
                    foreground_pixels=int(m.sum()),area_mm2=area(m,spacing),mask_png=encode(alpha),
                    overlay_png=encode(overlay),source_sha256=hashlib.sha256(data).hexdigest(),slice_number=number)

async def process(request,confirmed,number=None):
    require(confirmed,'modality','Confirm a de-identified T1 post-contrast brain MRI slice.',422)
    state=request.app.state
    require(state.service is not None,'unavailable','Inference unavailable.',503)
    require(not state.slot.locked(),'busy','One analysis is already active.',429)
    async with state.slot:
        try:
            async with asyncio.timeout(30):
                raw=await (images.receive(request,state.settings) if number is None else dicom_routes.receive(request))
        except TimeoutError:
            raise Problem(400,'timeout','Upload timed out.') from None
        return await run_in_threadpool(infer,state,raw,request.state.uid,number)

@router.post('/segment',response_model=Mask,openapi_extra=upload,responses=errors,description=WARNING)
async def segment(request:Request,confirm_t1ce:bool=False):
    return await process(request,confirm_t1ce)

@router.post('/dicom/segment',response_model=Mask,openapi_extra=dicom_routes.upload,responses=errors,
             description=dicom_routes.description+' '+WARNING)
async def segment_dicom(request:Request,slice_number:int=Query(...,ge=1,le=64),confirm_t1ce:bool=False):
    return await process(request,confirm_t1ce,slice_number)


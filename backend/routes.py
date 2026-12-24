import asyncio
from time import perf_counter
from fastapi import APIRouter, Request, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from ensemble.weighted_ensemble import CLASS_TO_INDEX
from .config import TITLE, VERSION, DISCLAIMER, WARNING, LIMIT, Problem
from .schemas import Analysis, Error
from .images import receive

router = APIRouter()
api = APIRouter(prefix="/api/v1")
errors = {s:{"model":Error,"description":msg} for s,msg in {
    400:"Malformed or corrupt input",413:"Size limit exceeded",415:"Unsupported media",
    422:"Invalid field or option",429:"Busy",500:"Internal failure",503:"Unavailable"}.items()}
upload = {"requestBody":{"required":True,"content":{"multipart/form-data":{"schema":{
    "type":"object","required":["file"],"properties":{"file":{"type":"string","format":"binary",
    "description":"One RGB or grayscale JPEG or PNG"}}}}}}}


@router.get("/",summary="Local service information")
async def root(request: Request):
    return dict(project=TITLE,version=VERSION,status="running" if request.app.state.service else "degraded",
                docs="/docs",disclaimer=DISCLAIMER)


@api.get("/health",summary="Check liveness without executing a model")
async def health():
    return {"status":"alive"}


@api.get("/ready",summary="Check loaded inference services",responses={503:{"description":"Unavailable"}})
async def ready(request: Request):
    service = request.app.state.service
    checks = service.ready() if service else dict(models_loaded=False,ensemble=False,gradcam=False,device=None)
    if not all(checks.values()):
        return JSONResponse(dict(checks,status="unavailable",request_id=request.state.uid,
                                 code="unavailable",message="Inference services unavailable."),503)
    return dict(checks,status="ready")


@api.get("/models",summary="Frozen model and input contract")
async def models(request: Request):
    cfg = request.app.state.settings
    return dict(models={"resnet50":{"name":"ResNet-50","resolution":224,"weight":.5},
                        "efficientnet_b7":{"name":"EfficientNet-B7","resolution":600,"weight":.5}},
                classes=CLASS_TO_INDEX,formats=["JPG","JPEG","PNG"],explainability=["Grad-CAM"],
                max_bytes=cfg.max_bytes,max_side=cfg.max_side,max_pixels=cfg.max_pixels,input_warning=WARNING)


async def process(request, include):
    state = request.app.state
    service = state.service
    if not service or not all(service.ready().values()):
        raise Problem(503,"unavailable","Inference services unavailable.")
    if state.slot.locked():
        raise Problem(429,"busy","One analysis is already active. Retry later.")
    async with state.slot:
        try:
            async with asyncio.timeout(30):
                data,mime = await receive(request,state.settings)
        except TimeoutError as exc:
            raise Problem(400,"timeout","Upload timed out.") from exc
        return await run_in_threadpool(service.analyze,data,mime,include,request.state.uid)


@api.post("/predict",response_model=Analysis,openapi_extra=upload,responses=errors,
          summary="Classify one MRI without attribution",description=WARNING)
async def predict(request: Request):
    return await process(request,False)


@api.post("/explain",response_model=Analysis,openapi_extra=upload,responses=errors,
          summary="Classify and explain the shared target with both models",description=WARNING+" "+LIMIT)
async def explain(request: Request):
    return await process(request,True)


@api.post("/analyze",response_model=Analysis,openapi_extra=upload,responses=errors,
          summary="Combined analysis for local clients",description=WARNING+" "+LIMIT)
async def analyze(request: Request, include_gradcam: bool=Query(True,description="Return both PNG overlays")):
    return await process(request,include_gradcam)


router.include_router(api)

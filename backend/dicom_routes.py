"""Local, stateless DICOM inspection and selected-slice analysis."""
import asyncio
import base64
import hashlib
from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from starlette.formparsers import MultiPartException

from .config import Problem
from .dicom_import import MAX_FILE, MAX_FILES, MAX_REQUEST, Inspection, inspect_series, require, WARNING
from .images import SingleFile, too_large
from .routes import errors
from .schemas import Analysis

router = APIRouter(prefix="/api/v1/dicom", tags=["Research DICOM"])
upload = {"requestBody":{"required":True,"content":{"multipart/form-data":{"schema":{
    "type":"object","required":["files"],"properties":{"files":{"type":"array","minItems":1,
    "maxItems":MAX_FILES,"items":{"type":"string","format":"binary"}}}}}}}}
description = ("Authorized, de-identified classic MR only. Check pixels for identifiers before upload. "
               "Repeat files for one series. Up to 64 instances, 8 MiB each, 48 MiB multipart, "
               "8,388,608 pixels total. Uncompressed little endian only. " + WARNING)


class Selected(BaseModel):
    slice_number: int
    count: int
    png_sha256: str
    warning: str = WARNING
    result: Analysis


class SeriesParser(SingleFile):
    spool_max_size = MAX_FILE

    def on_part_begin(self):
        self.count = 0
        super().on_part_begin()


async def receive(request):
    require(request.headers.get("content-type","").split(";")[0].strip().lower()=="multipart/form-data",
            "multipart_required","Use multipart/form-data.",415)

    async def bounded():
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > MAX_REQUEST:
                raise too_large()
            yield chunk

    try:
        if int(request.headers.get("content-length","0")) > MAX_REQUEST:
            raise too_large()
        parser = SeriesParser(request.headers,bounded(),max_files=MAX_FILES,max_fields=0)
        form = await parser.parse()
        try:
            require(parser.complete and list(form)==["files"],"files","Use 1–64 files in the files field.")
            return [await item.read() for item in form.getlist("files")]
        finally:
            await form.close()
    except (MultiPartException,ValueError,KeyError):
        raise Problem(400,"multipart","Invalid upload. Use up to 64 files.") from None


async def process(request, number=None, cam=False):
    state = request.app.state
    require(not state.slot.locked(),"busy","An analysis is already active.",429)
    async with state.slot:
        try:
            async with asyncio.timeout(30):
                files = await receive(request)
        except TimeoutError:
            raise Problem(400,"timeout","Upload timed out.") from None
        series = await run_in_threadpool(inspect_series,files)
        del files
        if number is None:
            return series
        require(number <= series.count,"selection","Select an existing slice.",422)
        item = series.slices[number-1]
        require(item.eligible,"preview_only",item.reason,422)
        service = state.service
        require(service and all(service.ready().values()),"unavailable","Inference unavailable.",503)
        image = base64.b64decode(item.preview_png)
        result = await run_in_threadpool(service.analyze,image,"image/png",cam,request.state.uid)
        return Selected(slice_number=number,count=series.count,png_sha256=hashlib.sha256(image).hexdigest(),result=result)


@router.post("/inspect",response_model=Inspection,responses=errors,openapi_extra=upload,
             summary="Inspect one MR series in physical slice order",description=description)
async def inspect(request: Request):
    return await process(request)


@router.post("/analyze",response_model=Selected,responses=errors,openapi_extra=upload,
             summary="Resubmit the same series and classify one eligible slice",description=description)
async def analyze(request: Request, slice_number: int=Query(...,ge=1,le=MAX_FILES,
                  description="One-based ordinal from inspection"),include_gradcam: bool=True):
    return await process(request,slice_number,include_gradcam)

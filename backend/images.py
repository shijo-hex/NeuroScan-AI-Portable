"""Stream one multipart file into bounded RAM and decode only JPEG/PNG."""
import io
import warnings
from PIL import Image, ImageOps
from starlette.formparsers import MultiPartParser, MultiPartException
from .config import Problem


def too_large():
    return Problem(413,"too_large","Upload or decoded dimensions exceed the allowed limits.")


class SingleFile(MultiPartParser):
    complete = False
    count = 0

    def on_end(self):
        self.complete = True

    def on_part_data(self, data, start, end):
        self.count += end-start
        if self.count > self.spool_max_size:
            raise too_large()
        super().on_part_data(data,start,end)


async def receive(request, cfg):
    if request.headers.get("content-type","").split(";")[0].strip().lower()!="multipart/form-data":
        raise Problem(415,"multipart_required","Use multipart/form-data.")
    limit = cfg.max_bytes + 16384

    async def bounded():
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total>limit:
                raise too_large()
            yield chunk

    try:
        if int(request.headers.get("content-length","0"))>limit:
            raise too_large()
        parser = SingleFile(request.headers,bounded(),max_files=1,max_fields=0)
        parser.spool_max_size = cfg.max_bytes
        form = await parser.parse()
        try:
            if not parser.complete:
                raise Problem(400,"malformed","Incomplete multipart body.")
            if list(form)!=["file"]:
                raise Problem(422,"file_required","Submit one image in the file field.")
            file = form["file"]
            return await file.read(), (file.content_type or "").lower()
        finally:
            await form.close()
    except (MultiPartException,ValueError,KeyError) as exc:
        raise Problem(400,"malformed","Invalid multipart body. Submit exactly one file.") from exc


def decode(data, mime, cfg):
    if not data:
        raise Problem(400,"empty","Empty upload.")
    if len(data)>cfg.max_bytes:
        raise too_large()
    actual = "JPEG" if data.startswith(b"\xff\xd8") else "PNG" if data.startswith(b"\x89PNG\r\n\x1a\n") else None
    if not actual or mime!="image/"+actual.lower():
        raise Problem(415,"format","Only matching image/jpeg or image/png content is accepted.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error",Image.DecompressionBombWarning)
            warnings.simplefilter("ignore", UserWarning)
            with Image.open(io.BytesIO(data),formats=[actual]) as image:
                w,h = image.size
                if max(w,h)>cfg.max_side or w*h>cfg.max_pixels:
                    raise too_large()
                if max(w,h)>224*min(w,h):
                    raise Problem(400,"dimensions","Unsupported aspect ratio.")
                if image.mode not in ("RGB","L") or getattr(image,"n_frames",1)!=1 or getattr(image,"is_animated",False):
                    raise Problem(415,"image_mode","Use a single RGB or 8-bit grayscale frame.")
                image.verify()
            with Image.open(io.BytesIO(data),formats=[actual]) as image:
                image.load()
                rgb = ImageOps.exif_transpose(image).convert("RGB")
                rgb.info.clear()
                return rgb
    except Problem:
        raise
    except (Image.DecompressionBombWarning,Image.DecompressionBombError) as exc:
        raise too_large() from exc
    except MemoryError:
        raise
    except Exception as exc:
        raise Problem(400,"invalid_image","Image is corrupted or unreadable.") from exc

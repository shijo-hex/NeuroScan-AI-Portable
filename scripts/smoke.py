"""Local synthetic multipart smoke tests and comparison helpers."""
import io
import os
import hashlib
from urllib.parse import urlsplit
import httpx
from PIL import Image

TOL = 1e-6
CLASSES = ("glioma", "meningioma", "no_tumor", "pituitary")


def predict(url, data, mime):
    assert urlsplit(url).hostname in {"localhost", "127.0.0.1"}
    with httpx.Client(trust_env=False,timeout=120) as client:
        response = client.post(url.rstrip("/")+"/api/v1/analyze", files={"file":("scan",data,mime)})
        response.raise_for_status()
        result=response.json()
    models = list(result["individual_models"].values())
    assert len(models)==2 and result["ensemble"]["resnet50_weight"]==result["ensemble"]["efficientnet_b7_weight"]==.5
    vectors = []
    for pred in models+[result["prediction"]]:
        p = [pred["probabilities"][k] for k in CLASSES]
        assert abs(sum(p)-1)<=TOL and min(p)>=0 and max(p)<=1
        assert p.index(max(p))==pred["class_id"] and CLASSES[pred["class_id"]]==pred["class_name"]
        vectors.append(p)
    assert max(abs((a+b)/2-c) for a,b,c in zip(*vectors))<=TOL
    cam=result["explanations"]
    assert cam["available"] and cam["target_class"]==result["prediction"]["class_name"]
    return dict(vectors=vectors, target=cam["target_class"], overlays=[
        hashlib.sha256(cam[key+"_overlay"].encode()).hexdigest() for key in ("resnet50","efficientnet_b7")])


if __name__ == "__main__":
    from backend.tests.test_dicom import sample
    from backend.dicom_import import inspect_series
    from base64 import b64decode
    pattern=Image.open(io.BytesIO(b64decode(inspect_series([sample(4)]).slices[0].preview_png)))
    from ensemble.validate_probabilities import OUTPUT_DIR
    folder=OUTPUT_DIR/'stage11'
    folder.mkdir(parents=True,exist_ok=True)
    pattern.save(folder/'pattern.png')
    (folder/'fixture.dcm').write_bytes(sample(4,PixelSpacing=[.75,1]))
    for fmt in ("JPEG","PNG"):
        buf=io.BytesIO()
        pattern.save(buf,format=fmt)
        predict(os.environ["VITE_API_BASE_URL"],buf.getvalue(),"image/"+fmt.lower())
        print(fmt,"fusion, class mapping and both Grad-CAM maps passed")


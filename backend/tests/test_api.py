"""Synthetic HTTP fixtures. No checkpoint loading in this suite."""
import base64
import io
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch, MagicMock
from uuid import UUID
import numpy as np
import torch
from fastapi.testclient import TestClient
from PIL import Image
from backend.main import create_app
from backend.config import Settings
from backend.service import Service, verified_config
from backend.schemas import Analysis
from ensemble.ensemble_inference import EnsembleInference
from explainability.gradcam import InvalidMap


def sample(fmt="PNG",mode="RGB",size=(32,24),**kwargs):
    stream=io.BytesIO()
    Image.new(mode,size).save(stream,format=fmt,**kwargs)
    return stream.getvalue()


def fixture(cfg):
    s=Service.__new__(Service)
    s.settings=cfg
    s.device="cpu"
    s.cam=MagicMock()
    s.cam.lock=threading.RLock()
    s.engine=MagicMock()
    s.engine.models={name:torch.nn.Identity().eval() for name in ("resnet50","efficientnet_b7")}
    s.engine.predict.return_value=EnsembleInference.format_predictions(
        MagicMock(config={"weights":{"resnet50":.5}}),
        {"resnet50":np.array([[.6,.2,.1,.1]]),"efficientnet_b7":np.array([[.3,.5,.1,.1]])})[0]
    def attribute(image,name,target):
        return dict(metadata={"target":target},normalized=np.linspace(0,1,image.width*image.height).reshape(image.size[::-1]))
    s.cam.attribute.side_effect=attribute
    return s


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.app=create_app(Settings(max_bytes=2048,max_side=64,max_pixels=3000),fixture)
        self.client=self.enterContext(TestClient(self.app))
        self.service=self.app.state.service

    def post(self,data=None,mime="image/png",route="predict",**kwargs):
        return self.client.post("/api/v1/"+route,files={"file":("../../name.png",sample() if data is None else data,mime)},**kwargs)

    def test_lifespan(self):
        with TestClient(create_app(factory=fixture)) as c:
            self.assertIsNotNone(c.app.state.service)
        self.assertIsNone(c.app.state.service)

    def test_health_ready(self):
        self.assertEqual(self.client.get("/api/v1/health").json()["status"],"alive")
        self.assertEqual(self.client.get("/api/v1/ready").json()["device"],"cpu")

    def test_model_contract(self):
        r=self.client.get("/api/v1/models").json()
        self.assertEqual(r["classes"],dict(glioma=0,meningioma=1,no_tumor=2,pituitary=3))
        self.assertEqual([v["weight"] for v in r["models"].values()],[.5,.5])

    def test_docs(self):
        for path in ("/","/docs","/redoc","/assets/swagger-ui-bundle.js","/assets/redoc.standalone.js"):
            self.assertEqual(self.client.get(path).status_code,200)
        paths=self.client.get("/openapi.json").json()["paths"]
        self.assertIn("multipart/form-data",paths["/api/v1/analyze"]["post"]["requestBody"]["content"])

    def test_jpeg_gray_exif(self):
        exif=Image.Exif()
        exif[274]=6
        r=self.post(sample("JPEG","L",exif=exif),"image/jpeg")
        self.assertEqual(r.status_code,200,r.text)
        img=self.service.engine.predict.call_args.args[0]
        self.assertEqual((img.size,img.mode,img.info),((24,32),"RGB",{}))

    def test_png_prediction(self):
        r=self.post()
        obj=Analysis.model_validate_json(r.content)
        self.assertEqual(obj.prediction.class_id,0)
        self.assertFalse(obj.ensemble.models_agree)
        self.assertAlmostEqual(sum(obj.prediction.probabilities.values()),1)
        self.assertAlmostEqual(obj.prediction.confidence,.45)
        self.assertEqual(r.headers["cache-control"],"no-store")
        self.service.cam.attribute.assert_not_called()

    def test_explain_and_target(self):
        r=self.post(route="explain")
        obj=Analysis.model_validate_json(r.content)
        self.assertEqual(obj.explanations.target_class,obj.prediction.class_name)
        self.assertTrue(obj.explanations.available)
        for call in self.service.cam.attribute.call_args_list:
            self.assertEqual(call.args[-1],obj.prediction.class_name)
        for b in (obj.explanations.resnet50_overlay,obj.explanations.efficientnet_b7_overlay):
            with Image.open(io.BytesIO(base64.b64decode(b,validate=True))) as im:
                self.assertEqual((im.format,im.size,im.info),("PNG",(32,24),{}))
                im.verify()

    def test_boolean(self):
        r=self.post(route="analyze?include_gradcam=false")
        self.assertEqual(r.json()["explanations"]["status"],"not_requested")
        self.assertEqual(self.post(route="analyze?include_gradcam=x").status_code,422)

    def test_empty(self):
        self.assertEqual(self.post(b"").status_code,400)

    def test_bad_type(self):
        for b in (b"%PDF",b"PK",b"DICM",sample("GIF")):
            self.assertEqual(self.post(b).status_code,415)

    def test_mime(self):
        self.assertEqual(self.post(sample(),"image/jpeg").status_code,415)

    def test_corrupt(self):
        self.assertEqual(self.post(sample()[:20]).status_code,400)

    def test_oversized(self):
        for b in (b"x"*2049,b"x"*20000,sample(size=(65,10)),sample(size=(60,60))):
            self.assertEqual(self.post(b).status_code,413)

    def test_streamed_limit(self):
        chunks=[b'--b\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\n',b'x'*2050,b'\r\n--b--\r\n']
        r=self.client.post('/api/v1/predict',content=iter(chunks),headers={'content-type':'multipart/form-data; boundary=b'})
        self.assertEqual(r.status_code,413)

    def test_animation_mode(self):
        self.assertEqual(self.post(sample(mode="RGBA")).status_code,415)
        animated=sample(save_all=True,append_images=[Image.new("RGB",(32,24),"white")])
        self.assertEqual(self.post(animated).status_code,415)

    def test_multipart(self):
        r=self.client.post("/api/v1/predict",files=[("file",("x",sample()))]*2)
        self.assertEqual(r.status_code,400)
        r=self.client.post("/api/v1/predict",files={"other":("x",sample())})
        self.assertEqual(r.status_code,422)

    def test_cleanup(self):
        import tempfile
        files=[]
        def opened(**kw):
            files.append(tempfile.SpooledTemporaryFile(**kw))
            return files[-1]
        with patch("starlette.formparsers.SpooledTemporaryFile",opened):
            self.post()
            self.post(b"x"*2049)
            self.post(b"invalid")
        self.assertEqual(len(files),3)
        self.assertTrue(all(f.closed and not f._rolled for f in files))

    def test_partial(self):
        self.service.cam.attribute.side_effect=InvalidMap("secret")
        r=self.post(route="analyze")
        self.assertEqual(r.json()["status"],"partial")
        self.assertEqual(r.json()["explanations"]["status"],"invalid_map")
        self.assertNotIn("secret",r.text)
        self.assertEqual(self.post().status_code,200)

    def test_unavailable(self):
        self.app.state.service=None
        for r in (self.client.get("/api/v1/ready"),self.post()):
            self.assertEqual(r.status_code,503)
            UUID(r.json()["request_id"])

    def test_failure_sanitized(self):
        for exc,status in ((RuntimeError("private path"),500),(torch.cuda.OutOfMemoryError(),503)):
            self.service.engine.predict.side_effect=exc
            r=self.post()
            self.assertEqual(r.status_code,status)
            self.assertNotIn("private",r.text)

    def test_invalid_probabilities(self):
        self.service.engine.predict.return_value["probabilities"]["glioma"]=float("nan")
        self.assertEqual(self.post().status_code,500)

    def test_repeated(self):
        a,b=self.post().json(),self.post().json()
        self.assertNotEqual(a["request_id"],b["request_id"])
        self.assertEqual(a["prediction"],b["prediction"])

    def test_capacity(self):
        entered,release=threading.Event(),threading.Event()
        def slow(image):
            entered.set()
            release.wait(5)
            return self.service.engine.predict.return_value
        self.service.engine.predict.side_effect=slow
        with ThreadPoolExecutor(1) as pool:
            task=pool.submit(self.post)
            self.assertTrue(entered.wait(3))
            try:
                self.assertEqual(self.post().status_code,429)
                self.assertEqual(self.client.get("/api/v1/health").status_code,200)
            finally:
                release.set()
            self.assertEqual(task.result().status_code,200)

    def test_cors(self):
        self.assertEqual(self.post(headers={"Origin":"https://example.org"}).status_code,403)
        self.assertEqual(self.post(headers={"Origin":"http://localhost:5173"}).status_code,200)

    def test_drift(self):
        with patch("backend.service.sha256",return_value="bad"),self.assertRaises(ValueError):
            verified_config()

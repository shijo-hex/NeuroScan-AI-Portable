import base64
import io
import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import numpy as np
from PIL import Image
import torch
from backend.tests.test_api import fixture
from backend.tests.test_dicom import sample
from backend.main import create_app
from backend.segmentation_routes import Segmenter
from backend.config import Problem
from segmentation.common import FREEZE,WEIGHTS,digest,pair
from segmentation.measure import area,volume,metrics
from segmentation.model import UNet,loss

def pattern():
    im=np.zeros((128,128),np.uint8)
    im[32:96,32:96]=255
    stream=io.BytesIO()
    Image.fromarray(im).save(stream,'PNG')
    return stream.getvalue()

class Measurements(unittest.TestCase):
    def test_area(self):
        a=np.zeros((20,20))
        a[2:12,2:8]=1
        self.assertEqual(area(a,(.5,.75)),22.5)
        self.assertIsNone(area(a))
        for spacing in [(0,1),(-1,1),(1,np.nan),(1,)]:
            with self.assertRaises(ValueError):area(a,spacing)
        with self.assertRaises(ValueError):area(a+.2,(1,1))

    def test_volume(self):
        mask=np.ones((10,20,30))
        affine=np.diag([.5,1.,-2.,1.])
        self.assertAlmostEqual(volume(mask,affine),6)
        for invalid in [mask[:1],mask[0],mask*2]:
            with self.assertRaises(ValueError):volume(invalid,affine)
        with self.assertRaises(ValueError):volume(mask,np.zeros((4,4)))

    def test_metrics(self):
        self.assertEqual(metrics([2,1,3]),dict(dice=.5,iou=1/3,precision=2/3,recall=.4))
        self.assertEqual(metrics([0,0,4])['precision'],0)
        self.assertEqual(metrics([23,0,0])['dice'],1)

    def test_pair(self):
        a=np.zeros((128,256),np.uint8)
        a[32:96,64:192]=1
        x,y=pair(a*200,a)
        np.testing.assert_array_equal(x>127,y)
        self.assertEqual(set(np.unique(y)),{0,1})
        for m in (a.T,a*2,a*0):
            with self.assertRaises(ValueError):pair(a,m)

    def test_portable_checkpoint(self):
        self.assertEqual(digest(WEIGHTS/'best.pt'),json.loads(FREEZE.read_text())['files']['artifacts/segmentation/best.pt'])
        model=Segmenter('cpu')
        with Image.open(io.BytesIO(pattern())) as image:
            mask=model.predict(image)
        self.assertEqual(mask.shape,(128,128))
        self.assertTrue(set(np.unique(mask)) <= {0,1})

    def test_corrupt_checkpoint_refused(self):
        with patch('backend.segmentation_routes.digest',return_value='bad'),self.assertRaises(Problem) as error:
            Segmenter('cpu')
        self.assertEqual(error.exception.status,503)

    def test_model_and_loss(self):
        model=UNet()
        x=torch.rand(1,1,64,64)
        pred=model(x)
        self.assertEqual(x.shape,pred.shape)
        l=loss(pred,(x>.7).float())
        self.assertTrue(torch.isfinite(l))
        l.backward()
        self.assertTrue(torch.isfinite(model.out.weight.grad).all())

class Fixed:
    version='unit-test'
    def predict(self,image):
        a=np.zeros((image.height,image.width),dtype=np.uint8)
        a[:10,:20]=1
        return a

class Routes(unittest.TestCase):
    def setUp(self):
        self.app=create_app(factory=fixture)
        self.c=self.enterContext(TestClient(self.app))
        self.app.state.segmenter=Fixed()

    def send(self,endpoint='segment?confirm_t1ce=true',data=None):
        return self.c.post('/api/v1/'+endpoint,files={'file':('SECRET.png',pattern() if data is None else data,'image/png')})

    def test_raster(self):
        r=self.send()
        self.assertEqual(r.status_code,200)
        self.assertNotIn('SECRET',r.text)
        self.assertEqual(r.headers['cache-control'],'no-store')
        d=r.json()
        self.assertIsNone(d['area_mm2'])
        self.assertEqual(d['foreground_pixels'],200)
        for key in ['mask_png','overlay_png']:
            im=Image.open(io.BytesIO(base64.b64decode(d[key])))
            self.assertEqual(im.size,(128,128))
            if key=='mask_png':self.assertEqual(set(np.unique(im)),{0,255})

    def test_dicom(self):
        def post(item):
            return self.c.post('/api/v1/dicom/segment?confirm_t1ce=true&slice_number=1',
                files={'files':('SECRET123.dcm',item)})
        self.assertEqual(post(sample(PixelSpacing=[.5,1])).status_code,422)
        r=post(sample(PixelSpacing=[.75,1]))
        self.assertEqual(r.status_code,200)
        self.assertNotIn('SECRET123',r.text)
        self.assertEqual(r.json()['height'],144)
        self.assertEqual(r.json()['area_mm2'],200)
        self.assertEqual(post(sample(BodyPartExamined='KNEE')).status_code,422)
        self.assertEqual(post(sample(Modality='CT')).status_code,415)

    def test_controls(self):
        self.assertEqual(self.send('segment').status_code,422)
        self.assertEqual(self.send(data=b'invalid').status_code,415)
        with patch.object(self.app.state.slot,'locked',return_value=True):
            self.assertEqual(self.send().status_code,429)
        self.app.state.segmenter=None
        with patch('backend.segmentation_routes.FREEZE',FREEZE.with_suffix('.missing')):
            self.assertEqual(self.send().status_code,503)
        self.assertEqual(self.c.get('/api/v1/ready').status_code,200)


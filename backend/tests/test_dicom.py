"""Synthetic MR instances for HTTP regression and the local browser demo."""
import base64
import io
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import MRImageStorage, ExplicitVRLittleEndian, ImplicitVRLittleEndian, DeflatedExplicitVRLittleEndian

from backend.main import create_app
from backend.tests.test_api import fixture


def sample(z=0, syntax=ExplicitVRLittleEndian, **fields):
    meta=FileMetaDataset()
    meta.TransferSyntaxUID=syntax
    ds=FileDataset(None,{},file_meta=meta,preamble=bytes(128))
    ds.SOPClassUID=MRImageStorage
    ds.SOPInstanceUID=f"2.25.55555.{z+100}"
    ds.StudyInstanceUID="2.25.55555.1"
    ds.SeriesInstanceUID="2.25.55555.2"
    ds.FrameOfReferenceUID="2.25.55555.3"
    ds.PatientName="PRIVATE^SENTINEL"
    ds.PatientID="SECRET123"
    ds.StudyDate="19980101"
    ds.add_new((0x0011,0x1010),"LO","HIDDEN_TAG")
    ds.Modality="MR"
    ds.BodyPartExamined="HEAD"
    ds.MRAcquisitionType="2D"
    ds.ImageType=["ORIGINAL","PRIMARY"]
    ds.PixelSpacing=[1,1]
    ds.ImageOrientationPatient=[1,0,0,0,1,0]
    ds.ImagePositionPatient=[0,0,z]
    ds.Rows,ds.Columns=192,224
    ds.SamplesPerPixel=1
    ds.PhotometricInterpretation="MONOCHROME2"
    ds.BitsAllocated,ds.BitsStored,ds.HighBit,ds.PixelRepresentation=16,12,11,1
    y,x=np.mgrid[-96:96,-112:112]
    r=np.hypot(x/95,y/83)
    a=np.where(r<1,300+70*np.sin(x/4+z)+90*np.cos(y/5)+400*(r>.89),-300)
    a[(x-30+z)**2+(y+20)**2<324]=1120
    ds.PixelData=a.astype("<i2").tobytes()
    for k,v in fields.items():
        if v is None:
            delattr(ds,k)
        else:
            setattr(ds,k,v)
    out=io.BytesIO()
    ds.save_as(out,enforce_file_format=True)
    return out.getvalue()


class DicomTests(unittest.TestCase):
    def setUp(self):
        self.client=self.enterContext(TestClient(create_app(factory=fixture)))

    def send(self,*items,path="inspect",status=200):
        response=self.client.post("/api/v1/dicom/"+path,files=[
            ("files",("SECRET123.dcm",data,"application/octet-stream")) for data in items])
        self.assertEqual(response.status_code,status,response.text[:200])
        self.assertEqual(response.headers["cache-control"],"no-store")
        for tag in ("SENTINEL","SECRET123","19980101","HIDDEN_TAG","2.25.55555"):
            self.assertNotIn(tag,response.text)
        return response.json()

    def pixels(self,data):
        return np.asarray(Image.open(io.BytesIO(base64.b64decode(self.send(data)["slices"][0]["preview_png"]))))

    def test_single_and_privacy(self):
        r=self.send(sample(syntax=ImplicitVRLittleEndian,ContrastBolusAgent="SECRET123"))
        self.assertTrue(r["slices"][0]["eligible"])
        self.assertEqual(r["contrast"],"Agent tag present")
        self.assertEqual(r["transforms"]["resnet50"]["top"],16)

    def test_order_and_selected_pixels(self):
        items=[sample(i) for i in (8,0,4)]
        r=self.send(*items)
        self.assertEqual([s["offset_mm"] for s in r["slices"]],[0,4,8])
        self.assertEqual(r["slices"][1],dict(self.send(sample(4))["slices"][0],ordinal=2,offset_mm=4))
        a=self.send(*items,path="analyze?slice_number=2")
        self.assertTrue(a["result"]["explanations"]["available"])
        self.assertEqual(a["slice_number"],2)
        self.send(*items,path="analyze?slice_number=4",status=422)

    def test_signed_window(self):
        v=np.resize(np.array([-2,-1,0,1],"<i2"),256)
        fields=dict(Rows=16,Columns=16,PixelData=v.tobytes(),WindowCenter=3,WindowWidth=7,RescaleSlope=2,RescaleIntercept=3)
        np.testing.assert_array_equal(self.pixels(sample(**fields))[0,:4],[0,64,149,234])
        np.testing.assert_array_equal(self.pixels(sample(**fields,PhotometricInterpretation="MONOCHROME1"))[0,:4],[255,191,106,21])

    def test_unsigned_padding(self):
        d=sample(Rows=16,Columns=16,PixelData=bytes(range(256)),BitsStored=8,BitsAllocated=8,HighBit=7,
                 PixelRepresentation=0,PixelPaddingValue=255,WindowCenter=128,WindowWidth=256)
        self.assertEqual(self.pixels(d)[-1,-2:].tolist(),[254,0])

    def test_aspect(self):
        r=self.send(sample(PixelSpacing=[.5,1]))
        self.assertEqual((r["width"],r["height"]),(224,96))
        self.assertEqual(r["transforms"]["efficientnet_b7"]["height"],257)

    def test_preview_only(self):
        for kw in [dict(ImageOrientationPatient=[0,1,0,0,0,1]),dict(BodyPartExamined="KNEE"),
                   dict(ImageType=["DERIVED","SECONDARY"]),dict(PixelData=bytes(192*224*2))]:
            data=sample(**kw)
            self.assertFalse(self.send(data)["slices"][0]["eligible"])
            self.assertEqual(self.send(data,path="analyze?slice_number=1",status=422)["code"],"preview_only")

    def test_corrupt(self):
        for data in [b"SECRET123",sample()[:-30],sample(PixelData=None),sample(ImagePositionPatient=None),
                     sample(PixelSpacing=[0,1]),sample(RescaleSlope=1),sample(ImageOrientationPatient=[1,0,0,1,0,0])]:
            self.send(data,status=400)

    def test_unsupported(self):
        for kw in [dict(Modality="CT"),dict(NumberOfFrames=2),dict(syntax=DeflatedExplicitVRLittleEndian),
                   dict(BurnedInAnnotation="YES"),dict(PhotometricInterpretation="RGB"),dict(VOILUTFunction="SIGMOID")]:
            self.send(sample(**kw),status=415)

    def test_mixed_duplicate_geometry(self):
        for data in [sample(),sample(5,SeriesInstanceUID="2.25.111"),sample(5,ImagePositionPatient=[0,0,0]),
                     sample(5,PixelSpacing=[2,2]),sample(5,ImagePositionPatient=[2,0,5]),
                     sample(5,SOPInstanceUID="2.25.55555.100")]:
            self.send(sample(),data,status=400)
        self.send(sample(),sample(5),sample(12),status=400)

    def test_limits(self):
        self.send(*([b"x"]*65),status=400)
        self.send(bytes(8388609),status=413)
        self.send(sample(Rows=2049),status=413)
        with patch("backend.dicom_import.MAX_PIXELS",50000):
            self.send(sample(),sample(5),status=413)
        with patch("backend.dicom_routes.MAX_REQUEST",1024):
            self.send(sample(),status=413)

    def test_busy(self):
        with patch.object(self.client.app.state.slot,"locked",return_value=True):
            self.send(sample(),status=429)


if __name__=="__main__":
    from ensemble.validate_probabilities import OUTPUT_DIR
    dest=OUTPUT_DIR/'synthetic'
    dest.mkdir(parents=True,exist_ok=True)
    for index,z in enumerate([8,0,4]):
        path=dest/f"demo{index}.dcm"
        if not path.exists():
            path.write_bytes(sample(z))
        assert path.read_bytes()==sample(z)



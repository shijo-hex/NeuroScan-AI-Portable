# Portable Stage 11 implementation and verification

[Portable analysis](http://localhost:5180/analysis) · [API documentation](http://127.0.0.1:8010/docs) · [Limitations](stage11/LIMITATIONS.md) · [Checkpoint setup](CHECKPOINTS.md)

## Run locally

The verified Windows installation uses Python 3.11.9, torch 2.14.1+cu132, torchvision 0.29.1+cu132, Node 24.24.0 and npm 11.11.0. All three trained models are present locally. No training dataset, h5py or source repository is required at runtime. See the [README](../README.md) for rebuilding the environment after a move. The local .venv, .tools and frontend/node_modules are installed and excluded from Git. Use PowerShell in the portable folder.

```powershell
.\start.ps1 -ApiPort 8010 -UiPort 5180
```

Do not start a second instance while these ports are occupied. Ctrl+C stops the launcher in a foreground terminal. To stop the background demo on 8010, use the supervisor's local stop signal from this folder.

```powershell
New-Item -ItemType Directory -Force .runtime | Out-Null
Set-Content -Path .runtime/stop-8010 -Value (Get-Date -Format o)
```

## Use and scope

Choose the local demo image `examples/t1ce-validation.png` (optional, excluded from Git) in MRI Analysis. Run classification, scroll to U-Net tumor segmentation and confirm the input. Run segmentation, inspect opacity and download the report after the mask appears. The PDF has a separate page for the binary mask and 55% overlay. For DICOM, opt in at the inspector before submitting the selected eligible slice. The U-Net is independent of Grad-CAM and the classifier. The original probability fusion and class order are unchanged.

The model is a 160 × 160 binary 2D U-Net trained on contrast-enhanced T1 tumor-positive brain slices. It uses grayscale min–max scaling, aspect-preserving fitting, threshold 0.5, padding removal and nearest-neighbor mask restoration. Physical area is computed only on the DICOM path with validated and resize-adjusted spacing. A standalone 3D measurement helper is tested on synthetic data. The application provides no study-level volume or growth interpretation.

## What changed

- Added the segmentation runtime, geometry functions, FastAPI endpoints, model checkpoint and freeze metadata. The portable loader uses MRI_CHECKPOINT_DIR/segmentation/best.pt and MRI_CONFIG_DIR/segmentation.json. Historical paths in the freeze are provenance keys only. The output directory can be empty on a fresh install.
- Updated the React analysis page, DICOM controls, session result type, viewer, report generator, API documentation and verification commands. The frontend dependency lockfile is unchanged.
- The original project was read only. No training, calibration, or test-split evaluation was repeated. The pre-update portable files are backed up locally under .runtime/before-stage11. Training archives, optimizer states and raw collections were excluded. See [source and modifications](../examples/README.md) for the single local validation demonstration image.

## Verification in the portable folder

| Check | Result |
|---|---|
| Model integrity and environment | All three hashes matched. Local module origins, CUDA, pip check and OpenAPI equality passed. |
| Backend | 46 tests passed including CPU U-Net loading, hash rejection, measurements, input validation and both segmentation routes. |
| Frontend | 17 unit tests, ESLint, TypeScript production build and three existing Edge suites passed. |
| Classification regression | Four previously selected validation JPEGs matched the original live backend. Maximum probability difference was zero across both models and fusion. All eight Grad-CAM overlays were identical. |
| Segmentation regression | The 512 × 512 validation PNG produced 1,283 foreground pixels. All 262,144 mask pixels and the PNG bytes matched the saved main-project output. Physical area was null. |
| DICOM and report | Synthetic DICOM produced 818 pixels and 818 mm² with fixture geometry. Slider endpoints, mobile layout, two PDF pages, two images on page two and the report values passed. A positive prediction on an artificial pattern illustrates false-positive risk. |

The Starlette HTTP test client reported a deprecation warning. No dependencies were upgraded. Local evidence is under results/stage11 and results/validation-demo/stage11. Run the following with the service running. Live verification requires Edge and the PDF utilities pdfinfo and pdftoppm.

```powershell
.\verify.ps1 -Live -ApiPort 8010 -UiPort 5180
```

By default, automated segmentation checks use synthetic inputs. Set SEG_VALIDATION_PNG to the absolute path of the local example for the validation demo. The model is for academic use only.

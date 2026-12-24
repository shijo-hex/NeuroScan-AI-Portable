# NeuroScan AI

Local academic brain MRI classification and segmentation prototype. Compare ResNet-50 and EfficientNet-B7, inspect their equal-weight prediction, view both Grad-CAM overlays and export a PDF. A model probability cannot establish clinical certainty. Do not use for diagnosis.

## Start from a GitHub checkout

This repository contains source code only. Before setup, request the ResNet-50, EfficientNet-B7 and U-Net checkpoints from the project owner through an approved private channel. Follow the [checkpoint guide](docs/CHECKPOINTS.md) for file locations and SHA-256 checks. Git LFS is not required. Continue with [Windows setup](#first-setup-on-another-windows-x64-machine), then try the [synthetic DICOM demo](examples/README.md) without patient data.

## Current local installation

[Open the portable application](http://localhost:5180/analysis) · [Local API](http://127.0.0.1:8010/docs) · [Stage 11 guide](docs/STAGE11.md)

On the prepared computer the dependencies are installed. If the services have stopped, open PowerShell in this folder and run the command below. The alternate ports let the original application stay open. Do not launch a second copy on the same ports.

```powershell
.\start.ps1 -ApiPort 8010 -UiPort 5180
```

If you already have the optional local example (excluded from Git), select examples/t1ce-validation.png in MRI Analysis, run classification, then scroll to U-Net tumor segmentation. Confirm the contrast-enhanced T1 input and select Run segmentation. The orange mask has adjustable opacity. Download PDF after it finishes for a second page. For an eligible DICOM slice choose Include U-Net segmentation before analysis. JPEG and PNG give pixel counts only. Estimated area requires valid DICOM spacing. No volume or growth estimate is provided.

## First setup on another Windows x64 machine

Use PowerShell in this folder. Install 64-bit Python 3.11 with the Python launcher. Use Node 24 and npm 11, or add -LocalNode to setup to fetch the hash-checked Windows x64 Node 24.24.0 and npm 11.11.0 archives into .tools. Keep a short, writable local path. Allow several GB for installation and extra space for package caches. Internet access is needed for an uncached setup. Check [model files](docs/CHECKPOINTS.md) first if using a source-only checkout.

```powershell
# NVIDIA machine with a driver supporting CUDA 13.2
.\setup.ps1 -Build cu132 -LocalNode
.\start.ps1
```

For CPU use the following instead. CPU processing can take longer. Increase VITE_TIMEOUT_MS in the root .env if needed.

```powershell
.\setup.ps1 -Build cpu -LocalNode
.\start.ps1 -Device cpu
```

Setup checks hashes and versions, creates a local .venv, installs pinned Python packages and uses npm ci with frontend/package-lock.json. Run once after copying to a new machine. Do not transfer a virtual environment. Subsequent launches require only start.ps1. The verified system used Python 3.11.9, Windows, 16 GB RAM and an RTX 3050 laptop GPU with 6 GB VRAM. These are observed specifications, not measured minimums.

Use [the dashboard](http://localhost:5173) and [API docs](http://127.0.0.1:8000/docs). Ctrl+C in the launcher stops both. If the original application is still running, use separate ports.

```powershell
.\start.ps1 -ApiPort 8010 -UiPort 5180
```

Then use [the alternate dashboard](http://localhost:5180) and [alternate docs](http://127.0.0.1:8010/docs). The launcher refuses busy ports, waits for API readiness and binds only to loopback. Run one worker. Avoid simultaneous GPU jobs.

## Use

1. Open MRI Analysis. Choose an authorized static RGB or grayscale JPEG or PNG. Check the preview and choose Analyze MRI. The default raster limit is 10 MiB and 4,194,304 pixels.
2. Alternatively choose DICOM series. Inspect previously de-identified classic MR files after checking pixels for identifiers, select one eligible axial slice and request analysis. See [synthetic demo](examples/README.md), [conversion](docs/DICOM_IMPORT_METHODOLOGY.md) and [limits](docs/DICOM_LIMITATIONS.md).
3. Review all four probabilities, individual predictions and shared-target attribution maps. Session history is in browser memory. Exported reports and overlays contain pixels and remain on disk. Never share private data.

## Architecture and contents

| Folder | Purpose |
|---|---|
| frontend | React, TypeScript, Vite, Tailwind, dashboard metrics, comparison, PDF, tests |
| backend | FastAPI, schemas, local docs, request validation, DICOM, one inference slot and HTTP tests |
| segmentation | 2D U-Net, mask preparation and geometry utilities |
| models, training | TorchVision architectures and the original image transform only |
| ensemble, explainability | FP32 softmax, 50:50 probability fusion, Grad-CAM and spatial alignment |
| checkpoints, configs, artifacts | Three local best checkpoints, frozen YAML and integrity metadata |
| scripts, tests, examples | Launch, verification, browser checks and synthetic demonstration instructions |
| docs, results | Research and API documentation, locally generated outputs |

The loader verifies the classifier checkpoints and checks the U-Net on first use before deserialization. No training collection or reference repository is needed. An image is fitted with bilinear interpolation and black padding at 224 and 600 pixels, normalized with ImageNet statistics and passed to both networks. Class order is glioma, meningioma, no_tumor, pituitary. Both maps target the ensemble decision. Grad-CAM cannot establish tumor boundaries, size or growth.

## Configuration and API

Copy .env.example to .env in this folder for optional overrides. Use simple unquoted KEY=value lines. Shell variables take precedence, followed by root .env and example defaults. Launch arguments override ports and device. Root-relative or absolute directories are accepted for MRI_CHECKPOINT_DIR, MRI_CONFIG_DIR and MRI_OUTPUT_DIR. Keep identical files and names. The output directory is for demo and test evidence only. Uploaded scans are not persisted by the API. Set MRI_DEVICE to auto, cuda or cpu. VITE_API_BASE_URL must be a local HTTP origin with an explicit port, without /api/v1. MRI_UI_PORT controls the frontend. Never put secrets into VITE variables. frontend/.env.example documents standalone Vite settings.

Under /api/v1 the GET endpoints are /health, /ready and /models. POST /predict, /explain or /analyze with a multipart file field. POST /dicom/inspect then /dicom/analyze?slice_number=2 with repeated files fields. POST /segment or /dicom/segment only with explicit T1 contrast confirmation. [Full API contract](docs/API_DOCUMENTATION.md).

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready
.\verify.ps1
# With services running, Edge and pdfinfo on PATH for the live PDF check
.\verify.ps1 -Live -ApiPort 8010 -UiPort 5180
```

The first verification runs local import, digest, dependency, backend, lint, unit and production build checks. Live mode adds generated raster, DICOM, CUDA or CPU inference and browser checks. Use default ports by omitting the port options. The optional comparison command requires two already running local apps and explicitly authorized validation JPEGs. Run once per empty comparison output directory.

```powershell
.\.venv\Scripts\python.exe -m tests.compare http://127.0.0.1:8000 http://127.0.0.1:8010 .\authorized-validation.jpg
```

The separate frontend npm run e2e suite expects UI_URL and VALIDATION_FILES, a JSON array of four authorized validation JPEG paths. PDF_CHECK=1 adds pdfinfo and pdftoppm validation. Never use the consumed test set.

## Troubleshooting

- Missing checkpoint or hash mismatch — restore exact files from the authorized owner, including original configuration bytes. See [checkpoint guide](docs/CHECKPOINTS.md).
- Missing npm — run setup with -LocalNode. Missing Python — install x64 Python 3.11 with py.exe. Use a PowerShell session permitted by your organization.
- Missing GPU support — check driver and wheel build. Select the CPU setup if needed. Check pip availability for exact pinned builds before changing environments. An offline -CacheDir may supply matching wheels and, with -LocalNode, node.tgz and npm.tgz. npm still requires its own populated cache or registry access.
- Offline UI — verify both ports, matching origins and /ready. A 429 indicates the shared service is busy. Wait before trying again. An unsupported DICOM may be rejected or limited to preview.

## Evidence and release boundary

[Stage 9 internal image-level results](docs/RESEARCH.md) were 94.98% ResNet-50 accuracy, 93.23% EfficientNet-B7 accuracy, 94.85% ensemble accuracy and 94.65% ensemble macro-F1. These figures do not establish patient independence or clinical reliability on hospital MRI. The dashboard shows aggregate validation metrics. No new benchmark was run.

Read the [package audit](PORTABLE_PACKAGE_REPORT.md) and [licensing checklist](LICENSE_GUIDANCE.md) before any publication. No license has been chosen. The Git ignore rules exclude weights, protected data, reports, environments and build products.


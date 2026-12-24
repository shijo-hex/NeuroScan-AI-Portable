# NeuroScan AI portable package audit

**Stage 11 update.** The current local installation has three verified checkpoints, optional segmentation, DICOM slice area and two-page PDF output. Dependencies remain installed. See the [current audit](docs/STAGE11.md) and [launch instructions](README.md). The earlier packaging record below describes the original export.

## Original Stage 10 export

**Verified on Windows x64 in the new NeuroScan-AI-Portable folder under Desktop/project.** This report sits at the package root. The local handoff is about 952 MB (908 MiB). It includes the two trained checkpoints. Run setup.ps1 once before starting this clean distribution. See the [installation guide](README.md).

## Discovery and scope

The original project status, Stage 7 to 10 reports, dataset licensing notes, inference paths, startup scripts, configuration, API schema, tests and dependency manifests were inspected. Stage 10 was present and working. The source CUDA backend and Vite frontend occupied 8000 and 5173. They were left running. The original scripts relied on a parent virtual environment, a frontend-local Node toolchain and historical evidence directories. The setup documentation contained workstation paths. No original installation directory or source root is referenced by the portable application.

| Included | Treatment |
|---|---|
| frontend | React 19.3.1, TypeScript, Vite 7.3.8, styles, tests, configs and unchanged lockfile and aggregate metrics. Browser tests accept alternate origins and filenames. |
| backend | FastAPI 0.168.4, Starlette 1.11.2, local OpenAPI, raster and pydicom 3.0.2 routes, shared inference, service integrity checks and HTTP tests. |
| models, training, ensemble, explainability | Both architectures, transform, softmax, probability fusion, Grad-CAM, alignment and overlays. Original import boundaries retained. Removed unused training, manifest and gallery dependencies. |
| configs and artifacts | Both frozen YAML files and the two pinned JSON records. Historical path names remain provenance. Configuration and checkpoint roots resolve independently of the source tree. |
| scripts and tests | PowerShell setup, startup, verification, loopback supervisor, synthetic smoke tests and optional original-versus-portable comparison. |
| docs and examples | Research summary, API, methodology, limitations, dependency and license guidance, sanitized verification records, instructions for generating synthetic examples. |

Excluded datasets, source images, patient material, historical training/resume weights, research galleries, reference libraries, archives, original environments, npm installs, caches, private configuration, generated PDFs, .git and unrelated training/evaluation tooling. No real MRI example is redistributed. New installation and test outputs were separated after verification. A temporary local audit cache remains outside the package and is unnecessary for normal online setup.

## Integrity

| File | Bytes | SHA-256 |
|---|---:|---|
| resnet50_best.pt | 282690739 | b12c58c20db9fe57bfbbd3a2e749d80d9c8530022bd29f45fc194eb7eb4378b2 |
| efficientnet_b7_best.pt | 668972999 | 3d1ae3c47bc1d9a2ba951ed2b8c1c5ae93adc1ff458fa5b58f1371ff2ab36156 |

The supplied ResNet string was 63 characters. The verified value includes a second 2 in the sequence 30022bd. Source bytes, frozen YAML, pinned Stage 6 records and package copies agree. Both models remain at epoch 15. All 473 original protected entries passed the existing Stage 10 integrity check after packaging. No training, split change, reweighting or held-out test inference occurred. [Baseline file hashes](docs/baseline.json).

## Verification

Fresh local installation used Python 3.11.9, CUDA 13.2 PyTorch 2.14.1, TorchVision 0.29.1, NumPy 2.4.6, Pillow 13.0.0, Matplotlib 3.11.2, PyYAML 6.0.5, Node 24.24.0 and npm 11.11.0. The [Python pins](requirements.txt) cover 42 packages. npm ci installed 342 packages from the [lock](frontend/package-lock.json). Verified setup used local wheel and archive caches. The initial offline staging picked Python 3.15 MarkupSafe and only the Python 2 tag for dual-tag tzdata. Selecting the matching cached wheels corrected both issues without changing versions. A network-only fresh download and CPU-only wheel installation were not independently exercised.

| Check | Outcome |
|---|---|
| Imports, pip check, hashes | Passed with isolated site packages and cleared PYTHONPATH. Loaded application modules resolved under this folder. |
| Startup and shutdown | Ready on CUDA at 127.0.0.1 port 8010, Vite on localhost port 5180. Original OpenAPI contract matched exactly. Duplicate startup refused. Portable processes shut down and both ports released. |
| Automated backend | 36 passed including DICOM, errors, privacy filtering and concurrency. |
| Frontend | ESLint, 17 unit tests, TypeScript and production build passed. All three Edge suites passed, including four validation uploads, overlays, PDF, session history, navigation and error states. |
| Raster and model behavior | JPEG and PNG smoke checks passed. Four-class normalization, argmax, 50:50 arithmetic and both attribution maps verified. |
| Cross-application comparison | Last four validation records in the historical selection list, one per class. Checked validation membership and file hashes before use. All 48 probability values matched exactly at absolute tolerance 0.000001, maximum difference 0. All four targets and eight overlay payloads matched. Per-image hashes are retained locally. |
| DICOM and PDF | Invalid input rejected. Synthetic series ordered at 0, 4 and 8 mm. Slice 2 matched separate PNG inference and both CAMs byte for byte. One-page PDF had three images and matching top probabilities. [Evidence](docs/dicom-verification.json). |
| CPU execution | A real CPU service using the CUDA-capable build analyzed a synthetic DICOM and returned both overlays. CPU and GPU equality was not tested. |

The existing [Stage 9 figures](docs/RESEARCH.md) are internal image-level results. The four validation cases and synthetic inputs establish functional consistency only. Clinical accuracy and patient-level independence remain unverified.

## Release boundary

An isolated local Git rules check confirmed that checkpoints, environments, uploads, .env files, PDFs and generated outputs are ignored. Frozen configuration and metadata are protected against Git newline conversion. Both weights exceed ordinary GitHub file limits. Use [private manual supply](docs/CHECKPOINTS.md). There is no approved public model location. No project license was selected, no remote was created and nothing was uploaded. Resolve upstream code, data and model rights with the owner before publishing. See [license guidance](LICENSE_GUIDANCE.md).

Maintenance warnings include deprecated ESLint 9.39.5 and Starlette's legacy httpx TestClient integration. Both passed the pinned tests. Review upgrades separately. No clinical validation, public hosting or production security assessment is implied.


# MRI research API v1

[Swagger UI](http://127.0.0.1:8000/docs) · [ReDoc](http://127.0.0.1:8000/redoc) · [Exported OpenAPI](../backend/openapi.json) · [PowerShell examples](../README.md)

Academic research only. A valid upload does not prove the image is a brain MRI. Any accepted image can receive a four-class prediction. Confidence is an uncalibrated maximum class probability. Do not use this service for clinical diagnosis.

| Method | Path | Contract |
|---|---|---|
| GET | / | Project, version, service state, disclaimer and docs |
| GET | /api/v1/health | Liveness without inference |
| GET | /api/v1/ready | Models, ensemble, Grad-CAM and device. HTTP 503 when unavailable |
| GET | /api/v1/models | Public input rules, weights, resolutions and classes |
| POST | /api/v1/predict | Classification only |
| POST | /api/v1/explain | Classification plus two shared-target overlays |
| POST | /api/v1/analyze | Same output with query option include_gradcam, default true |

For the three raster operations above, expand a POST operation in Swagger, choose **Try it out**, select the file, optionally change include_gradcam and choose **Execute**. Send exactly one multipart/form-data field named file. Browser clients should let FormData set its boundary. Use image/jpeg for JPG and JPEG, or image/png. Default limits are 10 MiB of file data plus 16 KiB multipart allowance, 30 seconds for reception, 4096 pixels per axis and 4,194,304 total pixels. Extreme aspect ratios above 224 to 1 are rejected. Send a static RGB or 8-bit grayscale frame. No alpha, palette, animation, DICOM, NIfTI, archives or documents. Filenames are ignored. EXIF orientation is applied before metadata removal and model preprocessing.

## Raster response

Every inference response includes request_id, status, prediction, individual_models, ensemble, explanations, processing_time_ms, prediction_ms, gradcam_ms, disclaimer and input_warning. Each prediction includes class_id, class_name, confidence and four probabilities in glioma, meningioma, no_tumor, pituitary order. The ensemble uses 0.5 each. The X-Request-ID header correlates requests. Processing time excludes HTTP transport and response serialization.

**Actual response excerpt from validation V01** (rounded for reading)

```json
{
  "status": "success",
  "prediction": {
    "class_id": 0, "class_name": "glioma", "confidence": 0.5819062144,
    "probabilities": {"glioma":0.5819062144,"meningioma":0.4180936882,"no_tumor":5.49596e-8,"pituitary":4.00075e-8}
  },
  "ensemble": {"resnet50_weight":0.5,"efficientnet_b7_weight":0.5,"models_agree":false}
}
```

Render only if explanations.available is true. Prefix resnet50_overlay and efficientnet_b7_overlay with data:image/png;base64, for local display. Metadata records target index, layer, side, content box, logit, activation shape and gradient maximum. Each heatmap explains its model's logit for the ensemble choice. Each uses native Stage 6 normalization and alignment to oriented MRI dimensions. These are spatial cues without confirmed tumor boundaries. They cannot measure tumor size or growth.

HTTP 200 with status partial means prediction succeeded but attribution did not. Both overlays are null and explanations.status is invalid_map, capacity or failed. Normal status values are valid and not_requested. No substitute maps are returned.

**Illustrative error**

```json
{"request_id":"88bb645c-3d36-4dd9-a485-72628d449159","code":"busy","message":"One analysis is already active. Retry later."}
```

400 covers empty, malformed or corrupt uploads. 403 rejects unapproved origins. 413 signals size or dimension limits. 415 covers format, MIME or mode. 422 covers invalid fields or options. Retry 429 after the active operation completes. A 500 indicates unexpected processing failure. For 503 check device memory and readiness. Transport-level host and CORS preflight rejection may be handled directly by middleware.

## Privacy boundary

Run on 127.0.0.1 only. Local frontend origins localhost and 127.0.0.1 on port 5173 are allowed. No public hosting, authentication, persistent image storage or third-party inference. Upload spools remain in RAM and are closed on success or error. Overlay pixels can still identify sensitive content, including embedded text. No de-identification of visible pixels is performed. Local clients can read responses. Keep browser history, screenshots and client logs private. Documentation scripts are served locally. Disable access logs as shown in the setup guide.

Before any public use require an independent security and privacy review, access controls, HTTPS, audited dependency management, request quotas, logging redaction, retention and consent rules, monitoring, isolated execution and appropriate clinical and regulatory review.

## Stage 10 local DICOM routes

Send multipart/form-data with one repeated binary field named `files` per instance. Do not include identifiers in filenames, request URLs or extra fields. The browser uses neutral filenames. Submit only previously de-identified classic MR files checked for visible identifiers. Limits are 64 instances, 8 MiB per file, 48 MiB total including overhead, 30 seconds for reception, 2,097,152 pixels per slice and 8,388,608 total. See [supported encoding and geometry](DICOM_IMPORT_METHODOLOGY.md).

| POST route | Return value |
|---|---|
| /api/v1/dicom/inspect | Inspection with modality, count, rows, columns, spacing_mm in row and column order, step_mm or null, plane, acquisition, contrast indicator, pixel format, converted width and height, model transforms, warning and physically ordered slices |
| /api/v1/dicom/analyze?slice_number=2&include_gradcam=true | Resubmit the same files. Required one-based sorted slice_number, optional include_gradcam defaults true. Returns slice_number, count, png_sha256, warning and result using the existing Analysis schema |

Each slice has ordinal, offset_mm from first, eligible, reason, scaling and preview_png as raw base64. No uploaded filename, absolute position, date, UID or free-text patient field is returned. Inspect does not invoke models. Analyze repeats validation and rejects preview-only selections. Verify the SHA-256 digest of the decoded preview before pairing with results. Do not cache or log these responses. The existing /models formats list applies to raster uploads.

Errors use the existing request_id, code and message envelope. Examples include 400 mixed_series, duplicate, geometry or malformed multipart including excess files, 413 too_large, 415 syntax or modality, 422 selection or preview_only and 429 busy. Use [setup examples](../README.md). The interactive schema is available at /docs.
## Stage 11 single-slice segmentation

The optional U-Net has two separate POST routes. Both require confirm_t1ce=true and the same origin and upload rules as the corresponding original routes. Use only authorized de-identified contrast-enhanced T1 brain slices. The user must verify the acquisition. The classifier and attention maps remain independent.

| Route | Request |
|---|---|
| /api/v1/segment?confirm_t1ce=true | One JPEG or PNG multipart file in the file field |
| /api/v1/dicom/segment?confirm_t1ce=true&slice_number=1 | The same series as inspection in repeated files fields. One-based position-sorted eligible slice |

Minimum displayed side 64 pixels and maximum aspect ratio 2 to 1. Return fields include request_id, model_version, modality, warning, source_sha256, slice_number, width, height, foreground_pixels, area_mm2, mask_png and overlay_png. The PNG fields are raw base64 with the original displayed dimensions. White denotes the binary foreground. Orange denotes the overlay at 55% opacity. source_sha256 covers original raster bytes or the exact DICOM conversion. area_mm2 is null for JPEG and PNG. The DICOM calculation uses corrected pixel spacing. No volume or growth is returned.

Missing confirmation and unsupported geometry produce 422, blank input 400, a busy shared slot 429 and missing or invalid model 503. Existing format, size and privacy checks apply. The service verifies the best checkpoint against the Stage 11 freeze on first use. /ready describes classification. A segmentation failure leaves classification available. No mask, metadata or image is saved by the API.


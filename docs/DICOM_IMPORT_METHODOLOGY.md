# DICOM import methodology

Stage 10 adds a local input adapter to the frozen image classifier. The [source](../backend/dicom_import.py) uses pydicom 3.0.2 for Part 10 parsing and NumPy and Pillow for the supported native pixel path. No codec, reconstruction library or SimpleITK dependency is needed for this subset.

## Accept one series

1. The browser requires permission and prior de-identification acknowledgement. It submits neutral multipart names to loopback. The [server](../backend/dicom_routes.py) accepts up to 64 files, 8 MiB each and 48 MiB including multipart overhead within 30 seconds. One shared slot covers reception, conversion and model work. The parser buffers in RAM, closes upload handles and returns no server-side session token.
2. Read the Part 10 preamble and file meta. Accept only native implicit or explicit VR little endian. Check classic MR Image Storage, MR modality, matching media SOP class and instance, valid study, series, frame of reference and SOP instance UIDs, single frame and biped geometry. IDs stay internal. Read selected attributes only. Disallow declared burned-in annotation and recognizable features.
3. Require 16–2048 rows and columns, at most 2,097,152 pixels per slice and 8,388,608 per request. Require one monochrome sample per pixel, 8 or 16 allocated bits, valid stored bits, aligned high bit, signed or unsigned representation and exact pixel byte count with even-length padding. The total bounds source pixels. Arrays and PNG responses also consume memory.
4. Require common study, series, spatial reference, dimensions, encoding, acquisition type and contrast-tag presence. Check finite position, positive pixel spacing up to 100 mm and orthonormal row and column directions. Project positions onto the normalized cross product of the two orientation vectors and sort ascending. Use offsets relative to the first slice. Reject repeated SOPs, identical pixel bytes, gaps at or below 0.001 mm, lateral drift of 0.1 mm or more and gaps outside 0.01 mm plus 1% of the median step. The median step measures center spacing, distinct from slice thickness. Geometry follows [DICOM PS3.3 C.7.6.2](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.6.2.html). The thresholds are local research choices.
5. Preview in stored orientation. Only axes close to (1,0,0) and (0,1,0) within about 0.001 are eligible. Exclude declared non-head regions, scout, localizer, derived, secondary, mosaic and constant display slices from inference. Absence of a body tag does not prove brain anatomy. The user explicitly chooses a slice. No automatic series diagnosis is computed.

## Convert each slice

Mask unused bits and sign-extend from BitsStored. Exclude the inclusive padding value or range and reject all-padding input. Apply paired finite slope and intercept when supplied, otherwise use identity. Reject zero slope, incomplete pairs, unsupported LUT sequences, presentation shapes and non-LINEAR VOI functions.

For first center c and width w greater than one, calculate (x − (c − 0.5)) / (w − 1) + 0.5. Width one thresholds above c − 0.5. See [DICOM PS3.3 C.11.2](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.11.2.html). Without a window, use each slice's non-padding 1st and 99th percentiles and fall back to extrema if equal. This fallback is a research convention. Invert MONOCHROME1, clamp to [0,1], round to the nearest 8-bit level and fill padding black.

Multiply rows and columns by their respective spacing divided by the larger spacing, round to integer dimensions and bilinearly shrink the finer axis. Reject unusable dimensions. Encode a fresh grayscale PNG without source tags. Inspection returns source and rendered dimensions, per-slice scaling method, offsets and model fitting records. No spatial registration, reorientation or 3D interpolation occurs.

## Analyze and explain

Resubmit the series and one-based ordinal. Repeat validation, conversion and eligibility checks. Feed just that PNG to [Service.analyze](../backend/service.py). The browser verifies ordinal, count and SHA-256 of the PNG against the selected preview. This checks conversion consistency, independent of diagnosis.

[Existing preprocessing](../ensemble/ensemble_inference.py) converts to RGB, bilinearly fits inside 224 × 224 and 600 × 600, centers with black padding and applies ImageNet normalization once. Inspection records the fitted width and height and left, top, right and bottom pad sizes. The synthetic 224 × 192 example fits 224 × 192 with 16 pixels above and below, and 600 × 514 with 43 above and below.

The unchanged ResNet-50 and EfficientNet-B7 each supply four probabilities in glioma, meningioma, no_tumor and pituitary order. The ensemble averages them equally. Both Grad-CAM maps target the ensemble argmax and align to the converted slice. The UI checks normalization, mapping, fusion, target and overlay dimensions. A partial result may omit maps. See [limitations](DICOM_LIMITATIONS.md).

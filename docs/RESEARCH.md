# Research record

Frozen Stage 9 image-level internal evaluation on Crystal Clean used 14,602 training images, 3,129 validation images and 3,941 test images. Both models used epoch 15. The ensemble was selected on validation and remained fixed.

| System | Internal test accuracy | Internal test macro-F1 |
|---|---:|---:|
| ResNet-50 | 94.98% |  |
| EfficientNet-B7 | 93.23% |  |
| Equal probability ensemble | 94.85% | 94.65% |

The ensemble got 3,738 of 3,941 correct. ResNet-50 made five fewer errors. Of 3,360 ensemble scores in the highest display band, 21 were wrong. Scores are uncalibrated. The dashboard retains the original aggregate validation metrics in frontend/src/metrics.json. The consumed test set must stay closed. These figures come from the existing Stage 9 report and were not regenerated during packaging.

The software operates on a single image. Patient independence, external generalization and clinical performance on hospital MRI have not been established. Grad-CAM is class influence visualization. It provides no validated tumor segmentation, size, volume or longitudinal tracking.


## Stage 11 segmentation

The separate [U-Net](STAGE11.md) was trained in the main research project on Jun Cheng's [brain tumor dataset v8](https://doi.org/10.6084/m9.figshare.1512427.v8), CC BY 4.0. The 233 supplied patient groups were split into 163 training, 35 validation and 35 test groups. The selected epoch was 24. The prior frozen [test summary](stage11/test.json) reports mean group Dice 0.7770, IoU 0.6545, precision 0.8168 and recall 0.7725 across 422 slices in 35 groups. Five positive slices had zero overlap with their annotations. The validation summary is retained locally. These results are internal research evidence. No external performance or reliability on healthy slices is established.

# Segmentation limits

**Academic research only.** The foreground is a model estimate. No result is a clinical diagnosis, validated treatment contour or evidence of tumor absence.

- The source consists of selected tumor-positive contrast-enhanced T1 brain slices containing meningioma, glioma or pituitary tumors. There is no validated healthy-slice rejection, whole-brain screening or separate subregion labeling. Generalization to other tumor types, T2, FLAIR, noncontrast T1, postoperative disease and other acquisition protocols is unknown.
- Patient groups follow supplied identifiers. No independent audit of identity, site balance or scanner differences was possible. Other public collections may share sources. Classification and segmentation evaluations are separate and cannot establish independence of the complete system.
- Slice plane varies in the training collection and a complete ordered study is unavailable. The DICOM inspector retains its existing standard axial restrictions. Contrast and sequence confirmation is supplied by the user. The software cannot authenticate anatomy, acquisition or consent.
- Min–max scaling, DICOM windowing and a 160-pixel decision grid can erase small lesions or blur edges. Nearest-neighbor enlargement does not restore lost detail. The physical area is conditional on valid DICOM spacing and the predicted contour. It is not a measured ground truth. JPEG and PNG provide pixel counts only.
- Grad-CAM expresses classifier influence. U-Net predicts a separate binary mask. They can disagree with each other and the class score. No inference of volume from a slice, tumor growth, prognosis or temporal change is supported.
- Keep data and generated images local. Do not upload identifiable files or images containing embedded identifiers. A PDF may contain recognizable pixels. No automated anonymization or public deployment was implemented.
- Before other use, independently verify annotations, external patient and site performance, lesion-free false positives, small-lesion errors, scanner sensitivity, calibration of physical geometry and any proposed 3D pipeline.


# Artificial demonstration inputs

From the package root after setup, run the following in PowerShell.

```powershell
.\.venv\Scripts\python.exe -m backend.tests.test_dicom
```

Select all three files in results/synthetic in the DICOM inspector. They are generated from geometric patterns by backend/tests/test_dicom.py. The intentionally fictional metadata exercises filtering. No patient or external image is used. These inputs are for local software testing only and have no diagnostic ground truth. Distribution of the fixture code follows the project owner's eventual license decision.


## Local Stage 11 example

The optional t1ce-validation.png is one 512 × 512 grayscale validation slice from Jun Cheng, [brain tumor dataset v8](https://doi.org/10.6084/m9.figshare.1512427.v8), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Derived by restoring MATLAB axes, scaling intensities and exporting an 8-bit PNG without metadata. It was selected by median validation Dice rank in the main study. It is excluded from Git and unnecessary for normal operation. Keep this example and any exports local. No diagnosis can be inferred from this demonstration.

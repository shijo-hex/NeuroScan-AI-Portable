import os
from dataclasses import dataclass

VERSION = "1.0.0"
TITLE = "Brain Tumor MRI Classification"
DISCLAIMER = "Academic research prototype. Not for clinical diagnosis."
WARNING = ("Only submit brain MRI images. This classifier cannot verify MRI content. "
           "Confidence is the largest class probability, not calibrated clinical certainty.")
LIMIT = "Class-logit evidence only. Grad-CAM cannot establish tumor boundaries, size or growth."


@dataclass(frozen=True)
class Settings:
    device: str = os.getenv("MRI_DEVICE", "auto")
    max_bytes: int = int(os.getenv("MRI_MAX_BYTES", 10*1024**2))
    max_side: int = int(os.getenv("MRI_MAX_SIDE", 4096))
    max_pixels: int = int(os.getenv("MRI_MAX_PIXELS", 4194304))
    origins: tuple = tuple(x.strip() for x in os.getenv(
        "MRI_ORIGINS","http://localhost:5173,http://127.0.0.1:5173").split(",") if x.strip())

    def __post_init__(self):
        if self.device not in ("auto","cuda","cpu") or min(self.max_bytes,self.max_side,self.max_pixels)<1:
            raise ValueError("Invalid MRI settings")
        if any("*" in origin for origin in self.origins):
            raise ValueError("Use explicit origins")


class Problem(Exception):
    def __init__(self, status, code, message):
        self.status, self.code, self.message = status, code, message
        super().__init__(message)

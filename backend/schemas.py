from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, model_validator
from ensemble.weighted_ensemble import CLASSES, validate_probabilities
from .config import DISCLAIMER, WARNING, LIMIT


class Error(BaseModel):
    request_id: UUID
    code: str
    message: str


class Prediction(BaseModel):
    class_id: int = Field(ge=0,le=3)
    class_name: Literal["glioma","meningioma","no_tumor","pituitary"]
    confidence: float = Field(ge=0,le=1)
    probabilities: dict[str,float]

    @model_validator(mode="after")
    def valid(self):
        p = self.probabilities
        if set(p)!=set(CLASSES):
            raise ValueError("Invalid classes")
        values = validate_probabilities([p[c] for c in CLASSES])
        if (self.class_id!=values.argmax() or self.class_name!=CLASSES[self.class_id]
                or self.confidence!=max(p.values())):
            raise ValueError("Invalid prediction")
        return self


class Individuals(BaseModel):
    resnet50: Prediction
    efficientnet_b7: Prediction


class Fusion(BaseModel):
    resnet50_weight: Literal[0.5] = 0.5
    efficientnet_b7_weight: Literal[0.5] = 0.5
    models_agree: bool


class Explanation(BaseModel):
    available: bool
    target_class: str
    status: Literal["valid","not_requested","invalid_map","capacity","failed"]
    resnet50_overlay: str | None = None
    efficientnet_b7_overlay: str | None = None
    metadata: dict = Field(default_factory=dict)
    limitations: str = LIMIT


class Analysis(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    request_id: UUID
    status: Literal["success","partial"]
    prediction: Prediction
    individual_models: Individuals
    ensemble: Fusion
    explanations: Explanation
    processing_time_ms: float
    prediction_ms: float
    gradcam_ms: float
    disclaimer: str = DISCLAIMER
    input_warning: str = WARNING

"""ResNet-50 classifier for the four frozen brain MRI classes."""
from __future__ import annotations

from typing import Any

import torch
from torch import nn
from torchvision.models import ResNet50_Weights, resnet50


CLASS_TO_INDEX = {
    "glioma": 0,
    "meningioma": 1,
    "no_tumor": 2,
    "pituitary": 3,
}


class ResNet50Classifier(nn.Module):
    """ImageNet-initialized ResNet-50 with a four-logit classification head.

    The torchvision backbone remains available as ``backbone``. In particular,
    ``backbone.layer4[-1]`` is the final convolutional block for future Grad-CAM.
    Pretrained-weight download or loading errors intentionally propagate; there
    is no silent random-weight fallback.
    """

    def __init__(
        self,
        num_classes: int = 4,
        pretrained: bool = True,
        freeze_backbone: bool = False,
        weights: ResNet50_Weights = ResNet50_Weights.IMAGENET1K_V2,
    ) -> None:
        super().__init__()
        if num_classes != len(CLASS_TO_INDEX):
            raise ValueError(f"expected exactly 4 classes, got {num_classes}")
        self.pretrained = bool(pretrained)
        self.weight_enum = weights if pretrained else None
        self.backbone = resnet50(weights=weights if pretrained else None)
        in_features = self.backbone.fc.in_features
        self.backbone.fc = nn.Linear(in_features, num_classes)
        self.freeze_backbone = bool(freeze_backbone)
        if freeze_backbone:
            for name, parameter in self.backbone.named_parameters():
                parameter.requires_grad = name.startswith("fc.")

    @property
    def target_layer(self) -> nn.Module:
        """Final ResNet convolutional block, suitable for Grad-CAM hooks."""
        return self.backbone.layer4[-1]

    @property
    def weight_metadata(self) -> dict[str, Any]:
        if self.weight_enum is None:
            return {"pretrained": False, "source": None}
        return {
            "pretrained": True,
            "enum": str(self.weight_enum),
            "url": self.weight_enum.url,
            "category_count": len(self.weight_enum.meta.get("categories", [])),
        }

    def forward(self, images: torch.Tensor) -> torch.Tensor:
        return self.backbone(images)


def build_resnet50(
    pretrained: bool = True,
    num_classes: int = 4,
    freeze_backbone: bool = False,
) -> ResNet50Classifier:
    """Factory used by training, evaluation, and smoke tests."""
    return ResNet50Classifier(
        num_classes=num_classes,
        pretrained=pretrained,
        freeze_backbone=freeze_backbone,
    )

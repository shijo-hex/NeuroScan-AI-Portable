"""TorchVision EfficientNet-B7 with a four-class MRI head."""
from __future__ import annotations

from typing import Any

import torch
from torch import nn
from torchvision.models import EfficientNet_B7_Weights, efficientnet_b7

from models.resnet50 import CLASS_TO_INDEX


class EfficientNetB7Classifier(nn.Module):
    """EfficientNet-B7 with staged feature unfreezing and stable BN statistics.

    ``backbone.features[-1]`` is exposed as the final convolutional feature
    target for future Grad-CAM. BatchNorm running statistics are kept in eval
    mode because physical batches are very small; affine parameters in
    unfrozen blocks remain trainable.
    """

    def __init__(
        self,
        num_classes: int = 4,
        pretrained: bool = True,
        freeze_backbone: bool = True,
        weights: EfficientNet_B7_Weights = EfficientNet_B7_Weights.IMAGENET1K_V1,
    ) -> None:
        super().__init__()
        if num_classes != len(CLASS_TO_INDEX):
            raise ValueError(f"expected exactly 4 classes, got {num_classes}")
        self.pretrained = bool(pretrained)
        self.weight_enum = weights if pretrained else None
        self.backbone = efficientnet_b7(weights=weights if pretrained else None)
        in_features = self.backbone.classifier[1].in_features
        self.backbone.classifier[1] = nn.Linear(in_features, num_classes)
        self.num_unfrozen_blocks = 0
        self.set_trainable_last_blocks(0 if freeze_backbone else len(self.backbone.features))

    @property
    def target_layer(self) -> nn.Module:
        """Final feature module; expose its shape with a forward hook."""
        return self.backbone.features[-1]

    @property
    def weight_metadata(self) -> dict[str, Any]:
        if self.weight_enum is None:
            return {"pretrained": False, "source": None}
        return {
            "pretrained": True,
            "enum": str(self.weight_enum),
            "url": self.weight_enum.url,
            "category_count": len(self.weight_enum.meta.get("categories", [])),
            "input_crop_size": self.weight_enum.transforms().crop_size,
            "mean": list(self.weight_enum.transforms().mean),
            "std": list(self.weight_enum.transforms().std),
        }

    @property
    def unfrozen_layer_names(self) -> list[str]:
        if self.num_unfrozen_blocks == len(self.backbone.features):
            feature_names = [f"backbone.features.{i}" for i in range(len(self.backbone.features))]
        elif self.num_unfrozen_blocks > 0:
            start = len(self.backbone.features) - self.num_unfrozen_blocks
            feature_names = [f"backbone.features.{i}" for i in range(start, len(self.backbone.features))]
        else:
            feature_names = []
        return feature_names + ["backbone.classifier"]

    def set_trainable_last_blocks(self, num_blocks: int) -> list[str]:
        if not 0 <= num_blocks <= len(self.backbone.features):
            raise ValueError(f"num_blocks must be 0..{len(self.backbone.features)}")
        for parameter in self.backbone.features.parameters():
            parameter.requires_grad_(False)
        start = len(self.backbone.features) - num_blocks
        if num_blocks:
            for module in list(self.backbone.features.children())[start:]:
                for parameter in module.parameters():
                    parameter.requires_grad_(True)
        for parameter in self.backbone.classifier.parameters():
            parameter.requires_grad_(True)
        self.num_unfrozen_blocks = num_blocks
        if self.training:
            self._freeze_batch_norm_statistics()
        return self.unfrozen_layer_names

    def _freeze_batch_norm_statistics(self) -> None:
        for module in self.backbone.modules():
            if isinstance(module, nn.modules.batchnorm._BatchNorm):
                module.eval()

    def train(self, mode: bool = True) -> "EfficientNetB7Classifier":
        super().train(mode)
        if mode:
            self._freeze_batch_norm_statistics()
        return self

    def forward(self, images: torch.Tensor) -> torch.Tensor:
        return self.backbone(images)


def build_efficientnet_b7(
    pretrained: bool = True,
    num_classes: int = 4,
    freeze_backbone: bool = True,
) -> EfficientNetB7Classifier:
    return EfficientNetB7Classifier(
        num_classes=num_classes,
        pretrained=pretrained,
        freeze_backbone=freeze_backbone,
    )

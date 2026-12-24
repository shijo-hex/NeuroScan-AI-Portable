from torchvision import transforms
from torchvision.transforms import InterpolationMode

IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)
REQUIRED_COLUMNS = {"image_path", "dataset_name", "canonical_class", "split"}


def make_transform(training: bool, input_size: int = 224) -> transforms.Compose:
    """One tensor conversion and one ImageNet normalization per image."""
    ops: list[object] = []
    if training:
        ops.append(
            transforms.RandomAffine(
                degrees=7,
                translate=(0.03, 0.03),
                scale=(0.95, 1.05),
                interpolation=InterpolationMode.BILINEAR,
                fill=0,
            )
        )
    ops.extend(
        [
            transforms.Resize((input_size, input_size), interpolation=InterpolationMode.BILINEAR),
            transforms.ToTensor(),
            transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
        ]
    )
    return transforms.Compose(ops)

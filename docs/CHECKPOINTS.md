# Model files and offline verification

The local package includes two epoch 15 classifiers and an epoch 24 U-Net. The classifier files exceed ordinary GitHub file limits. Keep all three outside Git. There is no authorized public download link or automatic weight downloader.

| Path relative to MRI_CHECKPOINT_DIR | Bytes | SHA-256 |
|---|---:|---|
| resnet50/resnet50_best.pt | 282690739 | b12c58c20db9fe57bfbbd3a2e749d80d9c8530022bd29f45fc194eb7eb4378b2 |
| efficientnet_b7/efficientnet_b7_best.pt | 668972999 | 3d1ae3c47bc1d9a2ba951ed2b8c1c5ae93adc1ff458fa5b58f1371ff2ab36156 |
| segmentation/best.pt | 6352799 | a2753cfcd0a87aa03be47c60ece40c42740919c6d3eaa842b0f0cdf73f21fe05 |

For a source-only checkout, obtain all three unchanged files from the project owner via an approved private channel. Recreate the three subdirectories under checkpoints/ or point MRI_CHECKPOINT_DIR at their common parent. Verify with Get-FileHash -Algorithm SHA256 and compare against this table from a trusted copy. Then run setup.ps1 and verify.ps1. The application checks a pinned chain of metadata, configuration hashes, checkpoint digests, epoch, class order and strict model keys. Loading uses the original full-state PyTorch format. Never load a replacement from an untrusted source or change the hashes to bypass checks.

The frozen YAML and JSON retain historical artifact keys. The runtime maps the artifacts/checkpoints prefix to the configured checkpoint directory. Dataset paths in provenance records are informational. Keep these files byte-identical. The Git attributes disable newline conversion for them.


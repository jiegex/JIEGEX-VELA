#!/usr/bin/env python3
"""Extract the confirmed JIE + gold-smile artwork from the original JPG assets.

The source JPGs remain untouched. Exports include a clean original-colour RGBA
brand mark and a 75%-opacity frosted-white watermark for dark TV interfaces.
"""
from pathlib import Path
from PIL import Image, ImageFilter
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "brand"
OUT.mkdir(parents=True, exist_ok=True)
OPACITY = 0.75
WHITE_BACKGROUND_THRESHOLD = 242
EDGE_SOFTNESS = 18


def extract_artwork(source: Path) -> Image.Image:
    rgb = np.asarray(Image.open(source).convert("RGB"), dtype=np.float32)
    # The confirmed JGX/NJG originals use a near-white field. Derive alpha from
    # distance to white, retaining black lettering and the gold smile.
    distance = np.sqrt(np.square(255.0 - rgb).sum(axis=2))
    alpha = np.clip(distance / (EDGE_SOFTNESS * 1.732), 0.0, 1.0)
    near_white = np.all(rgb >= WHITE_BACKGROUND_THRESHOLD, axis=2)
    alpha[near_white] *= np.clip((255.0 - rgb[near_white].mean(axis=1)) / 13.0, 0.0, 1.0)
    alpha[alpha < 0.035] = 0.0

    # Remove the white matte from antialiased edge pixels (un-premultiply against
    # the known white background) to avoid a pale fringe on dark backgrounds.
    a = np.maximum(alpha[..., None], 1e-5)
    foreground = np.clip((rgb - 255.0 * (1.0 - a)) / a, 0, 255)
    rgba = np.dstack((foreground, alpha * 255)).round().astype(np.uint8)
    image = Image.fromarray(rgba, "RGBA")
    bbox = image.getchannel("A").getbbox()
    if not bbox:
        raise ValueError(f"No visible logo artwork found in {source}")
    image = image.crop(bbox)
    pad = max(8, round(max(image.size) * 0.025))
    canvas = Image.new("RGBA", (image.width + 2 * pad, image.height + 2 * pad), (0, 0, 0, 0))
    canvas.alpha_composite(image, (pad, pad))
    return canvas


def frosted_white_watermark(artwork: Image.Image) -> Image.Image:
    alpha = artwork.getchannel("A")
    # Soft, restrained halo gives the white mark a frosted-glass presence
    # without blurring its recognizable JIE lettering or smile silhouette.
    halo = alpha.filter(ImageFilter.GaussianBlur(radius=max(2, round(max(artwork.size) * 0.012))))
    halo = halo.point(lambda value: round(value * 0.12))
    canvas = Image.new("RGBA", artwork.size, (255, 255, 255, 0))
    canvas.putalpha(halo)
    white = Image.new("RGBA", artwork.size, (255, 255, 255, 0))
    white.putalpha(alpha.point(lambda value: round(value * OPACITY)))
    canvas.alpha_composite(white)
    return canvas


for name in ("JGX", "NJG"):
    source = ROOT / "pic" / f"{name}.jpg"
    if not source.is_file():
        raise SystemExit(f"Missing source asset: {source}")
    artwork = extract_artwork(source)
    artwork.save(OUT / f"{name}-transparent.png", optimize=True)
    watermark = frosted_white_watermark(artwork)
    watermark.save(OUT / f"{name}-home-watermark.png", optimize=True)
    print(f"{name}: transparent original-colour mark + 75% frosted-white watermark ({artwork.width}x{artwork.height})")

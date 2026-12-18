#!/usr/bin/env python3
"""Create transparent original-colour VELA logos and subtle home watermarks."""
# Reproducible output; source JPGs are never modified.
# Preview composition is a separate review-only export.
from pathlib import Path
from PIL import Image, ImageFilter
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "brand"
OUT.mkdir(parents=True, exist_ok=True)
WHITE_CUTOFF = 224
OPACITY = 0.78
SHADOW_OPACITY = 0.16

def remove_white(src):
    rgb = np.asarray(Image.open(src).convert("RGB"), dtype=np.float32)
    distance = np.sqrt(np.square(255.0 - rgb).sum(axis=2))
    red, green, blue = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    is_gold = (red > green * 1.12) & (green > blue * 1.35) & ((red - green) > 20)
    gold_alpha = np.clip(distance / 220.0, 0.0, 1.0)
    dark_alpha = np.clip((255.0 - rgb.min(axis=2)) / 255.0, 0.0, 1.0)
    alpha = np.where(is_gold, gold_alpha, dark_alpha)
    alpha[alpha < 0.06] = 0.0
    a = np.maximum(alpha[..., None], 1e-6)
    foreground = np.clip((rgb - 255.0 * (1.0 - a)) / a, 0, 255).astype(np.uint8)
    alpha_channel = Image.fromarray(np.round(alpha * 255).astype(np.uint8), "L")
    # Ignore JPEG background noise when finding the visible artwork bounds.
    alpha_channel = alpha_channel.point(lambda value: 0 if value < 18 else value)
    image = Image.fromarray(np.dstack((foreground, np.asarray(alpha_channel))), "RGBA")
    bbox = image.getchannel("A").getbbox()
    if bbox:
        image = image.crop(bbox)
        pad = max(8, round(max(image.size) * 0.025))
        canvas = Image.new("RGBA", (image.width + pad * 2, image.height + pad * 2), (0, 0, 0, 0))
        canvas.alpha_composite(image, (pad, pad))
        image = canvas
    return image

def watermark(image):
    shadow_alpha = image.getchannel("A").filter(ImageFilter.GaussianBlur(5))
    shadow_alpha = shadow_alpha.point(lambda v: round(v * SHADOW_OPACITY))
    shadow = Image.new("RGBA", image.size, (170, 190, 218, 0))
    shadow.putalpha(shadow_alpha)
    canvas = Image.new("RGBA", (image.width + 12, image.height + 12), (0, 0, 0, 0))
    canvas.alpha_composite(shadow, (6, 9))
    foreground = image.copy()
    foreground.putalpha(foreground.getchannel("A").point(lambda v: round(v * OPACITY)))
    canvas.alpha_composite(foreground, (6, 6))
    return canvas

for name in ("JGX", "NJG"):
    source = ROOT / "pic" / f"{name}.jpg"
    if not source.is_file():
        raise SystemExit(f"Missing source: {source}")
    clean = remove_white(source)
    clean.save(OUT / f"{name}-transparent.png", optimize=True)
    home = watermark(clean)
    home.save(OUT / f"{name}-home-watermark.png", optimize=True)
    preview_dir = OUT / "previews"
    preview_dir.mkdir(parents=True, exist_ok=True)
    preview = Image.new("RGBA", (1920, 1080), (7, 18, 39, 255))
    logo_preview = home.copy()
    logo_preview.thumbnail((260, 260), Image.Resampling.LANCZOS)
    preview.alpha_composite(logo_preview, (80, 70))
    preview.convert("RGB").save(preview_dir / f"{name}-home-preview-dark.jpg", quality=94, optimize=True)
    print(f"{name}: exported {clean.size} transparent PNG, 78% watermark and dark-background preview")

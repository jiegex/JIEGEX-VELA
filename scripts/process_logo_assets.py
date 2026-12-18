#!/usr/bin/env python3
"""Create transparent JIE + gold-smile assets from the two approved JPG masters.

The originals in pic/ are read-only. The extracted mark keeps its native aspect
ratio; consumers must render it with object-fit:contain / ImageView FIT_CENTER.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "pic"
OUTPUT_DIR = ROOT / "assets" / "brand"
PUBLIC_OUTPUT_DIR = ROOT / "public" / "brand"
ANDROID_OUTPUT_DIR = ROOT / "android" / "app" / "src" / "main" / "res" / "drawable-nodpi"
WATERMARK_ALPHA = 0.75
BACKGROUND = np.array([255.0, 255.0, 255.0], dtype=np.float32)
BACKGROUND_NOISE_CUTOFF = 0.025
GOLD_FALLBACK = np.array([226.0, 163.0, 38.0], dtype=np.float32)


def estimate_gold(rgb: np.ndarray) -> np.ndarray:
    """Estimate the original gold smile colour while ignoring white JPEG noise."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mask = (r > 120) & (g > 65) & (g < 215) & (b < 145) & (r > g + 18) & (g > b + 25)
    samples = rgb[mask]
    if samples.size == 0:
        return GOLD_FALLBACK
    return np.median(samples, axis=0).astype(np.float32)


def matte_alpha(rgb: np.ndarray, foreground: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Solve pixel coverage against a known white matte and a foreground colour."""
    direction = foreground - BACKGROUND
    denominator = float(np.dot(direction, direction))
    projection = np.sum((rgb - BACKGROUND) * direction, axis=2) / max(denominator, 1.0)
    alpha = np.clip(projection, 0.0, 1.0)
    reconstructed = BACKGROUND + alpha[..., None] * direction
    error = np.linalg.norm(rgb - reconstructed, axis=2)
    return alpha, error


def extract_logo(source: Path) -> Image.Image:
    rgb = np.asarray(Image.open(source).convert("RGB"), dtype=np.float32)
    gold = estimate_gold(rgb)
    black_alpha, black_error = matte_alpha(rgb, np.array([0.0, 0.0, 0.0], dtype=np.float32))
    gold_alpha, gold_error = matte_alpha(rgb, gold)

    # Each pixel belongs to the foreground colour model with the lower residual.
    use_gold = gold_error < black_error
    alpha = np.where(use_gold, gold_alpha, black_alpha)
    alpha[alpha < BACKGROUND_NOISE_CUTOFF] = 0.0

    # Unmatte antialiased edges so no white halo remains on dark backgrounds.
    safe_alpha = np.maximum(alpha[..., None], 1e-6)
    foreground = (rgb - BACKGROUND * (1.0 - safe_alpha)) / safe_alpha
    foreground = np.clip(foreground, 0.0, 255.0)
    rgba = np.dstack((foreground, alpha * 255.0)).round().astype(np.uint8)

    image = Image.fromarray(rgba, mode="RGBA")
    bbox = image.getchannel("A").getbbox()
    if bbox is None:
        raise ValueError(f"No JIE logo foreground detected in {source}")
    image = image.crop(bbox)

    # Add transparent breathing room without changing the logo's aspect ratio.
    pad_x = max(4, round(image.width * 0.025))
    pad_y = max(4, round(image.height * 0.025))
    canvas = Image.new("RGBA", (image.width + 2 * pad_x, image.height + 2 * pad_y), (0, 0, 0, 0))
    canvas.alpha_composite(image, (pad_x, pad_y))
    return canvas


def make_night_logo(logo: Image.Image) -> Image.Image:
    """Keep the champagne-gold smile and recolor only the JIE wordmark for dark UI."""
    rgba = np.asarray(logo.convert("RGBA"), dtype=np.uint8).copy()
    rgb = rgba[..., :3]
    alpha = rgba[..., 3]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    gold = (alpha > 0) & (r > 110) & (g > 55) & (r > g + 12) & (g > b + 15)
    silver = (alpha > 0) & ~gold
    rgb[silver] = np.array([248, 250, 252], dtype=np.uint8)
    alpha[silver] = np.round(alpha[silver].astype(np.float32) * 0.92).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def validate_night_asset(path: Path) -> None:
    with Image.open(path) as image:
        if image.mode != "RGBA":
            raise ValueError(f"{path} must use RGBA")
        rgba = np.asarray(image, dtype=np.uint8)
        alpha = rgba[..., 3]
        if not np.any(alpha == 0):
            raise ValueError(f"{path} has no fully transparent pixels")
        visible = rgba[..., :3][alpha > 160]
        silver = np.all(visible >= 240, axis=1)
        r, g, b = visible[:, 0], visible[:, 1], visible[:, 2]
        gold = (r > 110) & (g > 55) & (r > g + 12) & (g > b + 15)
        if int(silver.sum()) < 500:
            raise ValueError(f"{path} is missing the silver-white JIE wordmark")
        if int(gold.sum()) < 500:
            raise ValueError(f"{path} is missing the champagne-gold smile")


def make_watermark(logo: Image.Image) -> Image.Image:
    source_alpha = logo.getchannel("A")
    halo = source_alpha.filter(ImageFilter.GaussianBlur(radius=max(1, round(max(logo.size) * 0.006))))
    halo = halo.point(lambda value: round(value * 0.06))
    result = Image.new("RGBA", logo.size, (255, 255, 255, 0))
    result.putalpha(halo)
    mark = Image.new("RGBA", logo.size, (255, 255, 255, 0))
    mark.putalpha(source_alpha.point(lambda value: round(value * WATERMARK_ALPHA)))
    result.alpha_composite(mark)
    # The glow is additive only at the edge; cap the final visible alpha so
    # the brand mark never exceeds the specified 75% watermark opacity.
    final_alpha = result.getchannel("A").point(lambda value: min(value, round(255 * WATERMARK_ALPHA)))
    result.putalpha(final_alpha)
    return result


def validate_asset(path: Path, expected_size: tuple[int, int], watermark: bool = False) -> None:
    with Image.open(path) as image:
        if image.mode != "RGBA":
            raise ValueError(f"{path} must use RGBA, got {image.mode}")
        if image.size != expected_size:
            raise ValueError(f"{path} changed aspect canvas unexpectedly: {image.size}")
        rgba = np.asarray(image, dtype=np.uint8)
        alpha = rgba[..., 3]
        visible = rgba[..., :3][alpha > 160]
        if not np.any(alpha == 0):
            raise ValueError(f"{path} has no fully transparent background pixels")
        if visible.size == 0:
            raise ValueError(f"{path} contains no visible logo pixels")
        if watermark:
            white = np.all(visible >= 245, axis=1)
            if int(white.sum()) < 500:
                raise ValueError(f"{path} is not a white brand watermark")
            if int(alpha.max()) not in range(188, 193):
                raise ValueError(f"{path} watermark alpha is not approximately 75%")
        else:
            black = np.all(visible <= 55, axis=1)
            r, g, b = visible[:, 0], visible[:, 1], visible[:, 2]
            gold = (r > 120) & (g > 65) & (g < 220) & (b < 150) & (r > g + 18) & (g > b + 25)
            if int(black.sum()) < 500:
                raise ValueError(f"{path} is missing the original black JIE wordmark")
            if int(gold.sum()) < 500:
                raise ValueError(f"{path} is missing the original gold smile")


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    ANDROID_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for name in ("JGX", "NJG"):
        source = SOURCE_DIR / f"{name}.jpg"
        if not source.is_file():
            raise SystemExit(f"Missing approved source asset: {source}")
        logo = extract_logo(source)
        original_path = OUTPUT_DIR / f"{name}-transparent.png"
        night_path = OUTPUT_DIR / f"{name}-night.png"
        watermark_path = OUTPUT_DIR / f"{name}-home-watermark.png"
        logo.save(original_path, optimize=True)
        night = make_night_logo(logo)
        night.save(night_path, optimize=True)
        watermark = make_watermark(logo)
        watermark.save(watermark_path, optimize=True)
        public_original_path = PUBLIC_OUTPUT_DIR / original_path.name
        public_night_path = PUBLIC_OUTPUT_DIR / night_path.name
        public_watermark_path = PUBLIC_OUTPUT_DIR / watermark_path.name
        logo.save(public_original_path, optimize=True)
        night.save(public_night_path, optimize=True)
        watermark.save(public_watermark_path, optimize=True)
        validate_asset(original_path, logo.size)
        validate_night_asset(night_path)
        validate_asset(watermark_path, logo.size, watermark=True)
        validate_asset(public_original_path, logo.size)
        validate_night_asset(public_night_path)
        validate_asset(public_watermark_path, logo.size, watermark=True)
        if name == "JGX":
            android_logo_path = ANDROID_OUTPUT_DIR / "jiegex_logo.png"
            night.save(android_logo_path, optimize=True)
            validate_night_asset(android_logo_path)
        print(f"{name}: generated source and public RGBA assets; silver-white/gold night logo; fit=contain")


if __name__ == "__main__":
    main()

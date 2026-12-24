#!/usr/bin/env python3
"""Generate the Windows ICO from the canonical VELA SVG brand asset."""
from __future__ import annotations

import io
import struct
from pathlib import Path
import xml.etree.ElementTree as ET

import cairosvg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SVG_PATH = ROOT / "public" / "brand" / "vela-app-icon.svg"
ICO_PATH = ROOT / "build" / "icon.ico"
SIZES = (256, 128, 64, 48, 32, 16)
MIDNIGHT = "#0B192C"
CHAMPAGNE = "#E89B2D"


def main() -> None:
    if not SVG_PATH.is_file():
        raise SystemExit(f"Missing canonical brand SVG: {SVG_PATH}")

    svg_text = SVG_PATH.read_text(encoding="utf-8")
    root = ET.fromstring(svg_text)
    if root.tag.split("}")[-1] != "svg":
        raise SystemExit("Brand source is not an SVG document")
    if MIDNIGHT not in svg_text or CHAMPAGNE not in svg_text:
        raise SystemExit("Brand SVG must contain the midnight-blue background and champagne-gold mark")

    ICO_PATH.parent.mkdir(parents=True, exist_ok=True)
    images = []
    for size in SIZES:
        png = cairosvg.svg2png(
            bytestring=svg_text.encode("utf-8"),
            output_width=size,
            output_height=size,
        )
        image = Image.open(io.BytesIO(png)).convert("RGBA")
        if image.size != (size, size):
            raise SystemExit(f"Unexpected raster dimensions for {size}px: {image.size}")
        images.append(image)

    images[0].save(
        ICO_PATH,
        format="ICO",
        sizes=[(size, size) for size in SIZES],
        append_images=images[1:],
    )

    data = ICO_PATH.read_bytes()
    reserved, kind, count = struct.unpack_from("<HHH", data, 0)
    if (reserved, kind) != (0, 1) or count < len(SIZES):
        raise SystemExit("Generated file is not a multi-image Windows ICO")
    entries = [struct.unpack_from("<BBBBHHII", data, 6 + i * 16) for i in range(count)]
    dimensions = {
        (entry[0] or 256, entry[1] or 256)
        for entry in entries
    }
    if not set((size, size) for size in SIZES).issubset(dimensions):
        raise SystemExit(f"ICO is missing required image sizes: {sorted(dimensions)}")
    with Image.open(ICO_PATH) as ico:
        ico.load()
        if ico.size != (256, 256):
            raise SystemExit(f"ICO primary image is not 256x256: {ico.size}")

    print(f"Generated {ICO_PATH.relative_to(ROOT)} from {SVG_PATH.relative_to(ROOT)}")
    print("Verified ICO layers: " + ", ".join(f"{size}x{size}" for size in SIZES))
    print(f"Verified brand palette: midnight {MIDNIGHT}, champagne gold {CHAMPAGNE}")


if __name__ == "__main__":
    main()

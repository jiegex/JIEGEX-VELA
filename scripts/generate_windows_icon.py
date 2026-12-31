#!/usr/bin/env python3
"""Generate VELA's geometric sail PNG layers and a verified multi-size Windows ICO."""
from __future__ import annotations
import struct
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SVG_PATH = ROOT / "public" / "brand" / "vela-app-icon.svg"
ICO_PATH = ROOT / "build" / "icon.ico"
ICO_COPY_PATH = ROOT / "electron" / "assets" / "vela-sail.ico"
PNG_DIR = ROOT / "public" / "brand"
SIZES = (256, 128, 64, 48, 32, 16)
SUPERSAMPLE = 4
OBSIDIAN = (11, 14, 20)
WARM_WHITE = (234, 230, 223)
SILVER = (198, 201, 203)
AMBER = (232, 155, 45)
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
ICO_HEADER = struct.Struct("<HHH")
ICO_ENTRY = struct.Struct("<BBBBHHII")

def brand_image(size: int) -> Image.Image:
    scale = SUPERSAMPLE * size / 1000
    side = size * SUPERSAMPLE
    image = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((0, 0, side - 1, side - 1), radius=round(210 * scale), fill=OBSIDIAN + (255,))
    def pts(values):
        return [(round(x * scale), round(y * scale)) for x, y in values]
    draw.rounded_rectangle((488 * scale, 170 * scale, 512 * scale, 735 * scale),
                           radius=max(1, round(12 * scale)), fill=WARM_WHITE + (255,))
    draw.polygon(pts([(468, 210), (468, 650), (170, 650)]), fill=WARM_WHITE + (255,))
    draw.polygon(pts([(535, 300), (535, 650), (820, 650)]), fill=SILVER + (255,))
    draw.polygon(pts([(515, 160), (700, 205), (515, 248)]), fill=AMBER + (255,))
    draw.polygon(pts([(125, 700), (875, 700), (760, 805), (245, 805)]), fill=WARM_WHITE + (255,))
    # Keep the amber accent optically present even in the 16px and 48px layers.
    draw.rectangle((300 * scale, 840 * scale, 700 * scale, 940 * scale), fill=AMBER + (255,))
    return image.resize((size, size), Image.Resampling.LANCZOS)

def png_payload(size: int) -> bytes:
    output = BytesIO()
    brand_image(size).save(output, format="PNG", optimize=True)
    payload = output.getvalue()
    if not payload.startswith(PNG_SIGNATURE):
        raise ValueError(f"{size}x{size} payload is not PNG")
    return payload

def build_ico(payloads: dict[int, bytes]) -> bytes:
    if tuple(payloads.keys()) != SIZES:
        raise ValueError(f"ICO payload sizes must be exactly {SIZES} in canonical order")
    offset = ICO_HEADER.size + len(SIZES) * ICO_ENTRY.size
    directory, body = bytearray(), bytearray()
    for size in SIZES:
        payload = payloads[size]
        if not payload.startswith(PNG_SIGNATURE):
            raise ValueError(f"{size}x{size} payload has an invalid PNG signature")
        directory.extend(ICO_ENTRY.pack(0 if size == 256 else size, 0 if size == 256 else size,
                                        0, 0, 1, 32, len(payload), offset))
        body.extend(payload)
        offset += len(payload)
    return ICO_HEADER.pack(0, 1, len(SIZES)) + bytes(directory) + bytes(body)

def parse_ico(data: bytes) -> list[tuple[int, bytes]]:
    if len(data) < ICO_HEADER.size:
        raise ValueError("ICO header is truncated")
    reserved, image_type, count = ICO_HEADER.unpack_from(data)
    if reserved != 0 or image_type != 1:
        raise ValueError("Invalid ICO reserved/type header")
    if count != len(SIZES):
        raise ValueError(f"ICO must contain exactly six directory entries, got {count}")
    directory_end = ICO_HEADER.size + count * ICO_ENTRY.size
    if len(data) < directory_end:
        raise ValueError("ICO directory is truncated")
    parsed, seen, ranges = [], set(), []
    for index in range(count):
        width, height, colors, reserved, planes, bits, length, offset = ICO_ENTRY.unpack_from(
            data, ICO_HEADER.size + index * ICO_ENTRY.size)
        width, height = width or 256, height or 256
        if width != height or width not in SIZES:
            raise ValueError(f"Unexpected ICO layer dimensions: {width}x{height}")
        if width in seen:
            raise ValueError(f"Duplicate ICO layer: {width}x{height}")
        seen.add(width)
        if colors != 0 or reserved != 0 or planes != 1 or bits != 32:
            raise ValueError(f"Invalid directory metadata for {width}x{height}")
        end = offset + length
        if length <= len(PNG_SIGNATURE) or offset < directory_end or end > len(data):
            raise ValueError(f"Invalid payload bounds for {width}x{height}")
        if data[offset:offset + len(PNG_SIGNATURE)] != PNG_SIGNATURE:
            raise ValueError(f"{width}x{height} payload is not a PNG image")
        ranges.append((offset, end, width))
        parsed.append((width, data[offset:end]))
    if seen != set(SIZES):
        raise ValueError(f"ICO layer set mismatch: expected {SIZES}, got {sorted(seen, reverse=True)}")
    ordered = sorted(ranges)
    for previous, current in zip(ordered, ordered[1:]):
        if previous[1] > current[0]:
            raise ValueError(f"ICO payloads overlap: {previous[2]} and {current[2]}")
    if ordered and ordered[-1][1] != len(data):
        raise ValueError("ICO contains trailing or unreferenced bytes")
    return parsed

def verify_ico(data: bytes) -> None:
    for size, payload in parse_ico(data):
        with Image.open(BytesIO(payload)) as decoded:
            decoded.load()
            frame = decoded.convert("RGBA")
        if frame.size != (size, size):
            raise ValueError(f"ICO layer {size}x{size} decoded as {frame.size}")
        opaque = [pixel for pixel in frame.getdata() if pixel[3] >= 250]
        if not opaque:
            raise ValueError(f"ICO layer {size}x{size} has no opaque brand pixels")
        for color, label in ((OBSIDIAN, "obsidian field"), (WARM_WHITE, "warm-white sail"), (AMBER, "amber accent")):
            # Tiny PNG layers are resampled from transparent supersampled geometry;
            # accept a small antialiasing tolerance while requiring a visible opaque swatch.
            if not any(pixel[3] >= 220 and max(abs(pixel[channel] - color[channel]) for channel in range(3)) <= 18
                       for pixel in frame.getdata()):
                raise ValueError(f"ICO layer {size}x{size} is missing the {label}")

def verify_canonical_svg() -> None:
    if not SVG_PATH.is_file():
        raise SystemExit(f"Missing canonical VELA SVG: {SVG_PATH}")
    svg = SVG_PATH.read_text(encoding="utf-8")
    required = ('viewBox="0 0 1000 1000"', 'fill="#0B0E14"', 'stroke="#EAE6DF"',
                'fill="#E89B2D"', 'M500 170V735', 'M125 700H875')
    for token in required:
        if token not in svg:
            raise SystemExit(f"Canonical VELA SVG no longer matches expected geometry: {token}")

def main() -> None:
    verify_canonical_svg()
    payloads = {size: png_payload(size) for size in SIZES}
    data = build_ico(payloads)
    verify_ico(data)
    ICO_PATH.parent.mkdir(parents=True, exist_ok=True)
    ICO_PATH.write_bytes(data)
    ICO_COPY_PATH.parent.mkdir(parents=True, exist_ok=True)
    ICO_COPY_PATH.write_bytes(data)
    PNG_DIR.mkdir(parents=True, exist_ok=True)
    for size, payload in payloads.items():
        (PNG_DIR / f"vela-sail-{size}.png").write_bytes(payload)
    verify_ico(ICO_PATH.read_bytes())
    verify_ico(ICO_COPY_PATH.read_bytes())
    print(f"Generated {ICO_PATH.relative_to(ROOT)} and {ICO_COPY_PATH.relative_to(ROOT)}")
    print("Verified six ICO layers and PNG assets: " + ", ".join(f"{n}x{n}" for n in SIZES))
    print("Palette: #0B0E14 obsidian, #EAE6DF warm white, #E89B2D amber")

if __name__ == "__main__":
    main()

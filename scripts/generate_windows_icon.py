#!/usr/bin/env python3
"""Generate and structurally verify a six-image Windows ICO for VELA.

Pillow is used only to rasterize PNG payloads. The ICO directory and payload
offsets are assembled and validated here, independently of Pillow's ICO plugin.
"""
from __future__ import annotations

import struct
import sys
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SVG_PATH = ROOT / "public" / "brand" / "vela-app-icon.svg"
ICO_PATH = ROOT / "build" / "icon.ico"
ICO_COPY_PATH = ROOT / "electron" / "assets" / "vela-sail.ico"
SIZES = (256, 128, 64, 48, 32, 16)
SUPERSAMPLE = 4
SVG_SCALE = 0.9765625
MIDNIGHT = "#0B192C"
CHAMPAGNE = "#E89B2D"
MIDNIGHT_RGB = (11, 25, 44)
CHAMPAGNE_RGB = (232, 155, 45)
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
ICO_HEADER = struct.Struct("<HHH")
ICO_ENTRY = struct.Struct("<BBBBHHII")


def cubic(p0, p1, p2, p3, steps=24):
    points = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u**3 * p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0]
        y = u**3 * p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1]
        points.append((x, y))
    return points


def scaled(points, factor):
    return [(round(x * SVG_SCALE * factor), round(y * SVG_SCALE * factor)) for x, y in points]


def brand_image(size: int) -> Image.Image:
    factor = SUPERSAMPLE * size / 1000
    canvas_size = size * SUPERSAMPLE
    image = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    rect = [0, 0, round(1024 * SVG_SCALE * factor), round(1024 * SVG_SCALE * factor)]
    draw.rounded_rectangle(rect, radius=round(230 * SVG_SCALE * factor), fill=MIDNIGHT)

    outline = [(512, 184)]
    outline += cubic((512, 184), (536, 184), (555, 199), (567, 225))
    outline += [(808, 758)]
    outline += cubic((808, 758), (820, 785), (801, 812), (771, 812))[1:]
    outline += [(688, 812)]
    outline += cubic((688, 812), (669, 812), (653, 801), (645, 784))[1:]
    outline += [(512, 489), (379, 784)]
    outline += cubic((379, 784), (371, 801), (355, 812), (336, 812))[1:]
    outline += [(253, 812)]
    outline += cubic((253, 812), (223, 812), (204, 785), (216, 758))[1:]
    outline += [(457, 225)]
    outline += cubic((457, 225), (469, 199), (488, 184), (512, 184))[1:]
    draw.polygon(scaled(outline, factor), fill=CHAMPAGNE)
    draw.polygon(scaled([(446, 548), (650, 662), (446, 776)], factor), fill=MIDNIGHT)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def png_payload(size: int) -> bytes:
    image = brand_image(size)
    from io import BytesIO
    output = BytesIO()
    image.save(output, format="PNG", optimize=True)
    payload = output.getvalue()
    if not payload.startswith(PNG_SIGNATURE):
        raise ValueError(f"{size}x{size} payload is not PNG")
    return payload


def build_ico(payloads: dict[int, bytes]) -> bytes:
    if tuple(payloads.keys()) != SIZES:
        raise ValueError(f"ICO payload sizes must be exactly {SIZES} in canonical order")
    count = len(SIZES)
    offset = ICO_HEADER.size + count * ICO_ENTRY.size
    directory = bytearray()
    body = bytearray()
    for size in SIZES:
        payload = payloads[size]
        if not payload.startswith(PNG_SIGNATURE):
            raise ValueError(f"{size}x{size} payload has an invalid PNG signature")
        directory.extend(ICO_ENTRY.pack(
            0 if size == 256 else size,
            0 if size == 256 else size,
            0, 0, 1, 32, len(payload), offset
        ))
        body.extend(payload)
        offset += len(payload)
    return ICO_HEADER.pack(0, 1, count) + bytes(directory) + bytes(body)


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

    parsed: list[tuple[int, bytes]] = []
    seen: set[int] = set()
    ranges: list[tuple[int, int, int]] = []
    for index in range(count):
        width, height, color_count, reserved, planes, bit_count, byte_count, offset = (
            ICO_ENTRY.unpack_from(data, ICO_HEADER.size + index * ICO_ENTRY.size)
        )
        width = width or 256
        height = height or 256
        if width != height or width not in SIZES:
            raise ValueError(f"Unexpected ICO layer dimensions: {width}x{height}")
        if width in seen:
            raise ValueError(f"Duplicate ICO layer: {width}x{height}")
        seen.add(width)
        if color_count != 0 or reserved != 0 or planes != 1 or bit_count != 32:
            raise ValueError(f"Invalid directory metadata for {width}x{height}")
        end = offset + byte_count
        if byte_count <= len(PNG_SIGNATURE) or offset < directory_end or end > len(data):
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
    layers = parse_ico(data)
    for size, payload in layers:
        from io import BytesIO
        try:
            with Image.open(BytesIO(payload)) as decoded:
                decoded.load()
                frame = decoded.convert("RGBA")
        except Exception as exc:
            raise ValueError(f"ICO layer {size}x{size} cannot be decoded: {exc}") from exc
        if frame.size != (size, size):
            raise ValueError(f"ICO layer {size}x{size} decoded as {frame.size}")
        pixels = list(frame.getdata())
        opaque = [pixel for pixel in pixels if pixel[3] >= 250]
        if not opaque:
            raise ValueError(f"ICO layer {size}x{size} has no opaque brand pixels")
        # Check exact interior brand colors rather than a fragile single edge pixel.
        if not any(pixel[:3] == MIDNIGHT_RGB for pixel in opaque):
            raise ValueError(f"ICO layer {size}x{size} is missing the midnight-blue field")
        if not any(pixel[:3] == CHAMPAGNE_RGB for pixel in opaque):
            raise ValueError(f"ICO layer {size}x{size} is missing the champagne-gold mark")


def verify_canonical_svg() -> None:
    if not SVG_PATH.is_file():
        raise SystemExit(f"Missing canonical brand SVG: {SVG_PATH}")
    svg = SVG_PATH.read_text(encoding="utf-8")
    required = (
        'viewBox="0 0 1000 1000"', 'scale(0.9765625)',
        'M512 184 C536 184 555 199 567 225',
        'M446 548 L650 662 L446 776 Z', MIDNIGHT, CHAMPAGNE,
    )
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

    # Re-open the bytes from disk: the verification covers the exact artifact written.
    verify_ico(ICO_PATH.read_bytes())
    print(f"Generated {ICO_PATH.relative_to(ROOT)} from canonical VELA brand geometry")
    print("Verified six real ICO directory layers: " + ", ".join(f"{n}x{n}" for n in SIZES))
    print(f"Verified palette: midnight {MIDNIGHT}, champagne gold {CHAMPAGNE}")
    print("ICO container: explicit directory, byte lengths and non-overlapping offsets")
    print("PNG payloads: independently decoded; Pillow is not used as an ICO container writer")
    print("Renderer: Pillow only; no Cairo, GTK, or external system graphics DLLs")


if __name__ == "__main__":
    main()

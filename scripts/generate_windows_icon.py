#!/usr/bin/env python3
"""Build the VELA Windows ICO with Pillow only (no Cairo or native DLLs).

The paths below are the canonical geometric paths from
public/brand/vela-app-icon.svg, including its 0.9765625 group transform.
"""
from __future__ import annotations

import struct
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SVG_PATH = ROOT / "public" / "brand" / "vela-app-icon.svg"
ICO_PATH = ROOT / "build" / "icon.ico"
SIZES = (256, 128, 64, 48, 32, 16)
SUPERSAMPLE = 4
SVG_SCALE = 0.9765625
MIDNIGHT = "#0B192C"
CHAMPAGNE = "#E89B2D"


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


def brand_image(size):
    factor = SUPERSAMPLE * size / 1000
    canvas_size = size * SUPERSAMPLE
    image = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # SVG: <rect width="1024" height="1024" rx="230" .../>
    rect = [0, 0, round(1024 * SVG_SCALE * factor), round(1024 * SVG_SCALE * factor)]
    draw.rounded_rectangle(rect, radius=round(230 * SVG_SCALE * factor), fill=MIDNIGHT)

    # Exact cubic control points from the canonical gold VELA A/play mark.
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

    # Midnight triangular play cut-out from the canonical SVG.
    triangle = scaled([(446, 548), (650, 662), (446, 776)], factor)
    draw.polygon(triangle, fill=MIDNIGHT)

    return image.resize((size, size), Image.Resampling.LANCZOS)


def main():
    if not SVG_PATH.is_file():
        raise SystemExit(f"Missing canonical brand SVG: {SVG_PATH}")

    # Guard against accidental drift between the geometric implementation and brand asset.
    svg = SVG_PATH.read_text(encoding="utf-8")
    for required in ('viewBox="0 0 1000 1000"', 'scale(0.9765625)',
                     'M512 184 C536 184 555 199 567 225',
                     'M446 548 L650 662 L446 776 Z', MIDNIGHT, CHAMPAGNE):
        if required not in svg:
            raise SystemExit(f"Canonical VELA SVG no longer matches expected geometry: {required}")

    ICO_PATH.parent.mkdir(parents=True, exist_ok=True)
    master = brand_image(256)
    master.save(ICO_PATH, format="ICO", sizes=[(n, n) for n in SIZES])

    data = ICO_PATH.read_bytes()
    if len(data) < 6:
        raise SystemExit("Generated ICO is truncated")
    reserved, kind, count = struct.unpack_from("<HHH", data, 0)
    if reserved != 0 or kind != 1 or count < len(SIZES):
        raise SystemExit("Generated file is not a multi-image Windows ICO")
    entries = [struct.unpack_from("<BBBBHHII", data, 6 + i * 16) for i in range(count)]
    dimensions = {(entry[0] or 256, entry[1] or 256) for entry in entries}
    expected = {(n, n) for n in SIZES}
    if not expected.issubset(dimensions):
        raise SystemExit(f"ICO is missing required image layers: {sorted(expected - dimensions)}")

    # Decode each ICO directory payload independently. Pillow's ICO plugin may
    # expose only a synthesized largest frame through seek(), so directory-entry
    # indices are not reliable frame indices across Pillow versions.
    for n in SIZES:
        entry = next((item for item in entries
                      if (item[0] or 256, item[1] or 256) == (n, n)), None)
        if entry is None:
            raise SystemExit(f"ICO is missing required image layer: {n}x{n}")
        _, _, _, _, _, _, byte_count, offset = entry
        payload = data[offset:offset + byte_count]
        if len(payload) != byte_count:
            raise SystemExit(f"ICO layer {n}x{n} payload is truncated")
        # Wrap the original directory payload as a one-entry ICO. This lets
        # Pillow decode both PNG-backed and classic DIB-backed ICO layers.
        single_entry = bytearray(data[6 + entries.index(entry) * 16:6 + (entries.index(entry) + 1) * 16])
        single_entry[12:16] = struct.pack("<I", 22)
        single_ico = struct.pack("<HHH", 0, 1, 1) + bytes(single_entry) + payload
        try:
            with Image.open(BytesIO(single_ico)) as decoded:
                decoded.load()
                frame = decoded.convert("RGBA")
        except Exception as exc:
            raise SystemExit(f"ICO layer {n}x{n} cannot be decoded: {exc}") from exc
        if frame.size != (n, n):
            raise SystemExit(f"ICO layer {n}x{n} decoded as {frame.size}")
        # Check the top-center background, not the center of the gold A mark.
        if frame.getpixel((n // 2, max(0, n // 16)))[:3] != (11, 25, 44):
            raise SystemExit(f"ICO layer {n}x{n} does not retain the midnight-blue background")

    print(f"Generated {ICO_PATH.relative_to(ROOT)} from canonical VELA brand geometry")
    print("Verified real ICO layers: " + ", ".join(f"{n}x{n}" for n in SIZES))
    print(f"Verified palette: midnight {MIDNIGHT}, champagne gold {CHAMPAGNE}")
    print("Renderer: Pillow only; no Cairo, GTK, or external system graphics DLLs")


if __name__ == "__main__":
    main()

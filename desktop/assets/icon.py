"""Build the desktop mark using the Blood scene renderer and its PNG writer."""
import argparse
import json
from math import cos, sin, tau
from pathlib import Path
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
TILES = (
    ([(1.5, 9.5), (14.8, 2), (14.8, 11.7), (10, 14.4)], "#ffdb95", "#ffae50"),
    ([(17.2, 2), (30.5, 9.5), (22, 14.4), (17.2, 11.7)], "#ffbd73", "#ff8732"),
    ([(1.5, 12.2), (10, 17), (10, 26.6), (1.5, 21.7)], "#ffad54", "#db5724"),
    ([(22, 17), (30.5, 12.2), (30.5, 21.7), (22, 26.6)], "#ff9e50", "#c64c26"),
    ([(12.4, 18.3), (16, 16.2), (19.6, 18.3), (19.6, 27.8), (16, 30), (12.4, 27.8)],
     "#ffe293", "#ff802d"),
)


def design(side, margin):
    layers = []

    def face(contour, name, color, **props):
        coords = [round(v, 7) for x, y in contour for v in (x, y, 0)]
        layers.append(dict(shape="solid", contours=[coords], name=name, color=color,
                           size=side, extrusion=.015, **props))

    def fade(mask, y0, y1, color, end):
        # A row of thin vertical lines turned by a quarter turn.
        y0, y1 = y0 * side / 2 - 1, y1 * side / 2 + 1
        radius = (y1-y0)/2
        n = max(10, int(radius * 1.5))
        layers.append(dict(name="Light", shape="rect", size=side, sx=2*radius/(side*(n-1))*1.14,
                           y=(y1+y0)/2, count=n, layout="line", radius=radius, rz=90,
                           color=color, end_color=end, matte=mask))

    def corner(x):
        return (1 if x >= 0 else -1) * abs(x)**.42

    rim = [(corner(cos(tau*i/128)), corner(sin(tau*i/128))) for i in range(128)]
    for radius, color, y in [(1, "#17161e", .006), (.997, "#53525c", -.006), (.984, "#181821", .002)]:
        points = [(x*radius*margin, (v*radius+y)*margin) for x, v in rim]
        face(points, "Body", color)
    face(points, "Ground", "#ffffff", id="body", enabled=False)
    fade("body", -margin, margin, "#393945", "#12131d")
    for idx, (tile, color, end) in enumerate(TILES):
        ink = [(margin*(x-16)/20.3, margin*(y-16)/20.3) for x, y in tile]
        key = f"face{idx}"
        face([(x, y+.038) for x, y in ink], "Shade", "#060916", opacity=.63)
        face([(x, y+.021) for x, y in ink], "Edge", "#a94722")
        face(ink, "Light mask", "#ffffff", id=key, enabled=False)
        fade(key, min(y for x, y in ink), max(y for x, y in ink), color, end)
    return dict(name="Tessera", height=side, width=side, projection="ortho",
                transparent=True, duration=1, layers=layers)


def images(exe, sizes, margin):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "mark.tessera"
        for size in sizes:
            path.write_text(json.dumps(design(size, margin)), encoding="utf-8")
            cmd = [exe, "frame", path, "-", "--samples", "4" if size <= 128 else "2"]
            yield size, subprocess.check_output(cmd)


def ico(frames):
    table = bytearray(struct.pack("<HHH", 0, 1, len(frames)))
    data = b""
    offset = 6 + 16 * len(frames)
    for size, png in frames.items():
        table.extend(struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset))
        data += png
        offset += len(png)
    return bytes(table) + data


def icns(frames):
    payload = b""
    for tag, size in (("icp4", 16), ("icp5", 32), ("ic11", 32), ("ic12", 64),
                      ("ic07", 128), ("ic08", 256), ("ic13", 256), ("ic09", 512),
                      ("ic14", 512), ("ic10", 1024)):
        png = frames[size]
        payload += struct.pack(">4sI", tag.encode(), 8 + len(png)) + png
    return struct.pack(">4sI", b"icns", 8+len(payload)) + payload


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, default=ROOT / "build/tessera")
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent)
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    windows = dict(images(args.cli, [16, 24, 32, 48, 64, 128, 256, 512], .962))
    (args.output / "Tessera.png").write_bytes(windows.pop(512))
    (args.output / "Tessera.ico").write_bytes(ico(windows))
    apple = dict(images(args.cli, [16, 32, 64, 128, 256, 512, 1024], .803))
    (args.output / "Tessera.icns").write_bytes(icns(apple))

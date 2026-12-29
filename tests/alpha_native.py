"""Verify straight RGBA PNGs and streams, supersampling, blending and mixed edits."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

from native import pixels, require


def scene(*layers, **props):
    return {"width": 40, "height": 32, "duration": 1, "fps": 6, "transparent": True,
            "background": "#ff00ff", "layers": list(layers), **props}


def paint(color, **props):
    return {"shape": "rect", "size": 80, "color": color, **props}


def pixel(frame, x=20, y=16):
    offset = 4*(y*40+x)
    return tuple(frame[offset:offset+4])


def over(rgb, opacity, matte):
    return tuple((v*opacity+matte*(255-opacity)+127)//255 for v in rgb)


def compare_backdrops(read, source):
    for samples in (1, 2, 4):
        opts = ("--samples", str(samples))
        rgba = read(source, *opts)
        require(pixel(rgba, 0, 0) == (0, 0, 0, 0), "uncleared transparent corner")
        require(any(0 < a < 255 for a in rgba[3::4]), "antialias coverage missing")
        for value in (0, 255):
            opaque = dict(source, transparent=False, background="#" + f"{value:02x}"*3)
            reference = read(opaque, *opts, channels=3)
            worst = 0
            for i, a in enumerate(rgba[3::4]):
                color = over(rgba[4*i:4*i+3], a, value)
                diff = max(abs(v-w) for v, w in zip(color, reference[3*i:3*i+3]))
                worst = max(worst, diff)
            require(worst <= 2, f"matte {value}, {samples} samples, worst RGB error {worst}")


def smoke(exe, folder):
    name = folder / "Прозрачный 🎞.tessera"

    def save(source):
        name.write_text(json.dumps(source, ensure_ascii=False), encoding="utf-8")

    def launch(*args, expected=0):
        proc = subprocess.run([exe, *args], cwd=folder, capture_output=True, timeout=90)
        require(proc.returncode == expected,
                f"tessera {args!r}: exit {proc.returncode}, expected {expected}\n{proc.stderr[:500]!r}")
        if expected and "-" in args:
            require(not proc.stdout, "partial stream from a rejected request")
        return proc

    def read(source, *opts, channels=4):
        save(source)
        width, height, data = pixels(launch("frame", name, "-", *opts).stdout, channels)
        require((width, height) == (source["width"], source["height"]), "wrong canvas")
        return data

    blank = scene()
    require(read(blank) == bytes(40*32*4), "hidden background RGB")
    require(b"RGBA8" in launch("validate", name).stdout, "missing alpha format")
    require(b"RGBA CRC32" in launch("bench", name, "--frames", "2").stdout, "checksum label")
    require(b"--rgba" in launch("help", "render").stdout, "missing --rgba help")
    error = launch("render", name, "-", expected=2)
    require(b"--rgba" in error.stderr, "no instruction for an RGBA stream")
    launch("render", name, "wrong", "--rgba", expected=2)
    require(not (folder / "wrong").exists(), "unexpected PNG directory")

    # A full-size white plate catches accidental use of the scene's
    # background color in place of coverage. Test RGB, alpha and inversion.
    for mode, value in (("alpha", 128), ("alphaInvert", 127), ("luma", 27), ("lumaInvert", 228)):
        mask = paint("#ff0000", enabled=False, id="mask", opacity=0.5)
        front = paint("#e9f1fb", count=4, end_color="#e9f1fb", matte="mask", mask_mode=mode)
        rgba = read(scene(mask, front), "--samples", "2")
        require(pixel(rgba) == (233, 241, 251, value), f"mask {mode} returned {pixel(rgba)}")

    for mode, expected in {
        "normal": (85, 0, 170, 192), "screen": (170, 0, 170, 192),
        "add": (170, 0, 170, 192), "multiply": (85, 0, 85, 192),
    }.items():
        stroke = paint("#0000ff", opacity=0.5, blend=mode)
        require(pixel(read(scene(stroke))) == (0, 0, 255, 128), f"clear backdrop {mode}")
        actual = pixel(read(scene(paint("#ff0000", opacity=0.5), stroke)))
        require(actual == expected, f"{mode}: {actual} != {expected}")

    moving = scene(
        paint("#2ebadc", size=16, opacity=.64, rz=28, x=-4),
        paint("#ee7525", shape="disc", size=20, opacity=.7, x=4,
              keys=[{"field": "y", "time": 0, "value": -2},
                    {"field": "y", "time": 1, "value": 4}]),
    )
    compare_backdrops(read, moving)
    compare_backdrops(read, scene(
        paint("#e9c154", shape="cube", size=13, ry=25, rx=8, material="satin", opacity=.63),
        paint("#ee6655", shape="ring", size=24, stroke=1.5, opacity=.6),
    ))

    save(moving)
    frame_size = 40*32*4
    raw = launch("render", name, "-", "--rgba", "--samples", "2").stdout
    require(len(raw) == frame_size*6 and raw[:frame_size] != raw[-frame_size:], "static RGBA stream")
    launch("render", name, "images", "--samples", "2")
    frames = sorted((folder / "images").glob("*.png"))
    require(len(frames) == 6, "PNG sequence count")
    for index, file in enumerate(frames):
        expected = raw[frame_size*index:frame_size*(index+1)]
        require(pixels(file.read_bytes(), 4) == (40, 32, expected), f"PNG {index}")
    launch("frame", name, "single.png", "--samples", "2")
    require((folder / "single.png").read_bytes() == frames[0].read_bytes(), "still PNG mismatch")

    # No invisible plate may suppress a same-colored highlight. Light must
    # extend the alpha of the halo without coloring fully hidden pixels.
    lamp = scene(paint("#ffffff", size=5), bloom=1.5, background="#ffffff")
    lit = read(lamp)
    require(lit == read(dict(lamp, background="#000000")), "background altered glow")
    require(any(pixel(lit, x, 16)[3] > 0 for x in range(0, 15)), "halo missing outside the lamp")
    for fx in (dict(grain=.8, vignette=.6), dict(mirror=5, fringe=3, grain=.5)):
        graded = read(scene(paint("#ff7333", size=6, opacity=.7), **fx))
        require(all(graded[i:i+3] == b"\0\0\0" for i in range(0, len(graded), 4) if not graded[i+3]),
                "hidden RGB after grading")

    # Explicit RGBA for an opaque document must preserve the RGB stream,
    # including a partial final write after a full conversion chunk.
    plate = scene(transparent=False, width=257, height=257, fps=1, background="#3689af")
    save(plate)
    require(launch("render", name, "-", "--rgba").stdout == bytes.fromhex("3689afff")*(257*257),
            "opaque RGBA conversion")
    require(launch("render", name, "-").stdout == bytes.fromhex("3689af")*(257*257), "RGB stream")

    clear = scene()
    red = scene(paint("#ff0000", opacity=0.5))
    blue = scene(transparent=False, width=16, height=32, background="#0054e9")
    sources = [{"id": key, "project": value} for key, value in (("red", red), ("clear", clear), ("blue", blue))]
    film = {"version": 2, "kind": "sequence", "width": 40, "height": 32, "fps": 6,
            "sources": sources, "clips": [{"id": "p", "source": "blue", "frames": 6}]}
    save(film)
    rgb = launch("render", name, "-").stdout
    require(len(rgb) == 40*32*3*6, "unused transparent source changed the output format")
    film["clips"] = [
        {"id": "a", "source": "red", "num": 0, "frames": 6},
        {"id": "b", "source": "clear", "num": 0, "frames": 6, "overlap": 3},
        {"id": "c", "source": "blue", "frames": 6, "overlap": 3},
    ]
    for mode in ("dissolve", "iris", "curtain", "push", "prism", "lattice"):
        for clip in film["clips"][1:]:
            clip["transition"] = mode
        save(film)
        launch("render", name, "-", expected=2)
        raw = launch("render", name, "-", "--rgba", "--samples", "2").stdout
        require(len(raw) == 12*frame_size, f"film length {mode}")
        mid = raw[4*frame_size:5*frame_size]
        if mode == "dissolve":
            require(pixel(mid) == (255, 0, 0, 64), f"premultiplied dissolve {pixel(mid)}")
        require(mid == read(film, "--samples", "2", "--time", str(4/6)), f"seek {mode}")
        require(raw[5*frame_size:6*frame_size] == bytes(frame_size), "alpha endpoint")
        end = raw[-frame_size:]
        require(pixel(end) == (0, 84, 233, 255) and pixel(end, 0, 0) == (0, 0, 0, 255), "film bars")
    print("PASS straight RGBA8 frames, PNG, streams, masks, blending, bloom, black/white mattes and six transitions")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="tessera-alpha-") as directory:
        smoke(args.executable.resolve(), Path(directory).resolve())

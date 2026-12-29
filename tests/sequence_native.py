"""Verify the native sequence renderer against scene renders and independently timed cuts."""

import argparse
import copy
from fractions import Fraction
import json
from pathlib import Path
import subprocess
import tempfile

from native import pixels, require


def store(path, source):
    path.write_text(json.dumps(source, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path


def scene(width, height, background, **data):
    return {"width": width, "height": height, "background": background, "layers": [], **data}


def doc(w, h, fps, sources, clips):
    return {
        "version": 2, "kind": "sequence", "width": w, "height": h, "fps": fps,
        "sources": [{"id": name, "project": source} for name, source in sources.items()],
        "clips": [{"id": str(i), **row} for i, row in enumerate(clips)],
    }


def clip(name, frames, **data):
    return {"source": name, "frames": frames, **data}


def smoke(exe, folder, long=False):
    def command(*args, expected=0):
        proc = subprocess.run([exe, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=90)
        require(proc.returncode == expected,
                f"tessera {args!r}: exit {proc.returncode}, expected {expected}\n"
                f"stdout {proc.stdout[:100]!r}\nstderr {proc.stderr[:500]!r}")
        if expected and "-" in args:
            require(not proc.stdout, "a rejected scene produced partial binary output")
        return proc

    def run(*args, expected=0):
        return command(*args, expected=expected).stdout

    path = folder / "монтаж с пробелами.tessera"
    path_a = folder / "a.tessera"
    w, h = 63, 42
    stride = 3*w*h
    base = scene(w, h, "#091219", fps=24, duration=4, projection="ortho",
                 bloom=.2, grain=.12, fringe=1.2,
                 performance=[.2, -.8, -.2, 1, .6, .3, -.75, 0, .8, .8, 1, 1],
                 layers=[
                     {"id": "m", "shape": "ring", "size": 37, "enabled": False},
                     {"id": "a", "shape": "disc", "size": 9, "count": 11,
                      "layout": "ring", "radius": 17, "turn": 36,
                      "echoes": 2, "matte": "m", "color": "#fd8657",
                      "bindings": [{"field": "x", "source": "pointerX", "amount": 11},
                                   {"field": "scale", "source": "press", "amount": .5}]},
                     {"shape": "rect", "size": 8, "color": "#74aabb",
                      "keys": [{"field": "x", "time": 0, "value": -12, "ease": "hold"},
                               {"field": "x", "time": .2, "value": 12, "ease": "linear"},
                               {"field": "x", "time": 2, "value": -19}]},
                 ])
    store(path_a, base)
    shots = [
        clip("clock", 14),
        clip("clock", 15, num=1, den=2, in_frame=5, phase=3),
        clip("clock", 12, num=2, reverse=True, in_frame=4),
        clip("clock", 7, num=0, in_frame=8),
    ]
    movie = doc(w, h, 30, {"clock": base}, shots)
    store(path, movie)
    summary = run("validate", path)
    require(b"Valid Tessera sequence" in summary and b"48 frames" in summary and b"4 clips" in summary,
            "wrong edit summary")
    require(b"RGB CRC32" in run("bench", path, "--frames", "5"), "missing benchmark")
    opts = ("--samples", "2")
    raw = run("render", path, "-", *opts)
    require(len(raw) == stride*48, "sequence length mismatch")
    offset = 0
    for shot in shots:
        points = {0, 1, shot["frames"]//2, shot["frames"]-1}
        if shot is shots[0]:
            points.update([5, 6, 7])
        for frame in sorted(points):
            local = shot["frames"]-1-frame if shot.get("reverse") else frame
            seconds = Fraction(shot.get("in_frame", 0), 24) + Fraction(
                shot.get("num", 1)*(local+shot.get("phase", 0)), 30*shot.get("den", 1))
            index = offset+frame
            src = pixels(run("frame", path_a, "-", "--time", str(float(seconds)), *opts))
            require(src == (w, h, raw[index*stride:(index+1)*stride]),
                    f"wrong source frame at {index}, expected t={seconds} s")
        offset += shot["frames"]
    for first, last in [(3, 5), (11, 34), (34, 48)]:
        part = run("render", path, "-", "--start", str(first/30), "--end", str(last/30), *opts)
        require(part == raw[first*stride:last*stride], "range differs from the original render")

    # A portrait and a landscape take turns on a square canvas. Half-pixel
    # widths round upward. The extra bar pixel lies on the right or bottom.
    colors = {"w": scene(60, 30, "#1391bc"), "h": scene(30, 60, "#ec905c")}
    ramps = ["dissolve", "iris", "curtain", "push", "prism", "lattice"]
    all_cuts = [clip("w", 16)] + [
        clip("h" if i % 2 == 0 else "w", 16, overlap=6, transition=effect, ease="linear")
        for i, effect in enumerate(ramps)
    ]
    cuts = doc(31, 31, 30, colors, all_cuts)
    store(path, cuts)
    size = 31*31*3
    stream = run("render", path, "-")
    require(len(stream) == size*76, "overlap not subtracted from duration")

    def get_frame(n):
        return stream[n*size:(n+1)*size]

    for index in [0, 15]:
        color = bytes.fromhex("1391bc" if index == 0 else "ec905c")
        for y in range(31):
            for x in range(31):
                start, coord = (y*31+x)*3, (y if index == 0 else x)
                expected = color if 7 <= coord < 23 else bytes(3)
                require(get_frame(index)[start:start+3] == expected, "letterbox placement")
    first = get_frame(0)
    second = get_frame(15)
    for i, name in enumerate(ramps):
        start = 10*(i+1)
        require(get_frame(start) == first and get_frame(start+5) == second, f"{name} endpoints")
        mid = get_frame(start+2)
        require(mid != first and mid != second, f"{name} did not animate")
        one = pixels(run("frame", path, "-", "--time", str((start+2)/30)))
        require(one == (31, 31, mid), f"{name} exact seek mismatch")
        first, second = second, first
    hi = run("render", path, "-", "--fps", "120")
    require(len(hi) == 4*len(stream), "alternate output rate")
    for frame in range(76):
        require(hi[4*frame*size:(4*frame+1)*size] == get_frame(frame),
                f"120 fps changed the 30 fps sample at {frame}")
    twice = run("render", path, "-", "--start", ".5", "--end", "1.25", "--fps", "120")
    require(twice == hi[60*size:150*size], "120 fps aligned export mismatch")
    frames = folder / "результат"
    run("render", path, frames, "--start", "0.3333333333333333", "--end", "0.5333333333333333")
    six = sorted(frames.glob("*.png"))
    require(len(six) == 6 and all(pixels(f.read_bytes())[2] == get_frame(i+10)
                                  for i, f in enumerate(six)), "PNG sequence differs from RGB")
    old = path.read_bytes()
    run("frame", path, path, "--time", "0.5", "--force", expected=2)
    require(path.read_bytes() == old, "overwrote the input movie")
    run("frame", path, "-", "--time", str(76/30), expected=2)

    # Freeze all source clocks while keeping every transition in motion.
    # These solid colors must reproduce the moving-clock render byte for
    # byte, including the bars, upsampling and out-of-order range starts.
    held = copy.deepcopy(cuts)
    for shot in held["clips"]:
        shot["num"] = 0
    store(path, held)
    require(run("render", path, "-", "--samples", "3") == stream, "frozen sources leaked a blend")
    require(run("render", path, "-", "--fps", "120") == hi, "held edit lost transition motion")
    part = run("render", path, "-", "--fps", "120", "--start", ".4", "--end", "1.25")
    require(part == hi[48*size:150*size], "held transition seek differs from linear playback")

    # All scene schemas are checked. Only referenced scenes need the native
    # drawing feature set. A late incompatible clip fails before any output.
    optional = scene(31, 31, "#ffffff", layers=[{"shape": "shader"}])
    cuts["sources"].append({"id": "custom", "project": optional})
    store(path, cuts)
    require(run("render", path, "-") == stream, "unused source changed output")
    cuts["clips"].append({"id": "late", "source": "custom", "frames": 2})
    store(path, cuts)
    report = command("validate", path).stderr
    require(b"sources[2]" in report and b"Studio" in report, "missing Studio warning")
    unsupported = command("render", path, "-", "--end", "0.1", expected=3)
    require(b"clips[7]" in unsupported.stderr and b"sources[2]" in unsupported.stderr,
            "missing incompatible source location")
    cuts["clips"].pop()
    optional["layers"][0].update(id="a", parent="a")
    store(path, cuts)
    run("validate", path, expected=2)
    run("render", path, "-", expected=2)

    invalid = []
    for key, val in [("source", "missing"), ("frames", 0), ("frames", 10000000), ("num", -1),
                     ("den", 0), ("phase", 864001), ("overlap", 3), ("transition", "missing")]:
        broken = copy.deepcopy(movie)
        broken["clips"][0][key] = val
        invalid.append(broken)
    for key, val in [("layers", []), ("kind", "other"), ("version", 1), ("fps", 241),
                     ("clips", []), ("sources", [])]:
        invalid.append({**movie, key: val})
    invalid.append({**movie, "sources": movie["sources"]*2})
    invalid.append({**movie, "clips": movie["clips"]*2})
    invalid.append({**movie, "sources": [{"id": "clock", "project": {}}]})
    for item in invalid:
        store(path, item)
        run("validate", path, expected=2)
    print(f"PASS native edit clocks, source seeks, {len(ramps)} transitions, crop, RGB24/PNG, "
          f"120 fps, Studio warnings and {len(invalid)} invalid edits", flush=True)

    if long:
        # Keep the film address space large while each individual frame
        # stays tiny. Every 1.5 s an exact press flips a marked tile.
        source = scene(16, 16, "#000000", fps=60, duration=2, layers=[{
            "shape": "rect", "color": "#ffffff", "size": 12, "opacity": 0,
            "bindings": [{"field": "opacity", "source": "press", "amount": 1}],
        }], performance=[.2, 0, 0, 1, .5, 0, 0, 0])
        film = doc(16, 16, 60, {"pulse": source}, [clip("pulse", 90) for _ in range(142)])
        store(path, film)
        raw = run("render", path, "-")
        stride = 16*16*3
        require(len(raw) == 12780*stride, "213-second export truncated")
        for n in range(12780):
            at = stride*n + (8*16+8)*3
            expected = 255 if 12 <= n % 90 < 30 else 0
            require(raw[at] == expected, f"misaligned event at {n}")
        final = run("render", path, "-", "--start", "212")
        require(final == raw[-60*stride:], "drift in final second")
        film["clips"] = [{"id": "freeze", "source": "pulse", "frames": 864000, "num": 0, "in_frame": 13}]
        film["fps"] = 240
        store(path, film)
        last = run("render", path, "-", "--start", str(863999/240))
        require(len(last) == stride and last[(8*16+8)*3] == 255, "last frame of a 1 hour freeze at 240 fps")
        print("PASS 12,780 timed RGB frames, exact final second and frame 863,999 of a one-hour freeze")

        # One output surface should serve the entire source library. A
        # renderer allocating one 720p surface per source would need more
        # than 3 GiB just for color and depth. Seek without writing the film.
        def swatch(i):
            return bytes((i % 256, i // 256, 255 - i % 256))

        sources = {f"s{i}": scene(1280, 720, "#" + swatch(i).hex()) for i in range(512)}
        edits = [clip(f"s{(i*103+47) % 512}", 1, num=0) for i in range(32768)]
        full = doc(1280, 720, 60, sources, edits)
        store(path, full)
        run("validate", path)
        last = run("render", path, "-", "--start", str(32767/60))
        expected = bytes.fromhex(sources[edits[-1]["source"]]["background"][1:])
        require(last == expected*(1280*720), "last frame at maximum capacity changed sources")
        full["sources"].append({"id": "extra", "project": scene(16, 16, "#000000")})
        store(path, full)
        run("validate", path, expected=2)
        full["sources"].pop()
        full["clips"].append({"id": "extra", "source": "s0", "frames": 1})
        store(path, full)
        run("render", path, "-", expected=2)
        print("PASS 512 sources, 32,768 clips, exact final 720p seek and limits")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("--long", action="store_true",
                        help="also test a 213 s render, a one-hour edit and maximum capacity")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="tessera-sequence-") as directory:
        smoke(args.executable.resolve(), Path(directory).resolve(), args.long)

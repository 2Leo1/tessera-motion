"""Exercise ordered native rendering with one and several frame workers."""

import argparse
import base64
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

from native import pixels, require
from sequence_native import clip, doc, scene, store


def command(exe, *args, expected=0, stdout=subprocess.PIPE):
    proc = subprocess.run([exe, *args], stdout=stdout, stderr=subprocess.PIPE, timeout=90)
    require(proc.returncode == expected,
            f"{args!r}: exit {proc.returncode}, expected {expected}\n{proc.stderr[-500:]!r}")
    if expected:
        require(not proc.stdout and proc.stderr, f"invalid error channels for {args!r}")
    return proc


def sprite():
    """A tiny RGBA PNG with transparent, partial and opaque texels."""
    def chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data))

    header = struct.pack("!IIBBBBB", 9, 7, 8, 6, 0, 0, 0)
    rows = bytearray()
    for y in range(7):
        rows.append(0)
        for x in range(9):
            rows.extend((31*x, 41*y, 255-23*x, min(255, 32*x)))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return {"id": "foil", "kind": "image", "data": "data:image/png;base64," + base64.b64encode(data).decode()}


def fixtures():
    moving = scene(160, 96, "#1a2954", fps=16, duration=4, grain=.12, bloom=.13, layers=[
        {"shape": "cube", "size": 20, "material": "satin", "color": "#fd8657",
         "rx": 13, "ry": 24, "keys": [{"field": "x", "time": 0, "value": -40},
                                       {"field": "x", "time": 2, "value": 40}]},
        {"shape": "disc", "size": 6, "color": "#aaccee", "layout": "ring",
         "count": 11, "radius": 31, "turn": 31, "echoes": 2, "links": "rays"},
    ])
    foil = scene(92, 132, "#753f90", fps=16, duration=4, transparent=True, assets=[sprite()], layers=[
        {"shape": "disc", "size": 85, "id": "cut", "enabled": False},
        {"shape": "image", "size": 72, "asset": "foil", "matte": "cut", "opacity": .87,
         "warp": [.5, .5, .125, -.0625, .6, 0, .25, .156, .81, -.126, .2, .3, .85, .02],
         "warp_rate": 1.4, "warp_phase": .06, "warp_free": True},
    ])
    edit = doc(112, 80, 16, {"a": moving, "b": foil}, [
        clip("a", 9, in_frame=2),
        clip("b", 9, reverse=True, overlap=3, transition="prism"),
        clip("a", 9, num=3, den=2, overlap=4, transition="push"),
        clip("b", 9, in_frame=5, overlap=2, transition="lattice"),
        clip("a", 9, in_frame=16, num=0, overlap=3, transition="iris"),
    ])
    return moving, foil, edit


def render(exe, path, dest, jobs, *args, **kwargs):
    parallel = () if jobs is None else ("-j" if jobs == 2 else "--jobs", str(jobs))
    return command(exe, "render", path, dest, *parallel, *args, **kwargs)


def compare(exe, folder, path, size, count, *, channels=3, start=0, fps=16, options=(),
            exact=None, png=True):
    w, h = size
    stride = w*h*channels
    timing = ("--fps", str(fps), "--start", str(start), "--end", str(start + count/fps))
    raw = ("--rgba",) if channels == 4 else ()
    reference = []
    for jobs in (1, 2, 4):
        stream = render(exe, path, "-", jobs, *timing, *options, *raw).stdout
        label = f"{path.name}, jobs={jobs}"
        require(len(stream) == count*stride, f"{label} corrupt stream length {len(stream)}")
        frames = [stream[p:p+stride] for p in range(0, len(stream), stride)]
        if jobs == 1:
            reference = frames
            require(len(set(frames)) >= min(count, 5), f"{label} static comparison fixture")
            if exact is not None:
                require(stream == exact, f"{label} incorrect absolute ordering or RGB values")
            for i in (0, count//2, count-1):
                standalone = command(exe, "frame", path, "-", "--time", str(start+i/fps), *options)
                require(pixels(standalone.stdout, channels) == (w, h, frames[i]),
                        f"{label} does not match independent frame {i}")
        for i, frame in enumerate(frames):
            require(frame == reference[i], f"{label} raw frame {i} out of order or changed")
        if not png:
            continue
        target = folder / f"{path.stem} кадры {jobs}"
        out = render(exe, path, target, jobs, *timing, *options)
        require(f"Saved {count} frames".encode() in out.stdout, f"{label} PNG report")
        names = [f"frame-{i:06d}.png" for i in range(count)]
        require(sorted(p.name for p in target.iterdir()) == names, f"{label} wrong PNG set")
        for i, name in enumerate(names):
            data = (target / name).read_bytes()
            require(pixels(data, channels) == (w, h, reference[i]), f"{label} PNG {i} differs")
            if jobs > 1:
                require(data == (folder / f"{path.stem} кадры 1" / name).read_bytes(),
                        f"{label} PNG encoding differs at frame {i}")
    return b"".join(reference)


def valid(exe, folder):
    moving, foil, edit = fixtures()
    rgb = store(folder / "motion.tessera", moving)
    rgba = store(folder / "фольга.tessera", foil)
    movie = store(folder / "splice.tessera", edit)
    compare(exe, folder, rgb, (80, 48), 19, start=.03125,
            options=("--samples", "2", "--scale", ".5", "--quality", "draft"))
    translucent = compare(exe, folder, rgba, (92, 132), 11, channels=4)
    require(any(0 < a < 255 for a in translucent[3::4]), "warped picture lost partial alpha")
    compare(exe, folder, movie, (112, 80), 33, channels=4)
    compare(exe, folder, movie, (56, 40), 15, channels=4, fps=30, start=.125,
            options=("--scale", ".5", "--samples", "2"), png=False)

    # Every shot carries its own frame number. This oracle also catches a
    # shared off-by-one error in the serial and parallel implementations.
    colors = [bytes((i, 255-i, i*13)) for i in range(17)]
    cards = {str(i): scene(35, 31, "#" + c.hex()) for i, c in enumerate(colors)}
    slate = store(folder / "cards.tessera", doc(35, 31, 16, cards, [clip(k, 1) for k in cards]))
    compare(exe, folder, slate, (35, 31), 15, start=.0625,
            exact=b"".join(c * (35*31) for c in colors[1:16]))
    frame = render(exe, slate, "-", 64, "--end", ".0625").stdout
    require(frame == colors[0] * (35*31), "single frame with excess workers")

    # The opaque-to-RGBA stream crosses the CLI's 256 KiB chunk boundary.
    large = {str(i): scene(380, 192, "#" + c.hex()) for i, c in enumerate(colors[:5])}
    big = store(folder / "packed.tessera", doc(380, 192, 8, large, [clip(k, 1) for k in large]))
    expected = b"".join((c+b"\xff") * (380*192) for c in colors[:5])
    for jobs in (None, 1, 2, 4):
        out = render(exe, big, "-", jobs, "--rgba")
        require(out.stdout == expected, f"RGB expansion or raw stdout corruption, jobs={jobs}")
    print("PASS ordered RGB24/RGBA8 and PNGs with 1, 2 and 4 workers, warp, edits, subframes and alpha packing")
    return rgb, rgba


def errors(exe, folder, rgb, rgba):
    gpu = store(folder / "gpu.tessera", {"layers": [{"shape": "shader"}]})
    for jobs in (1, 2, 4):
        render(exe, rgba, "-", jobs, expected=2)
        render(exe, rgba, folder / "invalid", jobs, "--rgba", expected=2)
        render(exe, rgb, "-", jobs, "--start", "1", "--end", ".5", expected=2)
        render(exe, gpu, "-", jobs, expected=3)

        # A protected file late in the range aborts before the first write.
        dest = folder / f"protected-{jobs}"
        dest.mkdir()
        protected = dest / "frame-000004.png"
        protected.write_bytes(b"keep")
        render(exe, rgb, dest, jobs, "--end", ".375", expected=1)
        require(list(dest.iterdir()) == [protected] and protected.read_bytes() == b"keep",
                f"jobs={jobs} incomplete preflight")
        render(exe, rgb, dest, jobs, "--end", ".375", "--force")
        require(len(list(dest.iterdir())) == 6 and pixels(protected.read_bytes())[:2] == (160, 96),
                f"jobs={jobs} force replacement failed")

        # Force must still protect the project when it aliases a later destination.
        dest = folder / f"alias-{jobs}"
        dest.mkdir()
        source = dest / "frame-000002.png"
        source.write_bytes(rgb.read_bytes())
        render(exe, source, dest, jobs, "--end", ".375", "--force", expected=2)
        require(list(dest.iterdir()) == [source] and source.read_bytes() == rgb.read_bytes(),
                f"jobs={jobs} clobbered its own input")

        # An output that passes preflight but cannot be opened must stop
        # emission immediately, even when later frames are already ready.
        dest = folder / f"blocked-{jobs}"
        dest.mkdir()
        blocked = dest / "frame-000002.png"
        blocked.mkdir()
        render(exe, rgb, dest, jobs, "--end", ".375", "--force", expected=1)
        names = [f"frame-{i:06d}.png" for i in range(3)]
        require(blocked.is_dir() and sorted(p.name for p in dest.iterdir()) == names,
                f"jobs={jobs} wrote past the first failed frame")
        for name in names[:2]:
            require(pixels((dest / name).read_bytes())[:2] == (160, 96), "truncated PNG prefix")

        # Close the reader before spawning the CLI. This avoids races with
        # the kernel pipe capacity and forces a write error on every OS.
        read_end, write_end = os.pipe()
        os.close(read_end)
        try:
            render(exe, rgb if jobs == 2 else rgba, "-", jobs, "--rgba", stdout=write_end, expected=1)
        finally:
            os.close(write_end)
    print("PASS input checks, preflight, replacement, late write failure and broken output pipes")


def limits(exe, folder, rgb):
    for value in ("0", "65", "-1", "1.5", "x", "4294967296"):
        bad = render(exe, rgb, "-", value, "--end", ".0625", expected=2)
        require(b"jobs" in bad.stderr.lower(), f"missing jobs diagnostic for {value}")
    dest = folder / "invalid-cap"
    render(exe, rgb, dest, 65, "--end", ".0625", expected=2)
    require(not dest.exists() or not list(dest.iterdir()), "invalid worker count created frames")
    command(exe, "frame", rgb, "-", "--jobs", "2", expected=2)
    print("PASS worker count validation")


def stress(exe, folder):
    small = scene(32, 18, "#315795", duration=9, fps=128, grain=.13, layers=[
        {"shape": "ring", "size": 6, "stroke": 1.5, "color": "#924ead",
         "bindings": [{"field": "x", "source": "sine", "amount": 12, "rate": 3}]},
    ])
    path = store(folder / "long.tessera", small)
    compare(exe, folder, path, (32, 18), 1025, fps=128, png=False)
    # Each RGB frame exceeds a single uncompressed PNG block.
    examples = Path(__file__).resolve().parents[1] / "examples"
    for name in ("13-golden-current.tessera", "14-kingfisher.tessera"):
        compare(exe, folder, examples / name, (240, 135), 17, options=("--scale", ".125"))
    print("PASS 1025-frame stream and two gallery projects")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("--long", action="store_true", help="Check longer streams and gallery projects")
    args = parser.parse_args()
    binary = args.executable.resolve()
    with tempfile.TemporaryDirectory(prefix="tessera-workers-") as directory:
        root = Path(directory).resolve()
        source, alpha = valid(binary, root)
        errors(binary, root, source, alpha)
        limits(binary, root, source)
        if args.long:
            stress(binary, root)

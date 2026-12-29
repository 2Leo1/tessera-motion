"""Compare two native Tessera builds, including all bytes of sampled RGB(A) frames.

Run python3 tests/raster_speed.py /path/to/before /path/to/after --pairs 25
from the repository root. Pass --pairs 0 for byte comparisons alone. For release
comparisons use the same compiler, build flags, machine and scene files.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import platform
import re
from statistics import median
import subprocess
import sys
import tempfile


EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
BENCH = re.compile(rb"CPU\s+(\d+) x (\d+)\s+(\d+) frames\s+([\d.]+) ms/frame.*(RGBA?) CRC32 (\d+)")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def invoke(args, out=subprocess.PIPE):
    result = subprocess.run(args, stdout=out, stderr=subprocess.PIPE)
    if result.returncode:
        raise SystemExit(f"{args[0]} {args[1]} {args[2]} failed\n{result.stderr.decode(errors='replace')}")
    return result


def compare(before, after, scene, options, fps, alpha):
    args = ["render", scene, "-", "--fps", str(fps), *options]
    if alpha:
        args.append("--rgba")
    size = 0
    # Keep memory use bounded even when comparing full-resolution scenes.
    with tempfile.TemporaryFile() as a, tempfile.TemporaryFile() as b:
        warnings = set()
        for binary, out in ((before, a), (after, b)):
            result = invoke([binary, *args], out)
            warnings.update(result.stderr.decode(errors='replace').splitlines())
            out.seek(0)
        for warning in sorted(warnings):
            print(f"{scene.name}  {warning}", file=sys.stderr)
        while True:
            left, right = a.read(1 << 20), b.read(1 << 20)
            if left != right:
                index = next((i for i, (x, y) in enumerate(zip(left, right)) if x != y),
                             min(len(left), len(right)))
                raise AssertionError(f"{scene.name} differs at stream byte {size + index}")
            if not left:
                break
            size += len(left)
    if not size:
        raise AssertionError(f"{scene.name} produced no frames")
    return size


def bench(binary, scene, options, frames):
    args = [binary, "bench", scene, "--frames", str(frames), *options]
    result = invoke(args).stdout
    match = BENCH.search(result)
    if not match or int(match[3]) != frames:
        raise AssertionError(f"unexpected benchmark result {result!r}")
    key = (int(match[1]), int(match[2]), match[5].decode(), int(match[6]))
    return key, float(match[4])


def run(args, scene, index):
    binaries = args.before, args.after
    options = ["--scale", str(args.scale), "--samples", str(args.samples)]
    alpha = json.loads(scene.read_text(encoding="utf-8")).get("transparent", False)
    size = compare(*binaries, scene, options, args.fps, alpha)
    row = dict(name=scene.name, sha256=digest(scene), checked_bytes=size, ms_per_frame=[])
    if not args.pairs:
        print(f"{scene.name}  identical {size:,} bytes", flush=True)
        return row

    expected = None
    for pair in range(args.pairs):
        observations = [None, None]
        for side in ((0, 1) if (index + pair) % 2 == 0 else (1, 0)):
            key, observations[side] = bench(binaries[side], scene, options, args.frames)
            if expected is not None and key != expected:
                raise AssertionError(f"{scene.name} inconsistent dimensions, format or CRC {key} vs {expected}")
            expected = key
        row["ms_per_frame"].append(observations)
    width, height, fmt, crc = expected
    count, remainder = divmod(size, width * height * len(fmt))
    if remainder or not count:
        raise AssertionError(f"{scene.name} incomplete stream")
    before, after = zip(*row["ms_per_frame"])
    p95 = math.ceil(args.pairs * .95) - 1
    row.update(width=width, height=height, format=fmt, crc32=crc, checked_frames=count,
               median=[median(before), median(after)], p95=[sorted(before)[p95], sorted(after)[p95]])
    print(f"{scene.name}  {count} identical {width}x{height} {fmt} frames  "
          f"median {median(before):.3f} -> {median(after):.3f} ms  "
          f"p95 {sorted(before)[p95]:.3f} -> {sorted(after)[p95]:.3f} ms", flush=True)
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("scenes", nargs="*", type=Path, help="v1 scenes, default gallery 01, 07, 09, 11, 12, 13")
    parser.add_argument("--scale", type=float, default=1/3)
    parser.add_argument("--samples", type=int, choices=range(1, 5), default=1)
    parser.add_argument("--fps", type=int, default=1, help="frame rate for raw comparisons")
    parser.add_argument("--pairs", type=int, default=5, help="alternating warm benchmark pairs per scene")
    parser.add_argument("--frames", type=int, default=8, help="frames in each warm benchmark batch")
    parser.add_argument("--json", type=Path, help="save raw paired measurements and input fingerprints")
    args = parser.parse_args()
    if args.pairs < 0 or args.frames < 1 or not 1 <= args.fps <= 240 or not .1 <= args.scale <= 4:
        parser.error("invalid pairs, frames, fps or scale")
    args.before, args.after = args.before.resolve(), args.after.resolve()
    scenes = args.scenes or [next(EXAMPLES.glob(f"{i:02}-*.tessera")) for i in [1, 7, 9, 11, 12, 13]]
    report = dict(platform=platform.platform(), cpu=platform.machine(),
                  binaries=[digest(args.before), digest(args.after)], scale=args.scale,
                  samples=args.samples, fps=args.fps, frames=args.frames, pairs=args.pairs)
    report["scenes"] = [run(args, path, i) for i, path in enumerate(scenes)]
    if args.json:
        args.json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

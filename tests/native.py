"""Exercise the actual CLI and its on-disk and binary stream formats."""

import argparse
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def pixels(payload, channels=3):
    """Read the renderer's RGB8 and RGBA8 PNG subset and verify the checksum of every chunk."""
    require(payload.startswith(b"\x89PNG\r\n\x1a\n"), "missing PNG signature")
    compressed = bytearray()
    position = 8
    width = height = 0
    while position < len(payload):
        size = struct.unpack_from("!I", payload, position)[0]
        tag = payload[position + 4 : position + 8]
        data = payload[position + 8 : position + 8 + size]
        expected = struct.unpack_from("!I", payload, position + 8 + size)[0]
        require(zlib.crc32(tag + data) == expected, f"invalid {tag!r} CRC")
        position += size + 12
        if tag == b"IHDR":
            width, height, depth, kind, compression, filtering, interlace = struct.unpack("!IIBBBBB", data)
            expected_kind = {3: 2, 4: 6}[channels]
            require((depth, kind, compression, filtering, interlace) == (8, expected_kind, 0, 0, 0), "PNG format")
        elif tag == b"IDAT":
            compressed.extend(data)
        elif tag == b"IEND":
            require(position == len(payload) and not data, "trailing PNG data")
            break
    else:
        raise AssertionError("PNG end missing")
    rows = zlib.decompress(compressed)
    stride = width * channels + 1
    require(len(rows) == stride * height, "wrong PNG row count")
    require(all(b == 0 for b in rows[::stride]), "unexpected PNG filter")
    return width, height, b"".join(rows[p + 1 : p + stride] for p in range(0, len(rows), stride))


def smoke(exe, folder):
    def run(*args, expected=0):
        proc = subprocess.run(
            [str(exe), *map(str, args)], cwd=folder, capture_output=True, timeout=60, check=False
        )
        require(proc.returncode == expected,
                f"tessera {args!r}: exit {proc.returncode}, expected {expected}\n"
                f"stdout {proc.stdout[:100]!r}\nstderr {proc.stderr[:500]!r}")
        return proc.stdout

    print(f"Testing {exe.name} {run('version').strip().decode()}", flush=True)
    for args in [(), ("help",), ("-h",), ("--help",), ("help", "frame")]:
        require(b"Usage" in run(*args), "incomplete CLI help")
    source = folder / "анимация ⌘.tessera"
    run("example", source)
    run("validate", source)
    original = source.read_bytes()
    require(run("example") == original, "stdout and file example differ")
    run("frame", source, source, "--force", expected=2)
    require(source.read_bytes() == original, "input changed despite collision check")

    for args in [
        ("--time", "-0.1"), ("--time", "8"), ("--time", "nan"), ("--time", "1e1000"),
        ("--samples", "0"), ("--scale", "0"), ("--quality", "slow"),
    ]:
        run("frame", source, "-", *args, expected=2)
    for args in [("--start", "8"), ("--fps", "241"), ("--fps", "0"), ("--start", "1", "--end", ".5")]:
        run("render", source, "-", *args, expected=2)

    still = folder / "кадр.png"
    run("frame", source, still, "--scale", "0.5", "--time", "1.25")
    run("frame", source, still, "--scale", "0.1", expected=1)
    require(pixels(still.read_bytes())[:2] == (640, 360), "overwrote a protected frame")
    run("frame", source, still, "--force", "--scale", "0.1")
    require(pixels(still.read_bytes())[:2] == (128, 72), "explicit replacement failed")

    quality = ("--samples", "2", "--scale", "0.25")
    sequence = ("--start", "1.25", "--end", "1.5", "--fps", "24", *quality)
    raw = run("render", source, "-", *sequence)
    stride = 320 * 180 * 3
    require(len(raw) == 6 * stride, "wrong number of RGB24 frames or stream corruption")
    require(raw[:stride] != raw[-stride:], "timeline is static")
    out = folder / "frames (test)"
    run("render", source, out, *sequence)
    files = sorted(out.glob("*.png"))
    require(len(files) == 6, "frame range is not half-open")
    for i, current in enumerate(files):
        png = run("frame", source, "-", "--time", str((30 + i) / 24), *quality)
        require(png == current.read_bytes(), f"standalone frame {i} does not match sequence")
        require(pixels(png) == (320, 180, raw[i * stride : (i + 1) * stride]),
                f"RGB24 stream differs at frame {i}")

    case = folder / "fixture.tessera"
    # Exact center and background pixels catch color channel swaps on any platform.
    case.write_text('{"width":16,"height":16,"background":"#012345",'
                    '"layers":[{"shape":"rect","size":8,"color":"#f48b07"}]}', encoding="utf-8")
    width, height, rgb = pixels(run("frame", case, "-"))
    mid = (8 * width + 8) * 3
    require((width, height) == (16, 16) and rgb[:3] == b"\x01\x23\x45"
            and rgb[mid : mid + 3] == b"\xf4\x8b\x07", "wrong byte order or geometry")
    for data in [
        b"", b"{}", b"invalid", b'{"layers":[{"count":1e300}]}',
        b'{"layers":[{"shape":"cube","keys":[{"field":"x","time":0,"value":1e300}]}]}',
        b'{"layers":[{}]}x', b'{"layers":[{"name":"\xff"}]}',
        b'{"layers":[{"count":1,"id":"a","parent":"a"}]}',
        b'{"layers":[{"count":0}]}', b'{"layers":[{"color":"#f0a"}]}',
        b'{"layers":[{"shape":"image","asset":"missing"}]}',
    ]:
        case.write_bytes(data)
        run("validate", case, expected=2)
    case.write_text(json.dumps({"layers": [{"shape": "shader"}]}), encoding="utf-8")
    run("frame", case, "-", expected=3)
    print("PASS Unicode paths, overwrite protection, exact color, six frames in three modes, "
          "22 invalid inputs and GPU-only layer")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="tessera-test-") as directory:
        smoke(args.executable.resolve(), Path(directory).resolve())

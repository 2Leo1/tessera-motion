"""Run the signed-in user's WebView2 Runtime against a fresh, disposable profile."""

import json
from pathlib import Path
import shutil
import struct
import subprocess
import time
import zlib


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def pixels(path):
    """Decode 8-bit RGB(A) WebView2 captures, checking the PNG CRCs and filters."""
    data = path.read_bytes()
    require(data[:8] == b"\x89PNG\r\n\x1a\n", "Expected PNG output")
    i = 8
    width = height = channels = 0
    payload = bytearray()
    while i < len(data):
        size = struct.unpack_from(">I", data, i)[0]
        tag = data[i + 4:i + 8]
        end = i + 8 + size
        require(zlib.crc32(data[i + 4:end]) == struct.unpack_from(">I", data, end)[0], "Bad PNG CRC")
        chunk = data[i + 8:end]
        i = end + 4
        if tag == b"IHDR":
            width, height, depth, kind, method, filter_, interlace = struct.unpack(">IIBBBBB", chunk)
            require(kind in (2, 6) and (depth, method, filter_, interlace) == (8, 0, 0, 0),
                    "Expected non-interlaced RGB8 or RGBA8")
            require(0 < width <= 4096 and 0 < height <= 4096, "Unexpected screenshot dimensions")
            channels = 3 if kind == 2 else 4
        elif tag == b"IDAT":
            payload.extend(chunk)
        elif tag == b"IEND":
            break
    else:
        raise ValueError("Missing IEND")
    row_bytes = channels * width
    total = height * (row_bytes + 1)
    codec = zlib.decompressobj()
    raw = codec.decompress(payload, total + 1)
    require(width and len(raw) == total and codec.eof and i == len(data), "PNG length mismatch")
    prior = bytes(row_bytes)
    result = []
    pos = 0
    for _ in range(height):
        mode = raw[pos]
        line = bytearray(raw[pos + 1:pos + 1 + row_bytes])
        pos += row_bytes + 1
        require(mode <= 4, "Bad scanline filter")
        if mode:
            for i, current in enumerate(line):
                a = line[i - channels] if i >= channels else 0
                b = prior[i]
                if mode == 1:
                    predictor = a
                elif mode == 2:
                    predictor = b
                elif mode == 3:
                    predictor = (a + b) // 2
                else:
                    c = prior[i - channels] if i >= channels else 0
                    da, db, dc = abs(b-c), abs(a-c), abs(a+b-2*c)
                    predictor = a if da <= db and da <= dc else b if db <= dc else c
                line[i] = (current + predictor) & 255
        result.append(line)
        prior = line
    return width, height, channels, result


def verify_files(root):
    project = json.loads((root / "Линия света 42.tessera").read_bytes())
    require(project["name"] == "Линия света 42" and project["fps"] == 24 and
            project["width"] == 320 and project["height"] == 180, "Saved test project differs")
    layer = project["layers"][0]
    require(layer["shape"] == "rect" and [k["value"] for k in layer["keys"]] == [-88, 88],
            "Keyframes did not survive the download")
    w, h, stride, rows = pixels(root / "Кадр 24.png")
    require((w, h) == (320, 180), "Wrong export size")
    for x, target in [(248, (255, 100, 51)), (72, (19, 38, 56))]:
        sample = rows[90][x*stride:(x+1)*stride]
        require(all(abs(a-b) <= 3 for a, b in zip(sample, target)), f"Unexpected signal at {x}: {list(sample)}")
        require(stride == 3 or sample[3] == 255, "Transparent export")
    w, h, stride, rows = pixels(root / "studio.png")
    require(w > 720 and h > 420, f"Unexpected viewport {w} x {h}")
    red = blue = 0
    for row in rows[::3]:
        for x in range(0, len(row), 3*stride):
            r, g, b = row[x:x+3]
            red += int(r > 220 and 72 < g < 133 and b < 87)
            blue += int(8 < r < 31 and 25 < g < 52 and 41 < b < 74 and b-r > 22)
    require(red > 80 and blue > 500, f"Preview is blank or unexpected ({red} signal, {blue} background)")
    print(f"PASS WebView2 · {w}×{h} window, editable Unicode scene, frame 24, two native downloads")


def self_test(exe, page, directory, screenshot):
    """Never use the author's profile. The EXE creates self-test itself and refuses a preexisting path."""
    home = directory / "Окно Studio 42"
    home.mkdir()
    path = home / exe.name
    shutil.copyfile(exe, path)
    shutil.copyfile(page, home / "Tessera.html")
    outputs = home / "self-test"
    report = outputs / "status.txt"
    try:
        try:
            subprocess.run([path, "--self-test"], cwd=home, timeout=100, check=True)
        finally:
            if report.is_file():
                print(report.read_text(encoding="ascii"), flush=True)
        require("PASS Windows WebView2" in report.read_text(encoding="ascii"), "Incomplete self-test")
        verify_files(outputs)
        shutil.copyfile(outputs / "studio.png", screenshot)
    finally:
        # The Runtime may still be releasing profile files after the host closes.
        for attempt in range(40):
            try:
                shutil.rmtree(home)
                break
            except FileNotFoundError:
                break
            except PermissionError:
                if attempt == 39:
                    raise
                time.sleep(.15)

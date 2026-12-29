#!/usr/bin/env python3
"""Exercise real CLI pipes and decode the resulting movies. No network or music."""

import argparse
import array
import json
import os
from pathlib import Path
import signal
import struct
import subprocess
import sys
import tempfile
import time
import wave


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tools" / "film.py"
FFMPEG = os.environ.get("FFMPEG") or "ffmpeg"
FFPROBE = os.environ.get("FFPROBE") or "ffprobe"
CODECS = {"mp4": ("h264", "aac"), "webm": ("vp9", "opus"),
          "mkv": ("ffv1", "pcm_s24le"), "mov": ("prores", "pcm_s24le")}


def render(scene, output, *options, succeeds=True, quiet=True):
    command = [sys.executable, SCRIPT, scene, output, *options]
    if quiet:
        command.append("--quiet")
    run = subprocess.run(command, capture_output=True, timeout=180)
    error = run.stderr.decode("utf-8", "replace")
    assert (run.returncode == 0) == succeeds, (run.returncode, command, error)
    assert "Traceback" not in error, error
    if succeeds:
        assert output.stat().st_size, "Empty file"
    return error


def probe(path):
    info = subprocess.check_output(
        [FFPROBE, "-v", "error", "-count_frames", "-show_streams", "-of", "json", path],
        timeout=120,
    )
    return json.loads(info)["streams"]


def decode(path, *args):
    return subprocess.check_output(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-xerror", "-i", path, *args, "pipe:1"],
        timeout=30,
    )


def click(path, frames, at):
    """One short, technical alignment impulse at 44.1 kHz."""
    with wave.open(str(path), "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(44100)
        stream.writeframesraw(bytes(at*2))
        stream.writeframesraw(struct.pack("<h", 24000))
        stream.writeframesraw(bytes((frames-at-1)*2))


def samples(path):
    data = array.array("h")
    data.frombytes(decode(path, "-vn", "-f", "s16le", "-ar", "48000", "-ac", "1"))
    if sys.byteorder == "big":
        data.byteswap()
    return data


def write(scene, **values):
    # A hold exactly at 6/60. Adding 1/60 + 5/60 in f64 can make the cut one frame late.
    project = dict(width=128, height=72, duration=1, fps=60, background="#112233",
                   name="Тест · 一", layers=[dict(shape="rect", size=30, color="#f08040",
                                              keys=[dict(field="x", time=0, value=-20, ease="hold"),
                                                    dict(field="x", time=.1, value=20)])])
    project.update(values)
    scene.write_text(json.dumps(project, ensure_ascii=False), encoding="utf-8")


def backend(directory, browser=None):
    opts = ["--backend", "studio", "--browser", browser] if browser else ["--backend", "native"]
    scene = directory / "сцена (変化);.tessera"
    sound = directory / "метка (1);.wav"
    click(sound, 44100, 4410)
    for fmt, codec in CODECS.items():
        transparent = bool(browser and fmt in ("mov", "mkv"))
        write(scene, transparent=transparent)
        out = directory / "вложенная папка" / f"тест (A);.{fmt}"
        render(scene, out, *opts, "--audio", sound, "--start", "1f", "--end", "30f", "--force")
        video, audio = probe(out)
        assert (video["codec_name"], audio["codec_name"]) == codec
        assert (video["width"], video["height"]) == (128, 72)
        assert video["nb_read_frames"] == "29" and video["avg_frame_rate"] == "60/1", video
        pcm = samples(out)
        peak = max(range(len(pcm)), key=lambda i: abs(pcm[i]))
        assert peak == 4000, (peak, audio)
        # Some FFmpeg versions expose AAC's zero padding on the last packet.
        assert 23200 <= len(pcm) <= 23200 + (1023 if fmt == "mp4" else 0), len(pcm)
        rgba = decode(out, "-an", "-pix_fmt", "rgba", "-f", "rawvideo")
        stride = 128*72*4
        assert len(rgba) == stride*29
        off = (36*128+44)*4
        assert all(rgba[i*stride+off] > 230 for i in range(5))
        assert all(rgba[i*stride+off] < 30 for i in range(5, 29))
        assert rgba[off+3] == 255 and rgba[3] == (0 if transparent else 255)
        if fmt == "mkv":
            assert rgba[off:off+4] == bytes.fromhex("f08040ff")
            assert rgba[:4] == bytes.fromhex("00000000" if transparent else "112233ff")
    write(scene)
    out = directory / "segment.mp4"
    render(scene, out, *opts, "--start", "0:00.12", "--end", ".323", "--fps", "24", "--scale", ".5", "--force")
    video, = probe(out)
    assert (video["width"], video["height"]) == (64, 36)
    assert video["nb_read_frames"] == "5" and video["avg_frame_rate"] == "24/1"
    render(scene, out, *opts, "--start", ".5", "--end", ".501", "--force")
    assert probe(out)[0]["nb_read_frames"] == "1"
    if browser:
        write(scene, layers=[dict(shape="shader", size=200,
                                  source="void mainImage(out vec4 c,in vec2 p){c=vec4(0.,1.,0.,1.);}")])
        before = out.read_bytes()
        log = render(scene, out, *opts, "--end", ".1", "--force", succeeds=False)
        assert "--trust-shaders" in log and out.read_bytes() == before, log
        render(scene, out, *opts, "--end", ".1", "--force", "--trust-shaders")
        assert decode(out, "-an", "-pix_fmt", "rgb24", "-f", "rawvideo")[1] > 245
    print("PASS", browser or "native", "4 movie formats, frame count, hold, sample-exact click, alpha and color")


def failures(directory):
    scene = directory / "input.tessera"
    out = directory / "existing.mov"
    write(scene)
    original = b"keep this file"
    out.write_bytes(original)
    opts = ["--backend", "native"]
    for flags in [[], ["--force", "--fps", "0"], ["--force", "--scale", "nan"],
                  ["--force", "--end", "0"], ["--force", "--quality", "invalid"],
                  ["--force", "--audio", "missing.wav"], ["--force", "--audio", scene],
                  ["--force", "--browser", "chromium"]]:
        render(scene, out, *opts, *flags, succeeds=False)
        assert out.read_bytes() == original
    render(scene, scene, *opts, "--force", "--format", "mp4", succeeds=False)
    assert json.loads(scene.read_text(encoding="utf-8"))["layers"]
    write(scene, layers=[dict(shape="invalid")])
    render(scene, out, *opts, "--force", succeeds=False)
    assert out.read_bytes() == original
    assert not list(directory.rglob(".tessera-film-*"))
    print("PASS rejected inputs and existing-file protection")


def cancel(directory, browser=None):
    if os.name == "nt":
        return  # TerminateProcess on Windows skips the Python signal handler.
    scene, out = directory / "stop.tessera", directory / "stop.mp4"
    write(scene, width=320, height=180, duration=3600)
    out.write_bytes(b"old")
    opts = ["--browser", browser] if browser else ["--backend", "native"]
    command = [sys.executable, SCRIPT, scene, out, *opts, "--force"]
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        try:
            assert b"frames" in proc.stderr.readline()
            time.sleep(.25)
            proc.send_signal(signal.SIGINT)
            _, stderr = proc.communicate(timeout=20)
            assert proc.returncode == 130 and b"Traceback" not in stderr, (proc.returncode, stderr)
        finally:
            if proc.poll() is None:
                proc.kill()
    assert out.read_bytes() == b"old"
    assert not list(directory.glob(".tessera-film-*"))
    print("PASS", browser or "native", "interrupt cleanup")


def long_run(directory, browser):
    scene = directory / "long.tessera"
    sound = directory / "tail.wav"
    write(scene, width=128, height=72, duration=213)
    click(sound, 44100*213, 44100*212)
    out = directory / "long.mp4"
    opts = ["--browser", browser] if browser else ["--backend", "native"]
    render(scene, out, *opts, "--audio", sound, "--force")
    video, _ = probe(out)
    assert video["nb_read_frames"] == "12780", video
    tail = samples(out)[48000*211:]
    assert max(range(len(tail)), key=lambda i: abs(tail[i])) == 48000
    print("PASS", browser or "native", "12,780 frames and the 212 s marker")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["chromium", "chrome", "webkit", "firefox"], action="append")
    parser.add_argument("--long", action="store_true", help="Also test 213 s at 60 fps")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="Tessera (видео); ") as tmp:
        directory = Path(tmp)
        failures(directory)
        for browser in [None, *(args.browser or [])]:
            backend(directory, browser)
            cancel(directory, browser)
            if args.long:
                long_run(directory, browser)


if __name__ == "__main__":
    main()

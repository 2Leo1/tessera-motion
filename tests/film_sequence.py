#!/usr/bin/env python3
"""Check v2 edit timing, repeated sources, trusted mattes and FFmpeg boundaries."""

import argparse
import copy
import json
from pathlib import Path
import runpy
import tempfile

from film import ROOT, click, decode, probe, render, samples

FILM = runpy.run_path(str(ROOT / "tools" / "film.py"))
WIDTH, HEIGHT = 96, 54
A = "ff3112"
B = "162fce"
GREEN = "18ee43"


def fixture():
    # The first overlap starts at 1234/60. Subtracting the two timestamps
    # for frame 1246 gives 0.1999999999999993, one frame late on a hold.
    left = dict(width=WIDTH, height=HEIGHT, fps=30, duration=30, background="#" + A, layers=[
        dict(id="return", shape="rect", size=16, color="#" + GREEN,
             keys=[dict(field="x", time=0, value=-18, ease="hold"),
                   dict(field="x", time=.45, value=18)])])
    right = dict(width=WIDTH, height=HEIGHT, fps=24, duration=1, background="#" + B, layers=[
        dict(id="square", shape="rect", size=16, color="#" + GREEN,
             keys=[dict(field="x", time=0, value=-18, ease="hold"),
                   dict(field="x", time=.2, value=18)])])
    return dict(version=2, kind="sequence", name="A · вставка · A", fps=60, width=WIDTH, height=HEIGHT,
                sources=[dict(id="a", project=left), dict(id="b", project=right)],
                clips=[dict(id="one", source="a", frames=1246),
                       dict(id="two", source="b", frames=24, overlap=12, transition="dissolve"),
                       dict(id="three", source="a", frames=12, in_frame=12, phase=2,
                            num=1, den=2, reverse=True)])


def planning():
    info, frames = FILM["movie_info"], FILM["frames"]
    doc = fixture()
    doc["duration"] = 1  # Any stale display metadata must be ignored.
    assert info(doc) == (1270/60, 60, False)
    assert info(doc["sources"][0]["project"]) == (30, 30, False)
    assert frames(1230/60, info(doc)[0], 60) == (1230, 40)
    assert frames(1230/60, info(doc)[0], 120) == (2460, 80)
    doc["sources"][1]["project"]["transparent"] = True
    assert info(doc)[2]
    single = dict(doc, fps=240, clips=[dict(id="solo", source="a", frames=1)])
    assert info(single) == (1/240, 240, False)
    assert frames(0, 1/240, 240) == (0, 1)
    assert info(dict(single, clips=[dict(id="solo", source="a", frames=864000)]))[0] == 3600

    def reject(obj):
        try:
            info(obj)
        except ValueError:
            return
        raise AssertionError(f"Accepted malformed sequence {obj}")

    for patch in [dict(version=1), dict(kind="legacy"), dict(fps=0), dict(fps=True),
                  dict(sources=[]), dict(clips=[]), dict(clips=[None]),
                  dict(sources=[doc["sources"][0]] * 2), dict(sources=[{}]),
                  dict(sources=[dict(id="a", project=doc)])]:
        reject(dict(doc, **patch))
    for index, patch in [(0, dict(source="no")), (0, dict(source=[])), (0, dict(frames=True)),
                         (0, dict(frames=-4)), (0, dict(frames=2.5)), (0, dict(overlap=2)),
                         (1, dict(overlap=1)), (1, dict(overlap=24)), (1, dict(overlap=False)),
                         (1, dict(overlap=-1)), (1, dict(frames=3600*60))]:
        invalid = copy.deepcopy(doc)
        invalid["clips"][index].update(patch)
        reject(invalid)
    triple = copy.deepcopy(doc)
    triple["clips"][2].update(frames=16, overlap=13)
    reject(triple)
    triple["clips"][2]["overlap"] = 12
    assert info(triple)[0] == 1262/60
    # A true f64 frame boundary stays exact, even when expressed as seconds.
    for rate in [1, 24, 25, 30, 50, 59, 60, 120, 239, 240]:
        for first in [0, 1, 7, 37, 1234, 8736, 864000]:
            assert frames(first/rate, (first+333)/rate, rate) == (first, 333)
    print("PASS v2 metadata, one-frame and one-hour boundaries, stale duration, overlaps, alpha and rates")


def pixels(path):
    return decode(path, "-an", "-pix_fmt", "rgba", "-f", "rawvideo")


def rgba(data, index, x=0, y=0):
    pos = ((index*HEIGHT+y)*WIDTH+x)*4
    return data[pos:pos+4].hex()


def roundtrip(directory, browser):
    opts = ["--backend", "studio", "--browser", browser] if browser else ["--backend", "native"]
    scene = directory / "монтаж (2);.tessera"
    sound = directory / "marker.wav"
    output = directory / "video.mkv"
    first, end, rate = 1230, 1270, 60
    click(sound, end*735, 1246*735)
    doc = fixture()
    scene.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    render(scene, output, *opts, "--audio", sound, "--start", f"{first}f", "--force")
    video, audio = probe(output)
    assert video["nb_read_frames"] == "40" and video["avg_frame_rate"] == "60/1", video
    assert (video["width"], video["height"]) == (WIDTH, HEIGHT)
    pcm = samples(output)
    peak = max(range(len(pcm)), key=lambda i: abs(pcm[i]))
    assert len(pcm) == 40*800 and peak == 16*800, (audio, len(pcm), peak)
    whole = pixels(output)
    assert len(whole) == WIDTH*HEIGHT*4*40
    # Inclusive first and last transition endpoints, then the cut back to A.
    assert rgba(whole, 4) == A+"ff" and rgba(whole, 15) == B+"ff"
    assert rgba(whole, 9) not in (A+"ff", B+"ff")
    assert rgba(whole, 27) == B+"ff" and rgba(whole, 28) == A+"ff"
    assert rgba(whole, 15, 30, 27) == GREEN+"ff"
    assert rgba(whole, 16, 30, 27) == B+"ff"
    assert rgba(whole, 16, 66, 27) == GREEN+"ff"
    # Reverse through the held key on A. The in point is 12/30 s and
    # phase is two edit frames. At 1/2 speed the change is at 6/120 s.
    assert rgba(whole, 35, 66, 27) == GREEN+"ff"
    assert rgba(whole, 36, 66, 27) == A+"ff"
    assert rgba(whole, 36, 30, 27) == GREEN+"ff"
    parts = []
    split = opts if browser else [*opts, "--jobs", "3"]
    for lo, hi in [(first, 1241), (1241, end)]:
        render(scene, output, *split, "--start", f"{lo}f", "--end", f"{hi}f", "--force")
        parts.append(pixels(output))
    assert b"".join(parts) == whole, "A split inside the transition changed a frame"
    render(scene, output, *opts, "--start", f"{2*first}f", "--fps", str(2*rate), "--force")
    double = pixels(output)
    stride = WIDTH*HEIGHT*4
    assert len(double) == 2*len(whole)
    assert all(whole[i*stride:(i+1)*stride] == double[2*i*stride:(2*i+1)*stride] for i in range(40))
    render(scene, output, *opts, "--start", "20.761", "--end", "20.762", "--force")
    off_grid = pixels(output)
    assert len(off_grid) == stride and rgba(off_grid, 0, 30, 27) == GREEN+"ff"
    if browser:
        right = doc["sources"][1]["project"]
        # A dormant program must remain inert, even if the mask above it
        # receives explicit permission to run.
        right["layers"].append(dict(id="unused", shape="shader", enabled=False,
                                    source="not runnable GLSL"))
        scene.write_text(json.dumps(doc), encoding="utf-8")
        render(scene, output, *opts, "--start", "1246f", "--end", "1247f", "--force")
        assert rgba(pixels(output), 0, 66, 27) == GREEN+"ff"
        right["transparent"] = True
        right["layers"][0]["matte"] = "hidden"
        right["layers"].append(dict(id="hidden", shape="shader", enabled=False, size=240,
                                    source="void mainImage(out vec4 c,in vec2 p){c=vec4(1.);}"))
        scene.write_text(json.dumps(doc), encoding="utf-8")
        before = output.read_bytes()
        # Detect a hidden mask even if the requested time range only uses A.
        error = render(scene, output, *opts, "--end", "1f", "--force", succeeds=False)
        assert "--trust-shaders" in error and output.read_bytes() == before, error
        error = render(scene, directory / "alpha.mp4", *opts, "--trust-shaders", succeeds=False)
        assert "transparent" in error, error
        render(scene, output, *opts, "--start", "1246f", "--end", "1247f", "--trust-shaders", "--force")
        alpha = pixels(output)
        assert len(alpha) == stride and rgba(alpha, 0) == "00000000"
        assert rgba(alpha, 0, 66, 27) == GREEN+"ff"
    assert not list(directory.glob(".tessera-film-*"))
    print("PASS", browser or "native", "v2 FFV1, mixed rates, absolute cuts, overlap split, hold, click and seeks")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["chromium", "chrome", "webkit", "firefox"], action="append")
    parser.add_argument("--plan-only", action="store_true", help="Run without rendering, FFmpeg or a browser")
    parser.add_argument("--skip-native", action="store_true", help="Run only the selected browser(s)")
    args = parser.parse_args()
    planning()
    if args.plan_only:
        return
    if args.skip_native and not args.browser:
        parser.error("--skip-native needs --browser")
    with tempfile.TemporaryDirectory(prefix="Tessera (монтаж); ") as tmp:
        for browser in ([] if args.skip_native else [None]) + (args.browser or []):
            roundtrip(Path(tmp), browser)


if __name__ == "__main__":
    main()

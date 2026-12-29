#!/usr/bin/env python3
"""Stream a local Tessera scene or sequence to FFmpeg on macOS, Linux or Windows."""

import argparse
import contextlib
import errno
import json
import math
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
FORMATS = {"mp4": "mp4", "webm": "webm", "mov": "mov", "prores": "mov", "mkv": "matroska"}
RATE = 48000


def arguments():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=("Quick start\n"
                "  python3 tools/film.py examples/01-solar-silk.tessera clip.mp4 --scale .5 --end 2\n"
                "  python3 tools/film.py loom.tessera master.mov --backend native --samples 2 --jobs 4\n\n"
                "Examples and codec requirements are in docs/film.md."),
        allow_abbrev=False,
    )
    parser.add_argument("scene", type=Path, help="Local .tessera scene or sequence")
    parser.add_argument("output", type=Path, help="Movie to write")
    parser.add_argument("--backend", choices=["studio", "native"], default="studio",
                        help="Studio WebGL (default) or the display-free Blood renderer")
    parser.add_argument("--format", choices=FORMATS, help="Override the filename extension")
    parser.add_argument("--fps", type=int, help="Output frame rate, 1–240, defaults to project rate")
    parser.add_argument("--scale", type=float, default=1.0, help="Output scale from 0.1 to 4")
    parser.add_argument("--start", default="0", help="First time, inclusive, in seconds, M:SS.s or frames (e.g. 18f)")
    parser.add_argument("--end", help="Stop time, exclusive, in seconds, M:SS.s or frames")
    parser.add_argument("-q", "--quality", default="auto", choices=["auto", "draft", "studio", "print", "crowd"],
                        help="Mesh detail, independent of compression (default auto)")
    parser.add_argument("--audio", type=Path, help="Local audio file aligned at project time zero")
    parser.add_argument("--crf", type=int, help="H.264 (0–51) or VP9 (0–63), lower means higher quality")
    parser.add_argument("--browser", choices=["chromium", "chrome", "webkit", "firefox"],
                        help="Isolated Playwright browser for Studio (defaults to Chromium)")
    parser.add_argument("--no-aa", action="store_true", help="Disable Studio multisampling")
    parser.add_argument("--trust-shaders", action="store_true", help="Run the project's embedded GLSL in Studio")
    parser.add_argument("--samples", type=int, default=1, help="Native supersampling, 1–4 per axis")
    parser.add_argument("-j", "--jobs", type=int, metavar="N",
                        help="Maximum concurrent native frames, 1–64 (default 1)")
    parser.add_argument("-f", "--force", action="store_true", help="Replace the destination on success")
    parser.add_argument("--quiet", action="store_true", help="Only report warnings and failures")
    return parser.parse_args()


def position(value, fps):
    """Frame indices start at zero and follow the chosen output rate."""
    if value.lower().endswith("f") and value[:-1].isdigit():
        return int(value[:-1]) / fps
    parts = value.split(":")
    if len(parts) == 1:
        return float(value)
    if len(parts) == 2 and parts[0].isdigit() and 0 <= float(parts[1]) < 60:
        return int(parts[0]) * 60 + float(parts[1])
    raise ValueError(f"Invalid time {value!r}. Use 1.5, 0:01.5 or 90f at 60 fps.")


def frames(start, end, fps):
    """Match engine/cli_range.blood, including f64 ties on a hold key."""
    first = round(start * fps)
    if first / fps != start:
        first = None

    def at(i):
        return start + i / fps if first is None else (first + i) / fps

    count = math.ceil((end - start) * fps)
    while count and at(count - 1) >= end:
        count -= 1
    while at(count) < end:
        count += 1
    return first, count


def executable(name):
    command = os.environ.get(name.upper()) or name
    result = shutil.which(command)
    if not result:
        raise ValueError(f"Cannot find {name}. Put it on PATH or set {name.upper()} to its executable.")
    return result


def file(path):
    if not path.is_file():
        raise ValueError(f"Expected a local file at {path}")
    return path.resolve()


def movie_info(project):
    """Measure the edit clock without rounding each clip to output frames.

    Only the envelope needed to set up FFmpeg belongs here. Blood owns
    source timing, retiming, interpolation, transitions and playback.
    """
    if not isinstance(project, dict):
        raise ValueError("Expected a Tessera scene or sequence.")
    rate = project.get("fps", 60)
    if type(rate) is not int or not 1 <= rate <= 240:
        raise ValueError("Project frame rate must be an integer from 1 to 240.")
    version = project.get("version", 1)
    if version == 1 and project.get("kind") != "sequence":
        if not isinstance(project.get("layers"), list):
            raise ValueError("Expected a Tessera project with a layers array.")
        duration = project.get("duration", 6)
        if type(duration) not in (int, float) or not 0.01 <= duration <= 3600:
            raise ValueError("Project duration must be from 0.01 to 3600 seconds.")
        return duration, rate, bool(project.get("transparent"))
    if version != 2 or project.get("kind") != "sequence":
        raise ValueError("Expected a v1 scene or a v2 sequence.")

    clips, sources = project.get("clips"), project.get("sources")
    if not isinstance(sources, list) or not 1 <= len(sources) <= 512:
        raise ValueError("A sequence needs 1 to 512 source scenes.")
    if not isinstance(clips, list) or not 1 <= len(clips) <= 32768:
        raise ValueError("A sequence needs 1 to 32768 clips.")
    alpha = {}
    for i, source in enumerate(sources):
        if not isinstance(source, dict) or not isinstance(source.get("project"), dict):
            raise ValueError(f"Expected a scene inside sources[{i}].")
        key, nested = source.get("id"), source["project"]
        if not isinstance(key, str) or not key or key in alpha:
            raise ValueError(f"Missing or duplicate id in sources[{i}].")
        if nested.get("version", 1) != 1 or not isinstance(nested.get("layers"), list):
            raise ValueError(f"Expected a v1 scene inside sources[{i}].")
        alpha[key] = bool(nested.get("transparent"))
    total = previous = available = 0
    transparent = False
    for i, clip in enumerate(clips):
        if not isinstance(clip, dict):
            raise ValueError(f"Expected a clip in clips[{i}].")
        ref = clip.get("source")
        if not isinstance(ref, str) or ref not in alpha:
            raise ValueError(f"Unknown scene in clips[{i}].")
        size = clip.get("frames")
        overlap = clip.get("overlap", 0)
        if type(size) is not int or size < 1:
            raise ValueError(f"Expected positive integer frames in clips[{i}].")
        if type(overlap) is not int or overlap < 0 or overlap == 1 or (
                overlap and (overlap >= min(previous, size) or overlap > available)):
            raise ValueError(f"Invalid incoming overlap in clips[{i}].")
        available = size - overlap
        total += available
        previous = size
        transparent |= alpha[ref]
    if total > 3600 * rate:
        raise ValueError("Sequence exceeds one hour.")
    return total / rate, rate, transparent


def plan(args):
    """Validate movie-specific constraints. The chosen backend validates the scene itself."""
    args.scene = file(args.scene)
    args.output = args.output.absolute()
    if args.audio is not None:
        args.audio = file(args.audio)
    if args.output.exists() or args.output.is_symlink():
        if not args.output.is_file() or args.output.is_symlink():
            raise ValueError("Choose a regular output file.")
        if any(args.output.samefile(p) for p in (args.scene, args.audio) if p is not None):
            raise ValueError("The destination must be different from the scene and audio.")
        if not args.force:
            raise ValueError(f"{args.output} already exists. Use --force to replace it.")
    fmt = args.format or args.output.suffix[1:].lower()
    if fmt not in FORMATS:
        raise ValueError("Choose .mp4, .webm, .mov or .mkv, or supply --format.")
    if args.backend == "native" and (args.browser or args.no_aa or args.trust_shaders):
        raise ValueError("--browser, --no-aa and --trust-shaders need --backend studio.")
    if not 1 <= args.samples <= 4 or (args.backend == "studio" and args.samples != 1):
        raise ValueError("--samples 1–4 is for the native backend.")
    if args.jobs is not None:
        if args.backend != "native":
            raise ValueError("--jobs requires --backend native.")
        if not 1 <= args.jobs <= 64:
            raise ValueError("--jobs must be an integer from 1 to 64.")
    if args.crf is not None:
        maximum = {"mp4": 51, "webm": 63}.get(fmt)
        if maximum is None or not 0 <= args.crf <= maximum:
            raise ValueError("Choose --crf 0–51 for MP4 or 0–63 for WebM.")
    if not 0.1 <= args.scale <= 4:
        raise ValueError("Expected 0.1 <= scale <= 4.")
    project = json.loads(args.scene.read_text(encoding="utf-8"))
    seconds, project_rate, transparent = movie_info(project)
    fps = project_rate if args.fps is None else args.fps
    if type(fps) is not int or not 1 <= fps <= 240:
        raise ValueError("Frame rate must be an integer from 1 to 240.")
    start = position(args.start, fps)
    end = seconds if args.end is None else position(args.end, fps)
    if not 0 <= start < end <= seconds:
        raise ValueError(f"Expected 0 <= start < end <= {seconds} seconds.")
    dims = [project.get("width", 1920), project.get("height", 1080)]
    if not all(type(d) is int and 16 <= d <= 8192 for d in dims):
        raise ValueError("Canvas dimensions must be integers from 16 to 8192.")
    width, height = (math.floor(d * args.scale + .5) for d in dims)
    if max(width, height) > 8192 or width * height > 33554432:
        raise ValueError("Scaled dimensions exceed 8192 per side or 32 megapixels.")
    if width * height * args.samples**2 > 134217728:
        raise ValueError("Reduce --scale or --samples to stay within the native raster limit.")
    if fmt == "mp4" and (width % 2 or height % 2):
        raise ValueError(f"MP4 needs even dimensions. Got {width}×{height}. Adjust --scale or use MKV.")
    if transparent and fmt in ("mp4", "webm"):
        raise ValueError("For a transparent scene use .mov or .mkv, or choose an opaque background.")
    first, count = frames(start, end, fps)
    return dict(width=width, height=height, fps=fps, start=start, end=end,
                first=first, count=count, format=fmt, transparent=transparent)


def renderer(args, job):
    if args.backend == "native":
        name = "tessera.exe" if os.name == "nt" else "tessera"
        path = Path(os.environ.get("TESSERA_CLI") or ROOT / "build" / name)
        if not path.is_file():
            raise ValueError(f"Missing {path}. Build the native CLI or set TESSERA_CLI.")
        command = [str(path.resolve()), "render", str(args.scene), "-", "--quality", args.quality,
                   "--start", str(job["start"]), "--end", str(job["end"]), "--fps", str(job["fps"]),
                   "--scale", str(args.scale), "--samples", str(args.samples)]
        if job["transparent"]:
            command.append("--rgba")
        # Older renderers understand the same pipe when no worker cap is requested.
        if args.jobs is not None:
            command += ["--jobs", str(args.jobs)]
        return command
    runtime = Path(os.environ.get("TESSERA_JS") or ROOT / "build" / "tessera.js")
    if not os.environ.get("TESSERA_JS") and not runtime.is_file():
        runtime = ROOT / "portable" / "Tessera.html"
    if not runtime.is_file():
        raise ValueError(f"Missing {runtime}. Build Tessera or set TESSERA_JS to the local JS or HTML bundle.")
    quality = {"studio": "auto", "crowd": "fast"}.get(args.quality, args.quality)
    config = dict(job, runtime=str(runtime.resolve()), scene=str(args.scene), quality=quality,
                  browser=args.browser or "chromium", aa=not args.no_aa, trusted=args.trust_shaders)
    return [executable("node"), str(ROOT / "tools" / "film_host.cjs"), json.dumps(config)]


def audio_options(args, job):
    # Cut in the sample domain. Keep a partial final video frame free of
    # sound from the next clip. A short audio file can end before this span.
    start = math.floor(job["start"] * RATE + .5)
    limit = max(start + 1, math.floor(job["end"] * RATE + .5))
    samples = math.floor(job["count"] * RATE / job["fps"] + .5)
    audio = (f"aresample={RATE},atrim=start_sample={start}:end_sample={limit},"
             f"asetpts=N/SR/TB,apad=whole_len={samples},atrim=end_sample={samples}")
    enc = {"mp4": ["aac", "-b:a", "192k"], "webm": ["libopus", "-b:a", "192k"]}
    return ["-map", "1:a:0", "-af", audio, "-ar", str(RATE), "-c:a", *enc.get(job["format"], ["pcm_s24le"])]


def encoder(args, job, target):
    fmt = job["format"]
    command = [executable("ffmpeg"), "-nostdin", "-hide_banner", "-loglevel", "error",
               "-xerror", "-progress", "pipe:1", "-nostats", "-n"]
    if args.backend == "native":
        command += ["-f", "rawvideo", "-pixel_format", "rgba" if job["transparent"] else "rgb24", "-video_size", f"{job['width']}x{job['height']}"]
    else:
        command += ["-f", "image2pipe", "-vcodec", "png"]
    command += ["-framerate", str(job["fps"]), "-i", "pipe:0"]
    if args.audio:
        command += ["-protocol_whitelist", "file", "-i", str(args.audio)]
    command += ["-map", "0:v:0", "-map_metadata", "-1", "-map_chapters", "-1", "-fps_mode", "passthrough"]
    if args.audio:
        command += audio_options(args, job)
    if fmt == "mkv":
        command += ["-c:v", "ffv1", "-level", "3", "-pix_fmt", "bgra"]
    else:
        command += ["-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int",
                    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
        if fmt == "mp4":
            crf = args.crf if args.crf is not None else 16
            command += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", str(crf)]
        elif fmt == "webm":
            crf = args.crf if args.crf is not None else 24
            command += ["-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-row-mt", "1", "-cpu-used", "2",
                        "-b:v", "0", "-crf", str(crf)]
        else:
            command += ["-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuva444p10le"]
    if fmt in ("mp4", "mov", "prores"):
        command += ["-movflags", "+faststart"]
    return command + ["-f", FORMATS[fmt], str(target)]


@contextlib.contextmanager
def process(command, stdin):
    """Reap both children on Ctrl+C, SIGTERM, pipe errors and launch failures."""
    child = subprocess.Popen(command, stdin=stdin, stdout=subprocess.PIPE)
    try:
        yield child
    finally:
        child.stdout.close()
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def run(args, job, target):
    source, command = renderer(args, job), encoder(args, job, target)
    expected = job["count"]
    processed, finished = 0, False
    began = time.monotonic()
    if not args.quiet:
        label = "frame" if expected == 1 else "frames"
        print(f"{args.backend} · {job['width']}×{job['height']} · {job['fps']} fps · {expected} {label}", file=sys.stderr)
    with process(source, subprocess.DEVNULL) as draw, process(command, draw.stdout) as codec:
        # Keep this pipe child-to-child. This process only sees progress records.
        draw.stdout.close()
        for line in codec.stdout:
            key, _, value = line.strip().partition(b"=")
            if key == b"frame":
                processed = int(value)
            if key == b"progress":
                finished = value == b"end"
                if not args.quiet and sys.stderr.isatty():
                    rate = processed / max(.001, time.monotonic() - began)
                    print(f"\r{processed:>6}/{expected}  {processed / expected:>6.1%}  {rate:.1f} fps ",
                          end="\n" if finished else "", file=sys.stderr, flush=True)
        if codec.wait():
            raise ValueError("FFmpeg failed. Check the renderer and codec messages above.")
        if draw.wait():
            raise ValueError("The renderer stopped before the movie was complete.")
    if not finished or processed != expected or not target.stat().st_size:
        raise ValueError(f"Incomplete output. FFmpeg reported {processed} of {expected} frames.")


def publish(source, output, force):
    if force:
        os.replace(source, output)
    elif os.name == "nt":
        # Windows rename fails atomically if another writer has claimed this path.
        source.rename(output)
    else:
        # A same-volume hard link never replaces an existing path.
        try:
            os.link(source, output)
        except OSError as exc:
            if exc.errno not in (errno.EPERM, errno.ENOTSUP, errno.EOPNOTSUPP, errno.ENOSYS):
                raise
            # External FAT-family drives can lack hard links. Reserve the name
            # exclusively before promoting the completed file on those volumes.
            with output.open("xb") as reservation:
                try:
                    os.replace(source, output)
                except BaseException:
                    if output.exists() and os.path.samestat(output.stat(), os.fstat(reservation.fileno())):
                        output.unlink()
                    raise


def interrupt(_signum, _frame):
    raise KeyboardInterrupt


def main():
    args = arguments()
    try:
        job = plan(args)
        args.output.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.TemporaryDirectory(prefix=".tessera-film-", dir=args.output.parent) as stage:
            temporary = Path(stage) / "output"
            run(args, job, temporary)
            publish(temporary, args.output, args.force)
        if not args.quiet:
            print(f"Wrote {args.output}", file=sys.stderr)
    except KeyboardInterrupt:
        print("Render cancelled.", file=sys.stderr)
        return 130
    except (OSError, ValueError, RecursionError, OverflowError) as error:
        print(f"Tessera film · {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupt)
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, interrupt)
    sys.exit(main())

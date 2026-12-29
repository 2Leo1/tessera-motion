# Render a movie with FFmpeg

Use `tools/film.py` for unattended renders, long clips, a transparent editing master or a lossless reference movie. It samples the project at exact timestamps. Render speed does not affect playback speed. Each frame passes through a local OS pipe, so you only need disk space for the movie.

Run these examples from the root of the Tessera repository. On Windows, use `python` or `py` in place of `python3`.

## Start with a two-second preview

```sh
python3 tools/film.py examples/01-solar-silk.tessera preview.mp4 --scale .5 --fps 30 --end 2
```

Studio uses the same WebAssembly and WebGL 2 renderer as the editor. It supports text, images, GPU effects and GLSL. It launches its own offline Playwright session. A project with custom shader source requires an explicit `--trust-shaders` after you review the code. Built-in shaders work immediately.

For a machine without a browser or graphics display, try the native Blood renderer.

```sh
python3 tools/film.py examples/01-solar-silk.tessera native.mp4 --backend native --samples 2
```

The native CLI reports which layers require Studio. It applies bloom from frame brightness, grain, vignette, RGB split and mirrors on the CPU. Per-layer glow needs WebGL 2. The exporter automatically requests [RGBA frames](alpha.md) for transparent scenes and for edits with transparent sources. It uses RGB24 for opaque projects.

## Render a sequence

Save a sequence from Studio and pass the resulting `.tessera` file to the same command. A v2 sequence keeps its source scenes inside the document. The edit rate sets the length of a clip in frames. The source rate sets the unit of `in_frame`. An incoming transition overlaps the previous clip, so two 180-frame clips with a 24-frame transition produce 336 frames. At 60 fps the film lasts 5.6 seconds.

```sh
python3 tools/film.py "My edit.tessera" "Master.mkv"
python3 tools/film.py "My edit.tessera" "Transition.mov" --start 156f --end 180f
python3 tools/film.py "My edit.tessera" "Review.mp4" --fps 30 --scale .5
```

In this example the MOV contains the entire overlap. The MP4 samples the same 5.6 seconds at half the original frame rate. A frame suffix such as `156f` always uses the selected output rate. For independent rendering jobs, share an end and start frame between consecutive jobs. Both use the absolute frame index when sampling holds, recorded clicks, reverse playback and transitions.

The `--audio` file starts at the beginning of the sequence and continues through cuts. To reproduce a finished soundtrack, supply a local mix aligned to the edit. The source scenes keep their own animation signals and recorded gestures.

Review custom GLSL throughout the edit before choosing `--trust-shaders`. The Studio renderer checks even clips outside a selected time range and hidden layers used as masks. Inactive layers that do not contribute to any scene stay inactive. Use MOV or MKV for edits with transparent sources.

## Setup

Both backends use Python 3 and a local FFmpeg 6+ installation with the encoders shown below. The Python script uses only the standard library. Run `ffmpeg -encoders` to check your build.

- **Studio** needs Node.js, the Node package `playwright`, a supported browser and WebGL 2. It first looks for `build/tessera.js`, then for the runtime in `portable/Tessera.html`. The latter lets you render a fresh checkout without a compiler. To use an existing Chrome installation, select `--browser chrome`. You can also use Playwright Chromium, WebKit or Firefox.
- **Native** needs the [Tessera CLI](platforms.md) at `build/tessera` or `build/tessera.exe`. The native pipeline has no Node dependencies.

For a new Studio environment, these optional setup commands install Playwright in the project and its Chromium build in Playwright’s browser cache. Only setup requires a download.

```sh
npm install --no-save --package-lock=false playwright@1.66.1
npx playwright install chromium
```

Override paths with the environment variables `FFMPEG`, `NODE`, `TESSERA_CLI`, `TESSERA_CHROME` (when using `--browser chrome`) or `TESSERA_JS`. The latter accepts either the JavaScript runtime or the standalone Tessera HTML file. Use trusted Tessera bundles.

## Choose a format

| Extension | FFmpeg encoder | Audio when supplied | Recommended use |
| --- | --- | --- | --- |
| `.mp4` | `libx264`, YUV 4:2:0 | AAC, 192 kb/s | Sharing. Both dimensions must be even. |
| `.webm` | `libvpx-vp9`, YUV 4:2:0 | Opus, 192 kb/s | Browser playback |
| `.mov` | `prores_ks`, ProRes 4444 | PCM 24-bit | Editing with alpha |
| `.mkv` | `ffv1`, lossless BGRA | PCM 24-bit | Pixel comparisons and archiving |

Choose a transparent background in Studio and render to MOV or MKV to retain alpha. To override extension detection, pass `--format mp4`, `webm`, `mov`, `prores` or `mkv`. The two ProRes names are equivalent.

```sh
python3 tools/film.py "My scene.tessera" "Master.mov" --quality print
python3 tools/film.py "My scene.tessera" "Cut.webm" --start 0:12.5 --end 0:18 --audio "Local sound.wav"
python3 tools/film.py "My scene.tessera" "Check.mkv" --fps 60 --start 180f --end 240f
```

## Timing and quality

- `--start` is inclusive. `--end` is exclusive. Use seconds, `minutes:seconds` or a zero-based frame number followed by `f`. Frame numbers use the **output** rate. At 60 fps, `180f` through `240f` selects 60 frames from 3 to 4 seconds. A cut between frame boundaries keeps every sampled frame before the requested end, so the final frame can extend by less than one frame period.
- `--fps` defaults to the project rate and accepts integers from 1 to 240. Changing it samples the same animation more or less often. Adjacent frame-aligned jobs use the same time calculation as a full render, including at step keys.
- `--audio` accepts a local file whose start lines up with project time zero. FFmpeg uses its first audio stream, resamples to 48 kHz, trims to the requested interval and pads any shortfall with silence. Supplying this file leaves the project's stored animation signals unchanged. Without this option, the movie is silent.
- `--scale` multiplies each dimension by 0.1–4 and rounds to the nearest pixel. The maximum is 8192 per side and 33,554,432 output pixels. GPU memory and driver limits also apply.
- `--quality` controls geometry detail. Start with `auto`. Studio reduces mesh detail as instance counts grow. `studio` uses that same policy in the browser. `print` requests finer meshes for small groups. `draft` and `crowd` reduce complexity. In the native pipeline, `--samples 2` renders four subpixels per pixel, up to 4 per axis. In Studio, `--no-aa` disables the optional multisample pass.
- `--crf` adjusts compression for MP4 and WebM. Lower values retain more detail and tend to produce larger files. The defaults are 16 for H.264 and 24 for VP9.

## Safe batch jobs

The script returns zero only after FFmpeg reports the expected frame count and both child processes finish successfully. It writes beside the destination, then publishes the finished movie. Use `--force` to let it replace an existing movie after a successful render. Press Ctrl+C to cancel. The previous movie stays in place. `--quiet` hides progress messages.

The Studio adapter sends one lossless PNG at a time. The native CLI streams RGB24 directly. Neither path captures the desktop or starts a web server.

### Verify your environment

The integration tests require `ffprobe`, the native binary and all four encoders. Add one or more browser names to check Studio. The long test samples a small 213-second scene at 60 fps and checks an isolated audio impulse near the end.

```sh
python3 tests/film.py
python3 tests/film.py --browser chromium --long
python3 tests/film_sequence.py --browser chromium
```

The sequence test compares decoded frames across a split inside a dissolve and at two output rates. It also checks a held key at 0.2 seconds, a sample-aligned audio impulse and a masked shader. Use `--plan-only` for a quick check without FFmpeg. Use `--skip-native --browser webkit` to test Studio alone.

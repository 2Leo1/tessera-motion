# Measure Tessera on your machine

Run from the repository root with Node.js. Build the runtime and CLI once with `python3 tools/build.py --native` using Blood and a Clang that targets WebAssembly. `--build PATH` selects an existing build directory. The measurements use the local bundle, CLI and example files. They need no server or network.

```sh
node tools/bench.cjs --only sample,native --quick
node tools/bench.cjs --quick
node tools/bench.cjs --require-gl --json > report.json
node tools/bench.cjs --only native --against previous-build --json > comparison.json
node tools/bench.cjs --browser chromium,firefox --only webgl2,software --size 960x540
```

Browser tests also need Playwright and its local browser builds. For example, install them once with `npm install --no-save --package-lock=false playwright@1.66.1` and `npx playwright install webkit`. The default browser is WebKit on macOS and Chromium elsewhere. Use `--size` to choose a widescreen (16∶9) buffer from 192×108 to 3840×2160. The default is 640×360. Larger sizes can take substantially longer.

## What the numbers mean

Each row separates setup, the first observation and the median of three warm-ups. Median and nearest-rank p95 use **25 additional observations**. `--quick` takes one warm-up and five observations, making its p95 the maximum. All timings are in milliseconds. Batch sizes above one report the mean time per call or frame within each batch. The percentiles then describe those means.

- **Sample** times the public `Motion.sample` call in Node, including the JS adapter, Blood WASM animation and one ray connection per instance. It uses a moving ring of 1, 2,000, 10,000 or 65,536 instances. There is no drawing in this test.
- **WebGL 2 and software** draw Solar Silk (layers, links and trails), China Blue (particles and lit 3D geometry), Pollen Press (ellipses and paths) and Folio (extruded type and camera motion). Each headless browser uses an offline page, automatic detail, trails enabled and no supersampling. Each observation renders one frame at the midpoint of a time bin across the project. WebGL waits for `gl.finish()` and reads one pixel from the default framebuffer. WASM software reads one pixel from the output canvas. Readback cost is included. Two full frames are checked separately for visible change. The timings exclude browser automation, display refresh and video encoding.
- **Native** repeats `tessera bench` in fresh processes. Each warms frame zero and times the first eight consecutive frames, two in quick mode. The script checks resolution and the final RGB checksum across runs. Startup, setup, PNG encoding and disk writes are outside the CLI timer. JSON includes wall time for the first process separately. With `--against`, the harness runs the previous and current CLI builds in sequential pairs. The order alternates and both binaries must produce the same checksum.

Use the same build settings, machine, browser and resolution for comparisons. The browser and CLI sample different frame ranges. CPU bloom uses frame brightness and omits per-layer glow. WebGL acceleration depends on the environment. A reported renderer can be a software implementation such as SwiftShader. Missing WebGL is marked as skipped and `--require-gl` makes this a failure. Browser clocks may round short durations to zero.

`--json` records raw observations, warm-ups, versions, device details, the observed browser clock step, warnings and SHA-256 fingerprints of the inputs. Keep the report with a comparison, close other intensive applications and repeat the run to assess system noise.

## A measured change to CPU rendering

The CPU renderer now limits the scanline width for long tilted planes and skips unnecessary distance calculations on ellipses. These tests used two builds of the same development snapshot, with only `engine/raster_flat.blood` changed in production code. The machine was a 10-core Apple M1 Pro running macOS 26.6.2 with Blood 0.0.26 and Node 26.13.1. Each cell shows **median / p95** in milliseconds per frame from 25 alternating pairs of native eight-frame batches at automatic detail and one sample per pixel.

| Project | 640×360 before | After | 1280×720 before | After |
| --- | ---: | ---: | ---: | ---: |
| Solar Silk | 19.904 / 21.444 | 10.725 / 11.062 | 62.159 / 69.587 | 30.048 / 35.519 |
| China Blue | 12.098 / 15.004 | 11.844 / 14.557 | 37.771 / 56.183 | 37.992 / 52.702 |
| Pollen Press | 11.975 / 15.859 | 6.164 / 7.311 | 54.732 / 74.604 | 23.223 / 43.745 |
| Folio | 6.486 / 7.102 | 6.473 / 7.228 | 24.568 / 27.445 | 24.022 / 26.845 |

Solar Silk and Pollen Press contain many thin, rotated shapes. Their improvements exceeded the run-to-run variation here. China Blue and Folio stayed within that variation. These are local CPU measurements. Hardware, load, resolution and scene content all affect results.

The benchmark checked matching final-frame CRCs. A separate comparison found identical RGB bytes in 306 frames from these four projects and Synapse, including 2×2 supersampling. Each pair used the same frame times and projection.

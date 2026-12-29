# Finishing a frame on the CPU

The native renderer and Studio's software fallback apply the project effects to the resolved frame. Try [Solar silk](../examples/01-solar-silk.tessera) with the [native CLI](platforms.md).

```sh
tessera frame examples/01-solar-silk.tessera silk.png --time 2.4 --samples 2
```

For a kaleidoscope, set `"mirror": 6` at the top level of the project. Bright geometry just above the horizontal centerline on the right makes a good starting motif. Try `"fringe": 1.5` for subtle color around the outer edges. Leave `fringe` at zero for crisp small captions.

| Project field | Range | What changes |
|---|---|---|
| `bloom` | 0–3 | Light spreads from the brightest colors in the frame |
| `fringe` | 0–40 | Red and blue shift in opposite directions, measured in project pixels |
| `mirror` | Integer 0–16 | 0 keeps the frame, 1 reflects the left half, 2 reflects the top half, 3–16 repeat a mirrored sector around the center |
| `vignette` | 0–2 | Darkens the outer edges |
| `grain` | 0–1 | Adds fine monochrome noise from each pixel position and the requested time |

All five default to zero. You can scrub and export out of order. Grain repeats when you return to the same timestamp. Zero grain preserves exact mirror symmetry where sampling permits it.

## Choosing the renderer

The CPU measures light from the final image. It ignores pixels matching the project background and gives thin, antialiased highlights extra weight. Two passes blur the light at quarter width and height, then a bilinear sample adds it to the full-size image. Saturated details retain more of their color than a simple sum would allow.

WebGL 2 has a separate light buffer and can tune `glow` for each layer before the final composite. Use WebGL 2 for that control, custom shaders and transparent Studio exports. Both software renderers currently produce opaque frames. Colors, edges and glow can differ across backends.

## Blood API

Allocate a workspace once and reuse it across frames. Size it for the largest combination of effects you expect. Use distinct buffers, with the top row first, no row padding and either 3 channels (RGB24) or 4 channels (straight RGBA8). The low-level function supports alpha in a host-supplied frame.

```blood
let fx = tessera.finish.Options {
    density: 1.0, background: 0x070c16,
    bloom: 0.45, grain: 0.15, vignette: 0.42
}
let bytes = tessera.finish.required(w, h, 3, fx)
let scratch = Vec.filled<u8>(bytes.to_u64(), 0)
let ok = tessera.finish.apply(w, h, 3, time, fx, mut pixels, mut scratch)
```

Here `w`, `h` and the channel count are `u32`. The time is in seconds as `f64`. Set `density` to output width divided by project width. A 24-bit `background` excludes one exact RGB value from glow. Leave it at the default `0x1000000` to allow every color to emit. Apply the effect after resolving any supersampling and before encoding the frame.

Each dimension must be 1–8,192 pixels and the frame may contain at most 33,554,432 pixels. Use finite time, finite positive density and the effect ranges above. Invalid parameters or short buffers return `false` without modifying either buffer. `required` returns zero for invalid inputs and for valid combinations that need no workspace.

## Memory and time

The pass allocates no heap memory per frame. Add the following byte counts when sizing scratch.

- Bloom needs `6 × ceil(w/4) × ceil(h/4)` for the two blur surfaces.
- Fringing or symmetry of 3 or more needs one source snapshot of `w × h × channels`. Both effects share it.
- Grain, vignette and the two half mirrors need no additional bytes.

At 1920 × 1080, bloom alone uses 777,600 bytes. With all effects enabled, scratch reaches 6,998,400 bytes for RGB or 9,072,000 for RGBA. If you have finished using the depth buffer, you can reuse its storage. The kaleidoscope rotates spans between sector boundaries to avoid evaluating trigonometric functions for every pixel.

The following measurements cover the effect pass alone on a 1920 × 1080 RGB24 frame at density 1. They exclude rasterization, source reset and encoding. Each entry is the median of 21 runs after three warmups on an Apple M1 Pro. Native used Blood with `--opt 3` and WebAssembly used `--opt s` in Node.js. Hardware, host runtime, RGBA input and frame content affect render time.

| Frame | Native | WebAssembly |
|---|---:|---:|
| Solar silk at 2.4 seconds | 32.1 ms | 35.3 ms |
| Same frame with all five settings at maximum | 104.0 ms | 153.6 ms |
| Dense bright synthetic frame at maximum | 119.0 ms | 158.7 ms |

For a faster preview, reduce output resolution first. Turning off fringe and radial symmetry also removes the snapshot pass.

## WebAssembly

`tm_finish_bytes(w, h, channels, bloom, fringe, mirror)` reports the number of scratch **bytes**. Pass two disjoint memory regions to the second call. The result is 1 on success or 0 on invalid input.

```js
const bytes = e.tm_finish_bytes(w, h, channels, bloom, fringe, mirror)
const ok = e.tm_finish(
  w, h, channels, time, w / projectWidth, bloom, fringe, grain, vignette,
  mirror, backgroundRGB, pixelsPtr, w * h * channels, scratchPtr, bytes
)
```

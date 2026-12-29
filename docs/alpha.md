# Export with a transparent background

Use `"transparent": true` in a scene, or turn on transparency in Studio. In a sequence the setting belongs to each source. The native renderer gives every frame the same format, including frames outside overlapping shots.

| Document | PNG | `render INPUT -` | `render INPUT - --rgba` |
|---|---|---|---|
| Opaque scene or all active sources opaque | RGB8 | RGB24 | RGBA8 with alpha 255 |
| Transparent scene or at least one referenced transparent source | RGBA8 | Error before frame one | RGBA8 |

The `--rgba` option applies only to raw output. It does not remove a background. An unused transparent source in a sequence does not change its output format.

## Make a sticker

Save the following as `sticker.tessera`. Turn off `bloom` to compare the soft halo with the original edge.

```json
{
  "width": 640, "height": 640, "fps": 30, "duration": 2,
  "transparent": true, "bloom": 0.6,
  "layers": [
    {"shape": "ring", "layout": "rose", "count": 80,
     "size": 115, "stroke": 2.5, "radius": 225, "opacity": 0.8,
     "color": "#72fff2", "end_color": "#eb6638", "motion": "orbit"}
  ]
}
```

```sh
tessera validate sticker.tessera
tessera frame sticker.tessera sticker.png --time 0.25 --samples 2
tessera render sticker.tessera frames --samples 2
```

Check the PNG over a checkerboard, a white background and a black background. Semi-transparent edges should keep their original hue. A viewer with a black canvas may hide the difference between black and transparent pixels.

To send an RGBA sequence directly to FFmpeg, use a binary pipe in a shell that preserves bytes. Supply the actual output size and frame rate to the reader. This example uses a lossless FFV1 stream with alpha.

```sh
tessera render sticker.tessera - --rgba | ffmpeg -f rawvideo -pixel_format rgba -video_size 640x640 -framerate 30 -i pipe:0 -c:v ffv1 -pix_fmt bgra sticker.mkv
```

## Reuse the pixels

The [Blood SDK](blood.md) returns tightly packed, top-down bytes. After a successful `draw` or `draw_frame`, `renderer.channels()` reports 3 or 4 and `tessera.native.pixels(renderer)` borrows the image until the next draw. Both PNG and raw RGBA8 use straight alpha. A half-visible red pixel is approximately `[255, 0, 0, 128]`. Multiply color by coverage exactly once when compositing.

- Normal, multiply, screen and additive strokes accumulate coverage by source-over. The uncovered portion of a multiply stroke keeps its own color. Additive channels saturate at the maximum representable straight color.
- A mask restores the previous color and alpha in proportion to its coverage. Supersampling weights every color by the sample's alpha. These operations keep invisible colors out of the result.
- A transparent source ignores the project's background color during glow extraction. Native bloom estimates light from the rendered image. GPU per-layer emission can look different.
- [Film transitions](sequence-native.md) blend premultiplied RGBA8 and return straight alpha. The side bars of a fitted image are opaque black. Quantization can change very faint RGB values during a transition.

## Software host

Initialize an RGBA8 buffer to all zeros for each transparent frame. In `tm_surface` select mode 3 for straight-alpha output, 1 for an alpha mask or 2 for a luminance mask. Resolve a masked layer with `tm_matte_alpha`, using the same parameters as `tm_matte_mix`. Pass 4 channels and the background sentinel `0x1000000` to `tm_finish`. Opaque software surfaces keep mode 0 and `tm_matte_mix`.

For transitions call `tm_associate(ptr, byteLength, 1)` on both straight input images before `tm_edit_mix`. Call `tm_associate(ptr, byteLength, 0)` on the mixed image before presenting it as straight RGBA. Conversion happens in place. Zero-alpha RGB becomes zero. The function returns 1 on success. A zero length, a partial pixel, an image over 134,217,728 pixels or an unknown mode returns 0 without changing the bytes.

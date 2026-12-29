# Signal Mono in 3D

Choose **3D lettering** in Studio. Signal Mono is Tessera's built-in display face for titles, labels and short lines of code. The shapes come from [original outlines](../engine/type_glyphs.blood) on a 24 × 32 grid. The same Blood code produces the geometry for Studio and the native renderer. A project needs no external font file.

## Try a rotating title

Save this as `signal.tessera` and open it in Studio. Each line is centered independently. Scrub through the first three seconds to watch the edges of the letters catch the light.

```json
{
  "name": "Signal Mono",
  "width": 1280,
  "height": 720,
  "duration": 6,
  "background": "#0b121e",
  "layers": [{
    "name": "Title",
    "shape": "letters",
    "text": "TESSERA\nСИГНАЛ 01",
    "material": "satin",
    "color": "#60e8d1",
    "shine": 0.8,
    "size": 122,
    "extrusion": 0.27,
    "tracking": 0.03,
    "leading": 1.26,
    "rx": -10,
    "rz": -6,
    "keys": [
      {"field":"ry","time":0,"value":-28,"ease":"sine"},
      {"field":"ry","time":3,"value":28,"ease":"sine"},
      {"field":"ry","time":6,"value":-28,"ease":"sine"}
    ]
  }]
}
```

For a still, run `tessera frame signal.tessera title.png --time 2.5 --samples 2` with the [native CLI](platforms.md). Use `chrome` for a sharper reflection, or `wire` to see the triangulation.

## Fit the lettering

The layer's `size` sets the capital height in project pixels before projection. All three geometry controls use that height as their unit. At size 100 the default extrusion is 16 pixels deep.

| Field | Default | Range | Effect |
|---|---:|---:|---|
| `extrusion` | 0.16 | 0.01–2 | Full depth along Z, centered on the layer plane |
| `tracking` | 0 | −0.06–1 | Extra distance per character advance |
| `leading` | 1.25 | 1–3 | Distance between successive baselines |

For `c` columns on the longest line and `r` lines, the unrotated block measures `0.75 + (c − 1) × (0.90625 + tracking)` units wide and `1 + (r − 1) × leading` units tall. Divide your preferred width by the first value to estimate `size`. Leave space for rotation and perspective. Narrow punctuation still takes one column. Spaces, tabs and empty lines count toward the dimensions.

Each distinct text block forms one mesh, including front and back faces, narrow chamfers and internal walls around the openings in letters such as O, B and Я. Set the text, extrusion, tracking and leading when building it. Animate `rx`, `ry`, `rz`, `size`, `sx`, `sy` or `sz` to move or stretch the existing geometry. For animated depth, key `sz` while leaving `extrusion` fixed.

## Characters

- English A–Z, the Russian alphabet including Ё, and Є, І, Ї, Ј, Ґ and Ў. Lowercase English and supported Cyrillic letters render as capitals. Decomposed Ё and Й also work.
- Digits, all printable ASCII punctuation, curly quotes, dashes, an ellipsis, angle quotes and №. A diagonal slash distinguishes zero from O.
- Arrows ← ↑ → ↓, symbols including ° • × ± ≠ ≈ ≤ ≥ ÷ ∞ Ω Δ π µ √, currency signs ₽ € £ ¥, and © ®.

Unsupported characters appear as hollow diamonds. Use Studio's regular text layer when you need mixed case, complex scripts or a chosen system font. A tab advances to the next multiple of four columns. LF, CR and CRLF each start a new line.

## Blood and WebAssembly

In a [Blood project](blood.md), set `shape: "letters"` on a `tessera.Layer`. To get the triangles directly, call `tessera.typeface.mesh(text, depth, tracking, leading)?` in a function that declares `fails { tessera.typeface.InvalidType }`. The result is a `Vec<f32>` with eight values per vertex in `x y z nx ny nz u v` order. Three consecutive vertices form one triangle. Front faces point toward positive Z, Y points down and UV covers the whole text block.

The WebAssembly entry point is `tm_type(utf8Ptr, byteLen, depth, tracking, leading, dstPtr, dstFloatCount, metaPtr, metaFloatCount)`. Supply separate buffers. Query with zero destination floats to get the required **vertex count**. Allocate eight floats per vertex and call again. A short destination stays untouched. With five metadata floats available, successful calls write `[width, height, lines, columns, fallbacks]`. Recreate typed views after a call that grows WebAssembly memory.

Blood reports a positive `InvalidType.code`. WebAssembly returns the corresponding negative value.

| Return | Meaning |
|---|---|
| `-1` | Invalid UTF-8 |
| `-2` | Nonfinite or out-of-range parameter |
| `-3` | Limit exceeded. A block supports 16,384 UTF-8 bytes, 512 columns, 128 lines and 300,000 vertices. The exact character capacity depends on the outlines. |
| `-4` | No visible symbols. In a scene the layer draws nothing. |

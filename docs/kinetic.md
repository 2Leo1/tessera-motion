# Kinetic typography

In Studio, add **3D lettering** or **Text**, then choose **Animate text…**. Pick **Entrance**, **In and out** or **Exit** and preview the cards. Selecting a card writes editable **Progress** keys. You can still change the wording, font, camera and layer motion. Other key channels stay in place.

Use **Group by → Words** for dialogue and **Lines** for credits. **Characters** works well for short titles. Start with **Hinges** to watch the edges of [Signal Mono](type.md) catch the light as each character unfolds. For quick code or coordinates, try **Typewriter** with **Overlap** at zero.

## Make a title in four seconds

Save the following as `kinetic.tessera`. The two rows open over 1.5 seconds, hold for 1.5 seconds and close over the final second. Alternating letters approach the baseline from opposite sides. The extra leading leaves room between rows while they move.

```json
{
  "name": "Signal to noise",
  "width": 1280,
  "height": 720,
  "duration": 4,
  "background": "#080e19",
  "layers": [{
    "name": "Title",
    "shape": "letters",
    "text": "SIGNAL\nTO NOISE",
    "size": 115,
    "leading": 1.65,
    "tracking": 0.045,
    "extrusion": 0.24,
    "material": "satin",
    "color": "#72ece2",
    "shine": 0.8,
    "rx": -8,
    "ry": 9,
    "lettering": "zipper",
    "text_unit": "glyph",
    "overlap": 0.46,
    "lift": 0.82,
    "keys": [
      {"field":"typeset","time":0,   "value":0,"ease":"linear"},
      {"field":"typeset","time":1.5, "value":1,"ease":"linear"},
      {"field":"typeset","time":3,   "value":1,"ease":"linear"},
      {"field":"typeset","time":4,   "value":0,"ease":"linear"}
    ]
  }]
}
```

Open the file in Studio or render the middle of the entrance with the [native CLI](platforms.md).

```sh
tessera frame kinetic.tessera title.png --time 0.78 --samples 2
```

For a different rhythm, keep the keys and change `lettering` to `"hinge"` and `text_unit` to `"word"`. The title now unfolds in three beats. Try a short hold between the first and second words by adding two identical progress keys.

## Controls

| Studio | Project field | Default | Meaning |
|---|---|---|---|
| Entrance | `lettering` | `"none"` | Select a motion from the table below |
| Group by | `text_unit` | `"glyph"` | Animate a character, word or nonempty line as one piece |
| Progress | `typeset` | 1 | At 0 all units are hidden. At 1 the original geometry is fully visible |
| Overlap | `overlap` | 0.56 | At 0 each unit finishes before the next starts. At 1 they share the same interval |
| Travel | `lift` | 1 | From 0 to 4. Controls excursion and turn. At 0 the scale reveal remains |

You can key Progress, Overlap and Travel. Start with linear Progress keys since each entrance already has an easing curve. Run Progress backwards to undo the entrance, pause at any position or bind it to a signal. Every sample uses the same original shape. With large Travel values, leave extra room around the title, especially for Assemble and Fly through.

Choose `"letters"` for matching extruded geometry in Studio and the native renderer. Choose `"text"` in Studio for system fonts and mixed case. Studio uses a textured quad for each shaped unit of regular text. For connected scripts or complex shaping, choose whole words or lines so the browser can shape them together. Fonts available on the host affect the result.

## Motion catalog

The IDs match the low-level API. Scene files use the names.

| ID | `lettering` | Motion |
|---:|---|---|
| 0 | `none` | Keep all vertices unchanged regardless of Progress |
| 1 | `typewriter` | Reveal each unit at the midpoint of its interval. Travel has no effect |
| 2 | `rise` | Lift from below, tip into focus and settle through a small overshoot |
| 3 | `hinge` | Unfold around the bottom edge like a stage flap |
| 4 | `orbitIn` | Follow an elliptical arc in depth with a small bank |
| 5 | `scatterIn` | Assemble from different directions, depths and rotations. Launch paths repeat on every seek |
| 6 | `waveIn` | Pass a crest along the line, even with full overlap |
| 7 | `zipper` | Interleave units arriving from above and below |
| 8 | `flyIn` | Approach from the upper right, turning from an oblique angle into place |
| 9 | `rollIn` | Roll from the right. Wider groups turn less for the same travel |

For precise timing, let `N` be the number of visible units, `i` their zero-based index and `o` the overlap. In normalized Progress, each unit starts at `i × (1 − o) / N` and lasts `o + (1 − o) / N`. At zero overlap, a five-letter Typewriter hits 0.1, 0.3, 0.5, 0.7 and 0.9. At full overlap the whole phrase appears at 0.5. Studio's Typewriter preset selects zero overlap.

## Blood API

Build the source and range table once, then reuse the destination each frame. In a function declaring `fails { tessera.typeface.InvalidType }`, the following prepares a Signal Mono mesh and samples the Zipper entrance at 40 percent.

```blood
let src = tessera.typeface.mesh("SIGNAL",0.24,0.045,1.65)?
let marks = tessera.typeface.ranges("SIGNAL",0.24,0.045,1.65)?
let dst = Vec.filled<f32>(src.len(),0.0)
let ok = tessera.lettering.apply(7,0,0.4,0.46,0.82,marks,src,mut dst)
```

The first two arguments are `u32` style and unit. Unit 0 means character, 1 means word and 2 means line. The next three are `f32` progress, overlap and force, corresponding to `typeset`, `overlap` and `lift`. Supply separate buffers. Every vertex has eight floats in `x y z nx ny nz u v` order. Use finite positions, normals and UVs. One capital height is one unit in Signal Mono. Y points down and positive Z points toward the viewer.

Each visible glyph contributes five floats to the range table, in mesh order.

| Offset | Value |
|---:|---|
| 0 | Exclusive end **vertex** index. The first glyph starts at 0 and later glyphs start at the preceding end |
| 1–2 | X and Y of the cell center in mesh coordinates |
| 3 | Zero-based word index |
| 4 | Zero-based line index |

Signal Mono numbers words across the block. Column gaps and line breaks start a new word. Spaces and tabs advance the layout without consuming a motion interval. Empty lines preserve their physical spacing and line numbers. Rebuild both buffers if the text, extrusion, tracking or leading changes.

For custom geometry, keep ends strictly increasing, cover the whole mesh and keep each triangle inside one record. Line numbers must be nondecreasing. Word numbers may restart on a new line. The function checks control ranges, buffer lengths and the complete table before writing. Success returns 1. A failure returns 0 and leaves the destination unchanged. Style 0 also accepts an empty table.

A hidden group has zero-area triangles. Visible groups use uniform scale and one rotation per group. The same rotation acts on normals, and UVs stay fixed. Sampling takes linear time in vertex and glyph counts, with constant working space and no per-frame heap allocation.

## WebAssembly

After creating the original vertex stream with [tm_type](type.md), call `tm_type_ranges(utf8Ptr, byteLen, depth, tracking, leading, dstPtr, dstFloatCount)`. A short buffer returns the visible glyph count without writing. Allocate five floats per glyph and call again. Errors follow the same negative codes as `tm_type`. Recreate JavaScript typed views after a call that grows WebAssembly memory.

```js
const ok = e.tm_lettering(
  style, unit, progress, overlap, force,
  rangesPtr, glyphCount * 5,
  sourcePtr, vertexCount * 8,
  targetPtr, vertexCount * 8
)
```

Pointers are byte offsets. The three lengths count floats. Keep the original source for every call so reversing a progress curve retraces the exact path.

# Animate a pen stroke

A drawing stores the path of the pen and the pressure at each sample. You can trace the same line slowly, change the width on a beat or turn it into a surface for a renderer. The native renderer and WebAssembly both use [the same Blood tessellator](../engine/nib.blood).

## Draw a spiral in Blood

Create the [myfilm example package](blood.md#start-a-separate-project), save this as `main.blood` and run `blood run --offline`. Open `quill.tessera` in Studio. The tip follows the spiral for three seconds and retracts for three seconds. Pressure varies twice per turn.

```blood
namespace myfilm

pub fn main() -> u8 needs { std.sys.Fs, std.sys.Stdio } {
    let line: Vec<f32> = []
    for i in 0..=192u64 {
        let u = i.to_f32()/192.0
        let a = 2.65*std.f32.TAU*u
        line.push((0.08+0.8*u)*a.cos())
        line.push((0.08+0.8*u)*a.sin())
        line.push(0.65+0.35*(2.0*a).sin())
    }
    let spiral = tessera.Layer {
        shape: "sketch", color: "#ffb14b", size: 900.0, nib: 0.096,
        pointed: 0.93, cels: [tessera.Cel { strokes: [move line] }],
    }
    spiral.sweep("growth",0.0,6.0,0.0,1.0)
    let film = tessera.Project { name: "Quill", background: "#072435" }
    film.add(move spiral)
    film.save_cli("quill.tessera")
}
```

Try `nib: 0.032` for a finer line. Change `pointed` to `0.0` to keep both ends round. Add another list of triples to `strokes` to lift the pen before starting a new line.

## Get triangles directly

Use `tessera.nib.draw` when your renderer accepts a flat triangle list. Pass all strokes in drawing order. The first call measures the exact output size and the second fills the mesh.

```blood
let points: Vec<f32> = [
    -0.75,-0.5,1.0, 0.25,-0.5,1.0, 0.25,0.25,1.0, 0.75,0.25,1.0,
    -0.5,0.5,0.5,
]
let ends: Vec<u32> = [4,5]
let empty: Vec<f32> = []
let n = tessera.nib.draw(points,ends,0.25,1.0,0.0,mut empty)
let mesh = Vec.filled<f32>(8*n.to_u64(),0.0)
assert tessera.nib.draw(points,ends,0.25,1.0,0.0,mut mesh)==n
```

This draws a four-point step and a separate dot at half pressure.

| Input | Meaning |
|---|---|
| `xyp: [f32]` | 1–4,096 packed triples. X and Y range from −1 to 1 with the origin at the center and positive Y down. Pressure ranges from 0 to 1. |
| `ends: [u32]` | 1–128 strictly increasing exclusive **point** counts. The last must equal `xyp.len()/3`. |
| `width: f32` | Full diameter at pressure 1, from 0.001 to 1 drawing unit. The layer field is `nib`. A value of 0.1 on a 1,000-pixel layer paints a 50-pixel line before other transforms. |
| `growth: f32` | Fraction of cumulative travel from 0 to 1. Pen lifts contribute no distance. A tap consumes its own diameter and grows into a disk. Completely pressureless strokes take no time. |
| `taper: f32` | From 0 for blunt ends to 1 for pointed ends. The layer field is `pointed`. Explicitly closed loops and taps keep their original width. |
| `out: [f32]` | Writable float buffer. Every vertex uses eight floats in `x y z nx ny nz u v` order. Three vertices form one triangle. |

The result is the required number of **vertices**. A short buffer receives only whole vertices up to its capacity. Submit the mesh only after checking that `n * 8` floats fit. Invalid parameters, zero growth or an invisible drawing return zero. Invalid input leaves the destination unchanged.

## Keep an animation fast

For changing pressure or growth, allocate `tessera.nib.capacity(point_count, stroke_count)` **floats** once and use the first `n * 8` after each draw. Both counts are `u64`. Invalid counts return zero. Valid counts yield the bound `8 * (54 * point_count + 138 * stroke_count)`, up to 1,910,784 floats. The tessellator uses bounded stack storage and no heap allocations. Sample any frame directly, including out of order.

The WebAssembly exports use byte offsets into separate, four-byte-aligned regions of linear memory. Array lengths and capacities count elements.

```text
tm_nib_capacity(points, strokes) -> floats
tm_nib(xyp_ptr, xyp_floats, ends_ptr, stroke_count, width, growth, taper, out_ptr, out_floats) -> vertices
```

## Geometry details

The mesh lies on `z = 0` with normals along +Z and UVs at `(x + 0.5, y + 0.5)`. Centerline positions are half the input coordinates. Leave a margin of `width / 2` in drawing coordinates to keep the nib inside the unit square. UVs can extend outside [0,1] at the edge.

Consecutive samples within 0.000001 drawing units collapse to one location with the highest pressure. Return to the first point after at least three segments to close a loop. The seam keeps the larger endpoint pressure. Ordinary corners share an inner edge and a rounded outer arc. Tight hairpins and crossings can paint a location more than once. Use opaque ink if you want a uniform silhouette at overlaps.

Run `blood test nib_tests.blood nib_coverage_tests.blood` from `engine/` to check winding, pressure, tap timing, allocation bounds and native alpha coverage.

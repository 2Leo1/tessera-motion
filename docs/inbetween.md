# Interpolate two ink drawings

Give `tessera.inbetween.draw` two poses and a fraction. It returns another editable drawing of pen strokes. A line drawn tip to tail in one pose and tail to tip in another can keep its shape on the way across. The pen pressure travels with the line.

Use **automatic matching** when you draw the same elements in a different order each time. Use **pen order** if two similar shapes should trade places. In both modes the engine can reverse strokes and align closed outlines.

## Try it in Blood

In a [Blood example package](blood.md#start-a-separate-project), start with one straight brush mark. Draw its second pose backwards, bending it upward, and add an isolated dot before it. This program finds the matching stroke, keeps the corner and makes the dot emerge in place.

```blood
namespace myfilm

pub fn main() {
    let a: Vec<f32> = [-0.8,0.0,0.4, 0.8,0.0,0.8]
    let b: Vec<f32> = [0.0,-0.8,1.0, 0.8,0.0,0.8, 0.0,-0.6,1.0, -0.8,0.0,0.4]
    let points = [0.0f32;18]
    let ends = [0u32;2]
    let count = tessera.inbetween.draw(a,[2],b,[1,4],0.5,true,mut points,mut ends)
    assert count==2 && ends[0]==3 && ends[1]==4
    assert points[4]==-0.3 && points[11]==0.5

    let n = ends[count.to_u64()-1].to_u64()
    let mesh = Vec.filled<f32>(tessera.nib.capacity(n,count.to_u64()),0.0)
    let vertices = tessera.nib.draw(points[0..3*n],ends[0..count.to_u64()],
                                   0.08,1.0,0.6,mut mesh)
    assert vertices>0
}
```

Run `blood run --offline`. For animation, reuse the two output buffers and sample any fraction in any order. Feed only the written prefixes to `tessera.nib.draw`. The mesh contains eight floats per vertex.

## Input and output

```blood
pub fn draw(a: [f32], ae: [u32], b: [f32], be: [u32], mix: f32, auto: bool,
            mut points: [f32], mut ends: [u32]) -> u32
```

| Argument | Meaning |
|---|---|
| `a` and `b` | Consecutive `x, y, pressure` triples. Both coordinates are in [−1, 1], pressure in [0, 1]. Positive Y points down. |
| `ae` and `be` | Strictly increasing exclusive end offsets in points. `[1, 4]` means one tap followed by a three-point line. The final offset equals the number of triples. |
| `mix` | A finite fraction from 0 to 1. The endpoints reproduce the input arrays exactly, including their original stroke order. |
| `auto` | `true` pairs strokes using position and shape. `false` pairs them by index. |
| `points` and `ends` | Writable arrays in the same format as the inputs. Reserve `3 × min(4096, a.len()/3 + b.len()/3)` floats and `max(ae.len(), be.len())` offsets. |

Each pose accepts 1–128 strokes and up to 4,096 total points. All values must be finite. Leave a tap as one point. To close a line, repeat its first point after at least two other vertices. Consecutive points within 0.000001 share the strongest pressure.

The return value is the stroke count. The last written offset gives the point count. Invalid input or insufficient space returns zero and leaves both outputs unchanged. The WebAssembly export `tm_inbetween` takes the same arguments with `auto` encoded as 0 or 1. Supply each slice as a byte address followed by an element count. Keep the output buffers disjoint from one another and the inputs.

## What happens between poses

1. Automatic matching minimizes the sum of pair costs across the two poses. A length-weighted center, bounds, path length, direction-independent chord, bend, average pressure and the distinction between loops, open lines and dots all inform the cost.
2. The engine compares samples at equal fractions of each line's length. Closed loops can change their starting point, even when the new seam falls inside an edge. On ordinary loops the winding is preserved.
3. Corners from both drawings contribute samples. If the combined drawing exceeds 4,096 points, the engine removes the least significant points first. It measures position and pressure error in **both** poses, so the retained corners stay consistent through the interval.
4. A mark with no partner shrinks toward its own center and loses pressure, or grows out of that center in the other direction.

In-between strokes follow the first pose's order, with new strokes appended in the second pose's order. If a simultaneous reveal must keep a precise pen sequence at a cut, draw corresponding strokes in the same order and direction and use pen-order matching. For crossings or major changes in silhouette, adding a middle pose gives you direct control over the trajectory.

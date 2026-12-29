# Align artwork on the canvas

A disc starts 38 pixels left of center and 12 pixels below it. A drag of 36 pixels right and 11 up leaves a two-pixel gap on X and a one-pixel gap on Y. Both fit a three-pixel tolerance, so the disc lands exactly in the middle.

```blood
test "drag a disc near the canvas center" {
    let p = tessera.initial(tessera.Layer { shape:"disc", x:-38.0, y:12.0, size:20.0 })
    let m = Vec.filled<f32>(16,0.0)
    let box = Vec.filled<f32>(4,0.0)
    let guides: Vec<f32> = [-960.0,-540.0,960.0,540.0]
    let out = Vec.filled<f32>(8,0.0)
    assert tessera.sample(p,[],mut m)==1
    assert tessera.bounds.measure(p,m,[],[],0.0,mut box)==1
    assert tessera.bounds.snap(box,guides,36.0,-11.0,3.0,3,mut out)==3
    assert out[0]==38.0 && out[1]== -12.0
}
```

This [Blood test](../engine/bounds_tests.blood) uses one guide rectangle for a 1920 × 1080 canvas. Append one rectangle per neighboring object to align against its center and edges too. The canvas origin is its center, with X increasing right and Y increasing down.

## During a drag

1. Sample the selected layer and its neighbors at the same time. Apply parents, camera, lettering and sprite aspect once, as in the draw pass. Include links if the selection should extend to their endpoints. Measure each layer before the next sample reuses its buffers.
2. Keep the original selection box. Exclude the selection from the guide list. Put the canvas first to favor it in a tie. Give each pointer move the full displacement since pointer down. This lets a slow drag pull free of a guide.
3. Convert the displacement and tolerance to project pixels. For a canvas displayed at 50% scale, five CSS pixels give a tolerance of ten project pixels. Pan and canvas offsets cancel out of the displacement.
4. Use the returned offsets to move the layer from its original position. For a camera or rotated parent, `tm_grab` gives two local XYZ vectors per logical pixel at the grabbed depth. Multiply the first by the returned X offset, the second by Y and add both to the original XYZ. With strong depth variation, remeasure the new pose to draw the actual handles.

## Measure a projected layer

```text
tm_bounds(values, WIDTH, instances, 16 * copies, mesh, 8 * vertices,
          links, 16 * segments, lens, out, 4)
```

Blood calls `tessera.bounds.measure` with slices. In WebAssembly each buffer is a pointer followed by its length in `f32` elements. Use separate input and output buffers. Pass the sampled values and instances after `tm_view` when a camera applies. The mesh contains unindexed triangles in local space. Use the current deformed vertices for animated type and 3D lettering. Each link holds two `[x, y, z, width]` endpoints and two RGBA colors. Empty slices are valid for unused geometry.

Set `lens` to `1.6 * max(width, height)` for perspective or zero for orthographic projection. The result is `[left, top, right, bottom]` in project pixels. Coordinates can extend outside the canvas, so the box stays the same size when an object moves across a frame edge.

| Result | Meaning |
|---|---|
| 0 | Empty, fully hidden, invalid input or insufficient output space. A buffer with room for four values is cleared. |
| 1 | Projected geometry, including the near-plane intersections where `1 - z / lens = 0.001`. |
| 2 | Conservative mesh bounds. The projected box can include extra space around a tilted or irregular mesh. |

Discs, rings and rounded corners use analytic tangents. Sprites include the full fitted quad with transparent padding. Hidden copies and fully faded links below 0.001 alpha, zero-width links and collapsed glyph triangles contribute no handles. Zero-size copies can still have visible connecting lines. Measure only enabled artwork for the current exposure. The bounds precede masks, texture alpha, shading, antialiasing, trails, post effects and occlusion by other layers.

The call accepts up to 65,536 copies, 131,072 links and 300,000 mesh vertices. If drawable copies times mesh vertices exceeds 300,000, it finds one local bounding box and projects its corners and clipped edges for each copy. Both operations reuse the caller's buffers with no heap allocation.

## Find guides

```text
tm_snap(box, 4, targets, 4 * count, dx, dy, tolerance, axes, out, 8)
```

Blood calls `tessera.bounds.snap`. Supply up to 1,024 ordered target rectangles, including the canvas. Invalid rectangles are skipped. The input `axes` and return value are bit masks. Bit 1 enables or reports X, bit 2 enables or reports Y. Use `3` for both.

Each axis independently chooses the closest match within the inclusive tolerance. Earlier targets win ties. Within a target, the order is center to center, minimum to minimum, maximum to maximum, minimum to maximum and maximum to minimum. The last two place objects side by side.

| Output indices | X and Y values | Without a match |
|---|---|---|
| 0, 1 | Total corrected displacement from pointer down | Original finite displacement |
| 2, 3 | Guide position in project pixels | 0 |
| 4, 5 | Zero-based target index | −1 |
| 6, 7 | Moving anchor, 0 minimum, 1 center, 2 maximum | −1 |

Use the returned bits to decide which guide lines to draw. A guide at zero is the canvas center.

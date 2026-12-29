# Motion pins in Blood

Place a hold at a bird's shoulder, then draw a short arrow at the elbow and a longer arrow at the wingtip. Give the tip a slightly later phase. As the wing rises, the elbow leads and the feathers follow. The same picture can flex out of plane with a small positive depth.

```blood
test "animate a wing with a fixed shoulder" {
    let pins: Vec<f32> = [
        0.43,0.46, 0.0,0.0, 0.20,0.0,0.0,
        0.55,0.32, -0.01,-0.04, 0.36,0.03,0.01,
        0.74,0.23, -0.02,-0.07, 0.43,-0.02,0.02,
    ]
    let d = tessera.warp.detail(1)
    let sheet = Vec.filled<f32>(48*d.to_u64()*d.to_u64(),0.0)
    let count = tessera.warp.mesh(pins,16.0/9.0,0.25,1.0,0,d,mut sheet)
    assert count==6*d*d
}
```

This [runnable test](../engine/warp_tests.blood) samples one quarter of a cycle. For playback, keep the same `sheet` and sample it again with the current time in turns. Multiple copies of the picture can use the same vertices. See [Animate in Blood](blood.md) to start a local project.

## Set up the pins

Each arrow occupies seven consecutive `f32` values. The kernel accepts 1 to 64 arrows.

| Value | Meaning | Range |
|---|---|---|
| `u`, `v` | Start position from the top left, in fractions of width and height | 0 to 1 |
| `du`, `dv` | Horizontal and vertical travel in fractions of width and height | −1 to 1 |
| `radius` | Influence radius as a fraction of image height | 0.01 to 2 |
| `phase` | Offset in turns. A negative value delays this arrow. | −10 to 10 |
| `dz` | Travel toward the viewer in fractions of image height | −1 to 1 |

A zero vector in all three directions holds the picture in place. Nearby arrows blend smoothly. A pin takes its exact target where the grid samples its center. A hold wins if two pins occupy exactly the same point. Otherwise the last arrow at that point wins.

Start with a radius four or five times the intended travel in pixels. If a patch folds, shorten the arrow or move opposing pins farther apart. Large displacements can deliberately turn triangles over. The kernel preserves the requested motion.

## Choose a motion

The local clock is `turns + phase`. Use `turns = elapsedSeconds / periodSeconds` or sample the layer clock as `progress * warp_rate + warp_phase`. Strength `amount` is the layer's `warp_mix` from −2 to 2.

| Number | Layer mode | Motion at the pin |
|---|---|---|
| 0 | `sine` | Rest, tip, rest, opposite tip, rest in one cycle. |
| 1 | `swing` | Rest to tip and back, easing at both ends. |
| 2 | `orbit` | Clockwise circle starting at the tip. Depth follows a cosine. |
| 3 | `manual` | Position comes directly from strength. Time and phase have no effect. |
| 4 | `ripple` | Sine at the center. A wave travels outward with a delay of one turn at the radius. |

The default keeps all four borders in place, including arrows exactly on an edge. Use it for photos. For a transparent cutout, set `warp_free` or add 8 to the mode number in `mesh`. This allows edges and corners to move. The strength scales displacement linearly, so a manual pose can be keyed through zero and reversed.

## Draw the sheet

Use `tessera.warp.detail(count)` for an automatic grid or pass 2 to 96 cells per side. One copy gets 56 cells per side. The automatic setting reduces detail for large groups to aim for 200,000 transformed vertices, with a floor of 2 cells. When matching a specific pin matters, allow at least one interior column and row for each distinct interior pin coordinate.

1. Reserve `48 * detail * detail` floats once.
2. Call `tessera.warp.mesh(pins, ratio, turns, amount, mode, detail, mut sheet)`. The finite positive `ratio` is source width divided by source height.
3. Draw the returned `6 * detail * detail` vertices with the image as a texture. Each vertex is `[x, y, z, nx, ny, nz, u, v]`. A zero return signals invalid parameters or insufficient storage and leaves the destination unchanged.
4. Apply `tessera.fit_sprites(ratio, mut instances)` once to the fresh instance transforms before drawing. The rest sheet covers −0.5 to 0.5 in both axes with Y down and Z toward the viewer. The normal is local. Use the inverse transpose of the final transform for lighting.

WebAssembly exports `tm_warp_detail(count)` and `tm_warp(pinsPtr, pinFloats, ratio, turns, amount, mode, detail, dstPtr, dstFloats)`. Lengths count floats. Use separate input and output buffers.

## Sampling and performance

Rows and columns pass through pin centers when the available detail permits. Small influence disks can receive extra samples at half and full radius. Where pins outnumber rows or columns, well-separated coordinates get priority. Read the stored UVs when placing a tool on a deformed sheet. Grid spacing can vary across the image.

For squared normalized distance `q < 1`, a lone arrow's response away from the border is `F = (1 - q)³ (1 + q)`. Overlaps blend with weights `F / (1 - F)` and one unit of rest weight. At the outer edge the response and its first two derivatives vanish. The kernel differentiates this blend for smooth normals and computes each grid point once. It retains one row of vertices on the stack and makes no heap allocations per frame.

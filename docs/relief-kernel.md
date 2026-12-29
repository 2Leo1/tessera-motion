# Extrude SVG contours in Blood

Use `tessera.relief.extrude` to turn a flat outline into a triangle mesh with two caps and outward-facing walls. The kernel accepts the normalized positions from [the SVG path parser](paths.md). It works in memory and needs no external geometry library.

## Make a frame with a hole

This example fits a [Blood example package](blood.md#start-a-separate-project) named `myfilm`. Both rectangles are drawn in the same direction. Even-odd fill cuts the smaller one out of the larger one. A third outline inside the hole would make a solid island.

```blood
namespace myfilm

pub fn main() fails { tessera.svg.InvalidPath } {
    let path = "M0 0 H100 V100 H0 Z M25 25 H75 V75 H25 Z"
    let d = tessera.svg.parse(path,0.0)?
    let ends: Vec<u32> = []
    for c in d.contours { ends.push(c.first+c.count) }

    let empty: Vec<f32> = []
    let n = tessera.relief.extrude(d.xyz,ends,0.25,mut empty)
    assert n>0
    let mesh = Vec.filled<f32>(8*n.to_u64(),0.0)
    assert tessera.relief.extrude(d.xyz,ends,0.25,mut mesh)==n
    assert mesh.len()/24==32
}
```

Pass all matching contours to a single call. Extruding each loop separately would fill every hole. All contours close automatically, including open SVG subpaths. Use a tube for a line that should keep its stroke width.

## Inputs and result

| Argument | Contract |
|---|---|
| `xyz: [f32]` | Packed `[x, y, z]` triples. X and Y must be finite and within [−1, 1]. The kernel ignores Z. |
| `ends: [u32]` | Strictly increasing, exclusive end indices in **vertices**. The first is positive and the last equals `xyz.len()/3`. For two explicitly closed four-corner boxes, use `[5, 10]` because each includes its starting point again. |
| `depth: f32` | Full thickness from 0.001 through 2, centered on Z = 0. |
| `out: [f32]` | An empty slice requests the vertex count. A nonempty slice needs at least eight floats per vertex. Extra space is untouched. |

Successful calls return a positive `i32` vertex count divisible by three. Each triangle occupies 24 floats. Each vertex contains `[x, y, z, nx, ny, nz, u, v]`. X points right, Y down, and positive Z toward the viewer. The directed geometric cross product agrees with the unit normal on each face. Z is either `depth/2` or `-depth/2`.

The front and back caps share the same top-left UV convention, `u = (x + 1)/2` and `v = (y + 1)/2`. On a wall, U increases along its dominant directed axis. V runs from zero on the front to one on the back. A position can have several normals or UVs, so keep the attributes separate when indexing the mesh. Studio's `T.toOBJ` handles the Y reflection, winding reversal and V conversion for OBJ.

## WebAssembly

```js
const n = e.tm_relief(xyzPtr, xyzFloatCount, endsPtr, contourCount, depth, 0, 0)
if (n < 0) throw new RangeError(String(n))
const bytes = n * 8 * 4
const outPtr = e.blood_alloc(bytes, 16) >>> 0
try {
  const count = e.tm_relief(xyzPtr, xyzFloatCount, endsPtr, contourCount, depth, outPtr, n * 8)
  if (count !== n) throw new RangeError(String(count))
  const mesh = new Float32Array(e.memory.buffer, outPtr, count * 8).slice()
  // Hand the owned copy to the renderer or OBJ exporter here.
} finally {
  e.blood_free(outPtr, bytes)
}
```

The WebAssembly pointers are byte offsets. Both buffer lengths are in float32 elements and `contourCount` is the number of uint32 entries. Supply distinct, live buffers and rebuild JavaScript typed views after either call because WebAssembly memory may grow. For an animation, build the mesh once and reuse it while changing the layer transform.

## Fill, precision and limits

Repeated endpoints, zero-length steps, and subpaths without appreciable width add no volume. The fill toggles every time a ray crosses a contour. Coincident sections cancel in pairs. Overlapping shapes therefore leave their shared area empty. For a union, combine the paths in the source artwork first.

The kernel splits at crossings, pairs the boundaries in each horizontal band, and shares the same seam vertices between neighboring faces. Horizontal walls appear only where coverage changes. Extra points on a straight wall can be removed while all incident triangles retain their orientation. Short, bounded passes improve the diagonals inside the caps. At a point contact or self-crossing, separate filled regions can touch along one vertical edge. Such a mesh can render correctly while being non-manifold at that edge.

XY coordinates use a binary grid with spacing `2⁻²³` in normalized units. Opposite half-step coordinates round symmetrically. Detail below that precision can collapse. The working limits apply to input and intermediate geometry, including the unsimplified mesh. Each call checks capacity and geometry before writing to `out`. Negative results leave the entire destination untouched.

| Return | Meaning and recovery |
|---|---|
| `-1` | Malformed triples or end indices. Rebuild `ends` from `first + count` for each contour. |
| `-2` | X or Y is nonfinite or outside [−1, 1]. Normalize the whole drawing together. |
| `-3` | Invalid thickness. Choose a finite value between 0.001 and 2. |
| `-4` | No filled area remains. Check for lines, empty shapes or duplicate loops. |
| `-5` | Complexity limit reached. The limits are 8,192 input vertices, 4,096 contours, 100,000 working triangles, 16,384 proper crossing pairs, 12 million candidate edge pairs and 2.5 million active-edge visits. Increase the SVG flattening tolerance or separate independent objects. |
| `-6` | Nonempty output buffer too short. Query again and reserve `8 * n` floats. |
| `-7` | Crossings or slivers are too close to resolve reliably. Separate nearly coincident edges or simplify the artwork before export. |

Run `blood test relief_tests.blood` from `engine/` to check normals, UVs, volume, exact joins, crossing paths, random contours, invalid data and the rendered alpha mask.

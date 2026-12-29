# Time brush in Blood

A brush stroke gives each copy its own start time and direction. For a wave of dominoes, draw a path through their centers and choose `turn`. Animate `trace_span` to change the travel time of the wave. Animate `trace_length` to change how long each domino takes to turn over and return.

## A four-copy example

Save this project as `wave.tessera`. At 0.25 seconds the leftmost tile starts moving upward. The second follows at 0.65 seconds. The third stays put, and the last moves down at 1.45 seconds. The connecting line follows the tiles.

```json
{
  "width": 640, "height": 360, "duration": 3, "fps": 60,
  "background": "#081421",
  "layers": [{
    "id": "wave", "shape": "rect", "layout": "line", "count": 4,
    "radius": 195, "size": 37, "sy": 1.5, "color": "#ffd075",
    "end_color": "#28bfba", "links": "chain", "stroke": 2,
    "trace_mode": "spring", "trace_start": 0.25, "trace_span": 1.2,
    "trace_length": 0.7, "trace_lift": 64, "trace_mix": 1,
    "trace": [0,0,-1, 0.33333334,0,-1, -1,0,0, 1,0,1]
  }]
}
```

```sh
tessera frame wave.tessera wave.png --time 0.776 --samples 2
tessera render wave.tessera frames --jobs 4
```

## Stroke data and clocks

Each triple in `layer.trace` belongs to the copy at that zero-based index. Its fields are `[fraction, directionX, directionY]`. A fraction from 0 to 1 places the trigger along the recorded time axis. `[-1,0,0]` leaves that copy unchanged. Directions use camera-plane coordinates with +X right and +Y down. The kernel normalizes the tangent and uses straight up for a zero vector. Supply finite components between −1 and 1.

Use complete triples, up to 65,536. An empty trace has no effect. If the animated layer has more copies than the trace, additional copies retain their original poses. If the count shrinks, unused triples remain available for later frames.

The trigger time of each marked copy is `trace_start + trace_span × fraction` in seconds from the beginning of the source project. The layer's own in-point does not shift this clock. A reversed clip samples the gesture backwards. Motion trails evaluate it at each historical exposure.

| Control | Range | Default | Effect |
| --- | --- | --- | --- |
| `trace_start` | 0–3,600 s | 0 | Start of the stroke |
| `trace_span` | 0–3,600 s | 1.5 | Time from first to last trigger. Zero starts every marked copy together |
| `trace_length` | 0.01–60 s | 0.7 | Duration of one response |
| `trace_lift` | −8,192 to 8,192 logical pixels | 64 | Signed travel or elevation, depending on the mode |
| `trace_mix` | 0–1 | 1 | Strength. Zero leaves the entire batch untouched |

With `trace_loop` enabled, transient responses wrap at the source project's duration. The end of a stroke can wrap through frame zero. When the response is longer than the project, one complete response fits into a single loop. `arrive` and `leave` keep their endpoint visibility even when looping is enabled.

## Six responses

| Mode ID | Name | Motion |
| --- | --- | --- |
| 0 | `spring` | A short pull along the stroke, followed by damped recoil. The silhouette stretches along the tangent and contracts across it. |
| 1 | `arrive` | Each copy approaches from behind its mark, overshoots, then settles. Full strength hides it until its trigger. |
| 2 | `leave` | The copy winds up and departs along the tangent. At full strength the copy and incident line endpoints disappear at the end. |
| 3 | `turn` | The basis hinges into depth about an axis perpendicular to the stroke, turns up to 180 degrees and swings back. |
| 4 | `scatter` | A fast burst fans copies outward at different depths and spins. A slower return reassembles them. The layer seed and copy index determine each flight. |
| 5 | `glint` | A bright edge stretches the silhouette briefly and recedes. Original alpha is preserved. |

## Direct API

`tessera.trace.apply(time, duration, looping, p, path, mut instances)` consumes absolute `f64` seconds, source duration in `f64` seconds, a `u32` loop flag (0 or 1), a sampled `f32` channel array of at least `tessera.WIDTH` entries, the stored triples, and the active instance slice. Use `tessera.initial(layer)` for constant channels or `tessera.animate` for keyframes and signals. The mode is the value of `p[tessera.P_TRACE_MODE]`.

Apply the brush after parenting, contact and camera transforms, before sprite fitting and link generation. The parent poses used to position children remain unchanged. Each row of 16 floats contains the existing three transform rows and RGBA. Only the active instance slice is modified. Use freshly sampled instances for every call. The return value counts all instances, including untouched copies. An invalid batch or malformed active trace returns zero.

WebAssembly exports `tm_trace(time, duration, looping, pPtr, pLen, pathPtr, pathLen, instancesPtr, instancesLen)`. Pointers are byte addresses. Lengths count `f32` elements. Use `instancesLen = 16 × activeCount`. The kernel allocates no heap memory. The native renderer charges four bytes per stored float to its shared scene budget, with no second stroke buffer per worker.

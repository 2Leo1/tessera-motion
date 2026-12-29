# Simulation lab

Choose a simulation on a layer, then change the shapes, material and connections that draw its particles. The same trajectory can carry a small label, a glowing line or a row of 3D objects. Scrubbing, reversing and rendering frames out of order all sample a fixed set of positions.

## Hang a sheet of light

Save the following as `cloth.tessera`. The top corners hold a 12 × 12 grid. Wind lifts the lower edge through depth. A ring attached to the last point lets you follow the same corner through each fold.

```json
{
  "name": "Wind study",
  "width": 960, "height": 720, "duration": 4,
  "background": "#080e19", "bloom": 0.58,
  "layers": [
    {
      "id": "silk", "name": "Woven field",
      "simulation": "cloth", "count": 144, "seed": 1,
      "shape": "disc", "size": 6, "radius": 314,
      "links": "grid", "stroke": 1.5,
      "rx": -12, "ry": 22, "rz": -8,
      "color": "#50e4ea", "end_color": "#ffaf63"
    },
    {
      "name": "Hem marker", "parent": "silk", "pin": 143,
      "shape": "ring", "size": 27, "stroke": 2, "color": "#ffeeab"
    }
  ]
}
```

Open the file in Studio or render the fold with the [native CLI](platforms.md).

```sh
tessera frame cloth.tessera wind.png --time 1.7 --samples 2
```

Try `"seed": 7` to change the gusts. For a wider view, reduce `radius`. Keep the marker attached using `parent` and `pin` so it follows every change automatically.

## Six starting points

Use the names in project files. IDs are for the low-level API.

| ID | `simulation` | Start with | What to watch |
|---:|---|---|---|
| 1 | `marbles` | 64 discs, radius 300, size 36 | A staggered curtain falls into a box. Two waves sweep the floor in opposite directions and throw the balls back up |
| 2 | `billiards` | 16 discs, radius 300, size 66 | Body 0 breaks a triangular rack. Change the seed to move the impact off center |
| 3 | `cloth` | 144 points, `"links": "grid"` | Follow the gust from one side to the other. Turn the layer about Y to see the hem lift toward the camera |
| 4 | `string` | 80 points, `"links": "chain"` | A pluck gives way to four taps. Their transverse waves pass through one another between the two supports |
| 5 | `school` | 100 small shapes, 4 echoes, shutter 0.08 | The current divides into two streams that merge in the turn. Neighbors match velocity and avoid crowding |
| 6 | `gravity` | 144 points, 7 echoes, shutter 0.14 | Three spiral arms wind at different speeds. A passing companion bends their orbits. With four or more bodies, pin a marker to body 0 to track the companion |

For a complete billiard triangle, include the cue in the count. Try 7, 11, 16, 22, 29 or 46. The suggested sizes assume unscaled circular geometry with equal X and Y dimensions. Set `size` to `radius × diameter` to keep contacts aligned. Reducing the visible size adds air between particles. Larger shapes can overlap.

Cloth uses `ceil(sqrt(count))` columns in row-major order. Non-square counts can leave a short final row. At three bodies or more the upper corners stay pinned. The string pins its first and last samples. At counts 1 and 2, both simulations use off-mesh supports so the visible points can still move.

## Timing, blending and density

| Field | Default | Meaning |
|---|---|---|
| `simulation` | `"none"` | Select one of the six runs above |
| `lab_auto` | `true` | Play the entire run over the layer's active interval |
| `lab_time` | 0 | Manual position from 0 to 1 when `lab_auto` is false |
| `lab_mix` | 1 | Influence from 0 for the original layout to 1 for the simulated positions |

Each run spans four seconds of simulated time. With automatic playback, an eight-second layer plays at half speed. For manual control, add the following fields to the **Woven field** layer in the example. It reaches the three-second pose in 1.5 seconds, holds it for a second and returns to the start.

```json
{
  "lab_auto": false,
  "keys": [
    {"field":"lab_time","time":0,   "value":0,   "ease":"linear"},
    {"field":"lab_time","time":1.5, "value":0.75,"ease":"linear"},
    {"field":"lab_time","time":2.5, "value":0.75,"ease":"linear"},
    {"field":"lab_time","time":4,   "value":0,   "ease":"linear"}
  ]
}
```

For a seamless return, use `"sine"` easing on the moving intervals. A direct jump from 1 to 0 usually shows a cut. You can also key `lab_mix` to release a drawn layout into the simulation. The engine blends positions before applying the layer's motion, [modifier stack](modifiers.md), path and transforms.

The base layer count supplies up to 256 simulated bodies. If an animated or larger copy count differs from the baked count, playback linearly resamples the particle indices. This is useful for a dense string. For hard contacts and grid connections, keep the visible count equal to the solver count.

These are stylized physical models. The two ball scenes solve equal-mass contacts in a square with finite substeps. Small residual intersections can occur, especially between cached frames. The cloth uses distance constraints and omits self-collision. The string uses up to 12 damped modes. School combines neighbor forces with a guiding current. Gravity uses a softened central field and a prescribed companion. Its tracers do not attract one another. Each layer has its own physics. Post-animation offsets, larger display geometry and other layers do not change the collisions.

## Blood and WebAssembly

Cache by simulation ID, base count and seed. Build once when those inputs change, then reuse the buffer across views and seeks. Sampling the cache requires no integration.

```blood
let query: Vec<f32> = []
let needed = tessera.lab.bake(3,144,1,mut query)
let cache = Vec.filled<f32>(needed.to_u64(),0.0)
let written = tessera.lab.bake(3,144,1,mut cache)
```

`tessera.lab.bake(style, count, seed, mut dst)` takes three `u32` controls and an `[f32]` destination. It returns 0 for invalid styles or counts. For styles 1–6 and counts 1–256, a short buffer returns the required **float count** without writing. A sufficient buffer receives that many values. Extra storage stays untouched.

The cache holds 241 samples at 60 Hz including both endpoints. Each frame stores all bodies in index order. The XYZ triple for frame `f` and body `i` starts at `3 × (f × count + i)`. Y points down, Z toward the viewer. Coordinates lie within the normalized scene box. One 256-body cache takes 185,088 floats or 740,352 bytes.

Use `tessera.playback(params, path, path2, mods, cache, pin, follow_one, mut dst)` to sample full instances or one attachment. Pass the resulting instance data to `tessera.connect` for line segments. To sample a position directly, interpolate between the two neighboring frames at `240 × lab_time`. The last sample is frame 240.

WebAssembly exports `tm_bake(style, count, seed, dstPtr, dstFloatCount)` and `tm_diameter(style, count)`. Pointers are byte offsets. Recreate JavaScript typed views after a call that grows WebAssembly memory. The native equivalent `tessera.lab.diameter(style, count)` returns a normalized `f32` diameter for the two ball simulations and zero otherwise.

## Preparation cost

These measurements cover one complete four-second bake, excluding scene preparation outside the solver, playback and rendering. Values are median milliseconds over 11 calls after two warmups, with seed 1 and a reusable output buffer. The isolated Blood module ran on an Apple M1 Pro in native mode with `--opt 3` and WebAssembly with `--opt s` in Node.js. Hardware and system load affect timings.

| Simulation | Native 64 | Native 256 | WebAssembly 64 | WebAssembly 256 |
|---|---:|---:|---:|---:|
| Marbles | 2.02 | 17.12 | 2.38 | 19.96 |
| Billiards | 1.03 | 6.78 | 1.21 | 7.52 |
| Cloth | 4.61 | 45.20 | 5.28 | 49.20 |
| String | 0.32 | 0.69 | 0.39 | 0.85 |
| School | 1.21 | 22.07 | 1.56 | 28.61 |
| Gravity | 0.16 | 0.58 | 0.24 | 1.05 |

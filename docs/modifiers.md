# Motion stack

Select a layer, open **Motion stack** and choose **Add motion effect**. Start with a grid of 625 discs, radius 330 and size 8. Add **Bend**, set **Amount** to 0.6, then add **Flow** at 0.35. Drag the playhead. Use **Apply earlier** on Flow and compare the edge of the grid. Each effect takes the position left by the row above it. Toggle a row off to compare the two versions without losing its settings.

The stack works on the centers and orientations of the layer's copies. Use a group of small shapes, a sampled path or a text point cloud for flexible surfaces. A single rectangle keeps its original mesh. Every row receives the result of the base motion, before path travel, layer rotation, stretch, world placement and parent attachment.

## A ready-to-open example

Save this text as `fold.tessera` and open it in Studio. The sheet bends into a shallow arc. Flow curls its edges and a moving band lifts the surface. The fixed layer angle reveals the depth of the folds.

```json
{
  "version": 1,
  "name": "Folding current",
  "duration": 6,
  "background": "#07151d",
  "layers": [{
    "name": "Sheet",
    "shape": "disc",
    "layout": "grid",
    "count": 625,
    "size": 8,
    "radius": 330,
    "rx": -20,
    "ry": 24,
    "rz": -8,
    "color": "#42eee7",
    "end_color": "#ff9161",
    "mods": [
      {"kind": "bend", "amount": 0.6},
      {"kind": "flow", "amount": 0.35, "rate": -2, "turns": 2},
      {"kind": "wake", "amount": 0.55, "turns": 1.5, "phase": 0.2}
    ]
  }]
}
```

## Choosing an effect

| Effect | What moves | A useful first adjustment |
| --- | --- | --- |
| `flow` | Three paired sine and cosine fields carry points through a swirling volume. | Raise Turns for finer eddies. Reach controls their overall scale. |
| `tornado` | A vertical funnel winds, narrows at its base and lifts points near its core. | Put the center beside a cloud and animate slowly. |
| `attract`, `repel` | Points inside a sphere move toward or away from its center. The force vanishes smoothly at its edge. | Set Reach above 1 for a unit ring, then move X off center. |
| `follow` | Copies follow an orbiting target with a spring response. Later copies lag behind the lead. | Start with a line, Turns 5 and Spread 0.3. Negative Amount puts the target on the opposite side. |
| `bend` | A sheet curves along X in the XY plane. Each copy turns with the local tangent. | Try a text point cloud with Amount 0.35. |
| `twistX`, `twistY`, `twistZ` | Cross sections rotate about their named axis. Each slice keeps its distance from the axis. | Use Twist Z on a sphere or cube. A flat layer has only one Z slice. |
| `zigzag` | Parallel diagonal strips slide past one another in a traveling triangular wave. | Add a subtle zigzag before a bend. |
| `strobe` | A soft traveling mask attenuates opacity. Negative Amount swaps bright and dark bands. | Start at 0.25. Keep the rate low for large, high-contrast shapes. |
| `lens` | A circular lens lifts, spreads and magnifies local copies. Its distance test uses X and Y. | Try Reach 1.4 and X 0.35 on a grid. |
| `accordion` | Connected panels hinge in opposite directions and retain their length. | Tilt the layer around Y to reveal depth. |
| `shear` | Three successive axis shears slant the object while preserving volume. | Use a cube with an orthographic camera. |
| `lattice` | Points settle on a cubic grid and release. Transitions across cell boundaries are continuous. | Set Turns to 4, then put Flow first. Grid spacing equals Reach divided by Turns. |
| `wake` | A bow wave moves along X, parts both banks and raises a crest in Z. | Tilt the sheet around X to see the crest. |
| `kaleidoscope` | Angular folds rotate around a center and keep each point's radius. | Try a spiral with 5 sectors. Turns rounds to a whole sector count of at least 2. |
| `peel` | A rolling edge lifts the right side of a sheet into the XZ plane. | Try a grid, Amount 0.65 and a slight Y rotation. |

## Timing and signals

Each layer accepts up to 16 rows, including disabled ones. A minimal row such as `{"kind":"flow"}` uses the project defaults below. Studio gives new effects gentler starting values.

| Field | Default | Range and meaning |
| --- | --- | --- |
| `amount` | 1 | −4 to 4. Zero bypasses the effect unless a signal drives it. |
| `rate` | 1 | −32 to 32. Multiplies the layer clock. A negative rate runs backward. Zero freezes this clock. |
| `phase` | 0 | −32 to 32 cycles. A quarter turn is 0.25. |
| `spread` | 0 | −32 to 32 cycles of extra delay from the first to the last copy. |
| `turns` | 3 | 0.1 to 32. Adjusts wavelength, curvature, fold count or follower lag, depending on the effect. |
| `x`, `y`, `z` | 0 | −8 to 8. Local center in units of the layer radius. Positive Y points down. |
| `reach` | 1 | 0.01 to 8. Local radius or spatial scale. |
| `source` | Empty | One of `beat`, `low`, `mid`, `high`, `level`, `pointerX`, `pointerY`, `press`, `cue`. |
| `gain` | 0 | −4 to 4. The effective amount is `amount + gain × signal`. |
| `enabled` | true | A disabled row keeps its settings and leaves the incoming pose unchanged. |

For a bass-driven deformation, add `{"kind":"lens","amount":0,"source":"low","gain":0.8,"reach":1.5}` and attach [local audio](sound.md). If a signal is absent, its contribution is zero. Pointer coordinates may be negative.

Each row evaluates `layerCycle × rate + phase − copyFraction × spread` directly. The layer clock includes its own speed, phase and copy delay. To loop exactly, let the layer speed times each row's rate finish on a whole number of cycles. Check that the base motion, keys and driving signals also meet at the seam. The spring uses an analytical periodic response, so seeking to any frame requires no warmup.

## Blood and WebAssembly

In Blood, call `compile_modifiers(layer.mods)` once per edit. Pass the resulting slice to `instances` or `pin_at`. Their WebAssembly entry points are `tm_instances` and `tm_pin_at`. Both accept the modifier slice after the two path slices. The pin call then takes a zero-based copy index before its output slice.

Each enabled row occupies 12 float32 values in this order.

```text
kindId amount rate phase spread turns x y z reach sourceIndex gain
```

Use the zero-based order of `catalog.json` for `kindId`. `sourceIndex` is the absolute layer channel from `P_BEAT` through `P_CUE`, or 0 for no source. `valid_modifiers` checks the packed slice once per batch. A malformed packet yields zero instances. Direct Blood callers of `modify` should pass a compiled or validated packet. No per-copy allocation or external simulation state is needed.

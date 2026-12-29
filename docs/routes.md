# Particle morphs

Choose **Layer → Particle morph…**. Enter two words, keep **3,600** particles, choose **Direct** and drag the preview halfway through. Look for letters that share a stroke. Nearby dots can stay together while the edges move. Select **Create** to add the result as an editable layer.

For a cutout PNG choose **Image → Alpha**. **Lights** selects bright features and **Darks** selects ink on a light background. Either side can also be a 3D layout. Try a short word flowing into a torus, then turn the resulting layer on its X axis to see the particle paths in depth.

| Travel | Motion |
|---|---|
| Direct | Everyone leaves together on straight paths |
| Wave | A gentle lift travels across the source from left to right |
| Fountain | Particles near the center take off first and arc toward the viewer |
| Rain | A seeded order breaks the shape into successive drops |
| Turn | The layer spins as particles move through depth |

## Adjust the timing

**Mix** sets the position between the two silhouettes. Drag the keys closer together for a quick change. Put two equal values on either side of a pause. A return from 1 to 0 retraces the same routes. Other keyed properties, such as rotation, have their own timing.

The first shape uses `layout: "path"` and XYZ triples in `path`. A sampled destination uses `target: "path"` and `path2`. When the destination is a built-in layout, Studio can retain it by name and reorder the first shape instead. The finished layer needs no source image or font to replay its stored coordinates.

Keep the point count fixed for the same correspondence throughout a transition. Rebuild the morph when changing the particle count or either silhouette. Use matching for loose particles. A stroke or mesh with an authored point order can lose its connections if reordered.

## Browser example

With `build/tessera.js` loaded, run this inside an async function. The input masks come from browser text. The saved project contains only the generated anchors and regular animation keys.

```js
const canvas = document.querySelector('canvas')
const film = new Tessera.Engine(canvas, {layers: []})
await film.ready
const count = 3600
const mask = word => Tessera.textMask(word, 'sans-serif', 200)
const a = Tessera.ink(film.motion, mask('TESSERA'), {count, seed: 42})
const b = Tessera.ink(film.motion, mask('MOTION'), {count, seed: 1})
const project = {
  width: 960, height: 540, duration: 4, background: '#061021',
  layers: [{
    name: 'Change of state', shape: 'disc', count, size: 3, radius: 400,
    color: '#78f6df', end_color: '#ffb46c', palette: 'gradient',
    layout: 'path', path: a, target: 'path',
    path2: Tessera.pair(film.motion, a, b, 'fine'),
    keys: [
      {field: 'mix', time: 0,   value: 0, ease: 'sine'},
      {field: 'mix', time: 1.5, value: 1, ease: 'sine'},
      {field: 'mix', time: 2.5, value: 1, ease: 'sine'},
      {field: 'mix', time: 4,   value: 0, ease: 'sine'}
    ]
  }]
}
await film.open(project)
film.resize(960, 540)
film.render(0.75)
```

Call `film.render(seconds)` to seek. Save `JSON.stringify(project)` as a `.tessera` file for the [native renderer](platforms.md). Call `film.dispose()` when finished. To sample a procedural shape, replace one input with `Tessera.cloud(film.motion, 'sphere', count)`.

## Blood and WebAssembly

Match once while authoring. Inputs are flat XYZ floats, with Z zero for a planar drawing. For the layer's local space, stay within −1 to 1 on each axis. Multiply positions by the layer radius when placing them in the project.

```blood
let src: Vec<f32> = [-1.0,0.0,0.0, 1.0,0.0,0.0]
let goal: Vec<f32> = [0.8,0.3,0.0, -0.8,0.3,0.0]
let dst = Vec.filled<f32>(src.len(),0.0)
let count = tessera.routes.pair(1,src,goal,mut dst)
```

The result contains each original destination triple exactly once, in source order. The first particle in this example receives the left destination. A single destination can occur multiple times if the input already contained duplicates.

| JavaScript | Blood mode | Matching strategy |
|---|---:|---|
| `'fast'` | 0 | Recursively split both clouds on a shared axis. Exchange nearby destinations when that reduces total squared distance |
| `'fine'` (default) | 1 | Solve the minimum squared distance assignment for up to 64 points. For larger sets, refine the fast result with up to five searches around route midpoints |

Both modes compare the result with the original pairing. Crossing routes often cost more, but the metric optimizes travel distance. No collision or visibility guarantee applies, especially with large particles, arcs, delayed departures, perspective or another [motion modifier](modifiers.md).

The WebAssembly export is `tm_pair(mode, srcPtr, srcLen, targetPtr, targetLen, dstPtr, dstLen)`. Pointers are byte addresses of disjoint float32 arrays and lengths count **floats**. Return values count **points**. A short destination queries that count without writing. Invalid input returns 0 and leaves the destination untouched. The two inputs must have equal length, 1 to 65,536 triples each, with finite coordinates from −1,000,000 to 1,000,000. Reacquire JavaScript typed views after the call if WebAssembly memory grows.

Workspace grows linearly with particle count. At 65,536 points the two point buffers total 2 MiB. Fine mode adds 1 MiB for sort keys and 8 KiB for bins. The buffers are temporary and do not enter the project file. Playback interpolates the saved positions directly.

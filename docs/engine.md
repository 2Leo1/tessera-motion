# Use Tessera from Blood or a web page

Draw the same four-second dial in two hosts. The Blood program writes an editable scene and a still image. The page lets you scrub all 96 frames. Its initial view matches the still at frame 24, exactly one second in.

Use the [Developer Kit](kit.md) or [build from source](build.md). You can run either example independently.

## Blood · save a scene and a frame

Create `examples/blood/myfilm` with the [package manifest](blood.md#start-a-separate-project). Save this as `main.blood` in that folder and run `blood run --offline` there.

```blood
namespace myfilm

pub fn main() needs { std.sys.Fs } fails { tessera.native.Invalid, std.sys.IoError } {
    let dial = tessera.Project { width: 480, height: 270, duration: 4.0, fps: 24 }
    let marks = tessera.Layer {
        shape: "rect", layout: "ring", motion: "orbit", count: 96.0,
        radius: 88.0, size: 3.0, sy: 10.0, fan: 1.0,
        color: "#64f0cc", end_color: "#ff7342",
    }
    marks.sweep("twist", 0.0, 4.0, 0.0, 3.0)
    dial.add(move marks)
    dial.save("dial.tessera")?
    let renderer = tessera.native.init(move dial, tessera.native.Options {})?
    renderer.save_png("dial.png", 1.0)?
}
```

Open `dial.tessera` in Studio or inspect `dial.png`. A sweep adds three sine keys, returning to its first value at the end. Save before `move dial` because the renderer takes ownership. Running again replaces both outputs.

## Web · scrub the same scene

Put this page beside `tessera.js` and open it directly. The browser SDK embeds its shaders and WebAssembly. Drag the slider or focus it and use the arrow keys.

```html
<!doctype html>
<meta charset="utf-8">
<title>Dial</title>
<canvas width="480" height="270" style="display:block;max-width:100%;height:auto;margin-bottom:8px"></canvas>
<label>Frame <input type="range" min="0" max="95" value="24"></label>
<script src="tessera.js"></script>
<script>
  const frame = document.querySelector('input');
  const film = new Tessera.Engine(document.querySelector('canvas'), {
    width: 480, height: 270, duration: 4, fps: 24,
    layers: [{
      shape: 'rect', layout: 'ring', motion: 'orbit', count: 96,
      radius: 88, size: 3, sy: 10, fan: 1,
      color: '#64f0cc', end_color: '#ff7342',
      keys: [0, 3, 0].map((value, i) =>
        ({field: 'twist', time: 2 * i, value, ease: 'sine'}))
    }]
  });
  film.ready.then(() => {
    const draw = () => film.render(frame.valueAsNumber / film.scene.fps);
    frame.addEventListener('input', draw);
    draw();
  });
</script>
```

For a scene you already have, pass its parsed JSON as the second argument. Keep the clock in seconds, `0 ≤ time < duration`. The last visible frame here is `95 / 24`. The key at four seconds controls the approach to the loop boundary.

## Where a frame comes from

1. **Scene or edit.** A `.tessera` file is UTF-8 JSON. Version 1 stores a scene with layers in back-to-front order. Version 2 embeds scenes and cuts them into a [sequence](sequence-native.md). The [catalog](../catalog.json) supplies field names, defaults and ranges. Studio edits this data.
2. **Prepare once.** The [native renderer](../engine/native.blood) compiles tracks, assets and reusable buffers. The [web host](../studio/motion.js) packs controls, paths and tracks into WebAssembly memory. The host owns the canvas, media decoding, input and playback clock.
3. **Sample at a time.** Blood evaluates keys and signals, places the copies, applies parent and camera transforms, then builds geometry and links. Shutter samples have their own timestamps. The same kernels compile to native code and an import-free WebAssembly module. Seeking requires no replay of earlier frames.
4. **Draw and resolve.** The native CPU and the browser's software mode use Blood rasterization. The web player prefers WebGL 2 and draws the sampled geometry with [shaders](shaders.md). Pass `{software: true}` as the third argument to `Tessera.Engine` to try the fallback. Pixel coverage, fonts and effects can differ between backends. Use Studio for browser fonts, JPEG or WebP assets and custom GLSL. Use [letters](type.md) and [PNG](png.md) for portable scenes.

## API at a glance

| Task | Blood | Browser |
|---|---|---|
| Check a scene | `tessera.validate(project)` returns an empty string on success | `Tessera.project(data)` returns a normalized scene or throws |
| Open either file format | `tessera.native.open_renderer(path, options)?` | `const player = Tessera.viewer(canvas, data)`, then `await player.ready` |
| Seek a single frame | `tessera.native.draw(mut renderer, seconds)` returns a success flag | `film.render(seconds)` draws a scene. Use `await player.render(seconds)` for a sequence |
| Change a scene | Edit the project before `init` | After a scalar edit call `film.motion.patch(layer)` on the live layer. Use `await film.open(data)` to replace a scene |
| Save editable data | `project.save(path)?` | `Tessera.serialize(film.scene, true)` returns JSON text |
| Read output | `tessera.native.pixels(renderer)` borrows RGB or straight RGBA until the next draw. `tessera.native.png(renderer)` returns owned bytes | `film.resize(width, height)` sets output pixels. Inspect `film.kind` to identify the backend |

On a page with continuous playback, cancel animation callbacks before calling `film.dispose()`.

Project coordinates start at the canvas center. X grows right, Y down, Z toward the viewer. Keep the output aspect ratio equal to the project ratio. A scene supports up to 1,024 layers and 65,536 copies per layer. When working directly with `Tessera.Motion`, copy any typed views you want to keep across samples or memory growth.

See [authoring](blood.md), [native frame batches](native-parallel.md), [drawing](drawing.md), [animated ink](sketch.md), [simulations](lab.md), [transparent output](alpha.md) and [browser exports](export-api.md).

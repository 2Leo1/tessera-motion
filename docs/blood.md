# Animate in Blood

Run a short Blood program to generate an editable movie. You can also draw individual frames in memory, save PNGs or send RGB bytes to another program. The examples use the same local `tessera` package as the command line renderer.

## Make your first loop

Use the [Blood 0.0.26 SDK](https://github.com/anomalyco/blood/releases/tag/v0.0.26), its matching standard library and [native build tools](platforms.md#build-and-test-locally). Keep `blood` on your PATH. The temporary SDK installed by `platform_build.py --bootstrap` only lasts for that build.

From the repository root, run these two commands in a shell or PowerShell.

```sh
cd examples/blood/hello
blood run --offline
```

In Tessera Studio choose **Project menu → Open project…**, select `polar.tessera` from the same directory and press Play. The loop lasts six seconds. You can edit the tilt on the timeline and change the pulse with the project BPM. Save edits under a different name if you want to keep them. Running the program again replaces its output.

The entire [program](../examples/blood/hello/main.blood) is below.

```blood
namespace hello
pub fn main() -> u8 needs { std.sys.Fs, std.sys.Stdio } {
    let film = tessera.Project { name: "Polar light", duration: 6.0 }
    let silk = tessera.Layer { shape: "rect", layout: "trefoil", motion: "orbit", count: 620.0,
        radius: 372.0, size: 11.0, sx: 0.25, sy: 16.0, twist: 7.0, blend: "add",
        color: "#48e5ea", end_color: "#fc5f41", opacity: 0.6 }
    silk.sweep("ry", 0.0, film.duration, -40.0, 40.0)
    silk.bind("size", "beat", 2.0)
    film.add(move silk)
    film.save_cli("polar.tessera")
}
```

Try changing `layout` to `"rose"`, setting `twist` to `3.0` or adding `speed: -2.0` to the layer. The same 620 strips will trace a different path, change orientation or make two reverse turns per loop. Run the program again and reopen the project to see your edit.

## Start a separate project

Create `examples/blood/myfilm/` in this checkout. Add a `package.blood` with these contents.

```blood
Package {
    name: "myfilm"
    entry: "myfilm.main"
    deps: [Dep { name: "tessera" }]
}
```

Copy the program above into `main.blood` in that directory. Use `namespace myfilm` on the first line and choose a new output filename. Run `blood run --offline` there. The [workspace](../workspace.blood) picks up one directory per package under `examples/blood/`. Use a unique package name. Each program can also run from the repository root with its full entry name, for example `blood run --offline myfilm.main`. Relative outputs land in the current working directory.

## Build scenes with layers

Positions are in project pixels. The origin is the center, positive X points right, positive Y down and positive Z toward the viewer. Layer rotations use degrees. A layer can repeat a shape up to 65,536 times. `count` is an animatable float with whole-number values. The [catalog](../catalog.json) lists valid layouts, motions, shapes, controls and ranges.

| Operation | Effect |
|---|---|
| `film.add(move silk)` | Draw the layer above those already added. The project takes ownership. |
| `silk.key("rz", 1.5, 90.0, "smooth")` | Set a value at an absolute time in seconds. The ease leads to the next key. The last key wins at a tie. |
| `silk.sweep("ry", 0.0, 6.0, -40.0, 40.0)` | Add three sine-eased keys. Go from −40° to 40° by 3 s and return by 6 s. |
| `silk.bind("size", "beat", 2.0)` | Add a pulse of up to two pixels on the BPM clock. This works without an audio file. |
| `silk.point(x, y, z)` | Append one point to a `layout: "path"` layer in units of its radius. |
| `silk.target_point(x, y, z)` | Append a destination point for `target: "path"`. Animate `mix` from 0 to 1 to morph between paths. |
| `film.save_cli("film.tessera")` | Return an exit code for `main` and print the filename or an error. |
| `film.save("film.tessera")?` | Validate and write without printing. Propagate the error to the caller. |

The underlying [types](../engine/project.blood) remain available for fine control. For instance, insert the following lines before `film.add` to give the strips two vertical oscillations per layer lifetime, starting a quarter cycle ahead.

```blood
silk.bindings.push(tessera.Binding {
    field: "y", source: "sine", amount: 40.0, rate: 2.0, phase: 0.25,
})
```

A layer starts at `start` and runs up to, but excluding, `end`. The default `end: 0.0` follows the project duration. A closing key may sit exactly at the end so the last frame approaches it. The sample time itself must stay below the duration.

## Reuse a moving coordinate system

Run `blood run --offline` in [examples/blood/orrery](../examples/blood/orrery/main.blood). It saves a 12-second project and a 1600 × 900 preview at 5.5 seconds.

- `planet` builds an orbit, a planet and three moons. The orbit has an `id`. Its children use that ID as `parent` and follow copy zero by default. Change `pin` to ride a different copy.
- `corona` computes two curves in a loop and animates the blend between corresponding points.
- `dial` uses `fan: 1.0` to orient each mark along a radius. Different calls vary the spacing and lengths.
- `scene` combines these parts and returns a regular `tessera.Project`. Call `planet` again with a fresh `id` to add another system.

## Turn a scene into an edit

Run `blood run --offline` in [examples/blood/reel](../examples/blood/reel/main.blood). The example saves `reel.tessera` and `reel.png`. Open the edit in Studio to watch the coils fold into a knot, cross a prism of split colors and unwind. Try changing `"prism"` to `"iris"` in the example. Move both outputs aside before the next run.

To try a different scene from the same directory, run `blood run --offline -- ../../01-solar-silk.tessera`. The example uses up to two seconds of the scene twice, once in each direction. To append that pair of clips to an existing edit, add the path to its `.tessera` file as the second argument. The new file inherits the edit's dimensions and frame rate.

See [native sequences](sequence-native.md) for precise frame selection and transition timing.

## Render in memory

The following statements fit inside a function that declares `needs { std.sys.Fs } fails { tessera.native.Invalid, std.sys.IoError }`. Save the editable scene before moving it into the renderer. Compile once, then request frames in any order.

```blood
film.save("film.tessera")?
let renderer = tessera.native.init(move film, tessera.native.Options { samples: 2 })?
renderer.save_png("cover.png", 1.25)?
renderer.save_png("start.png", 0.0)?
```

`samples: 2` samples a 2 × 2 grid per output pixel. Use `scale: 0.5` for half-size previews. For a live host call `tessera.native.draw(mut renderer, seconds)`. When it returns `true`, `tessera.native.pixels(renderer)` exposes a borrowed frame until the next draw. Check `renderer.channels()` for the pixel format. Opaque frames use RGB8. Transparent projects and montages that need alpha use straight RGBA8. Use `tessera.native.png(renderer)` for owned, encoded bytes.

Both save methods and `save_png` atomically replace files in an existing directory. Invalid scenes and invalid frame times leave earlier output in place. To load an existing file use `let film = tessera.native.open_project("input.tessera")?`. Check `tessera.validate(film)` for an empty success string or a specific field error.

The native renderer supports [3D type](type.md), [PNG image layers and textures](png.md), OBJ meshes, mattes, [transparent output](alpha.md) and frame effects. Use Studio for system fonts, JPEG or WebP textures, shader layers and GPU glow. For video and image sequences see [export options](export-api.md).

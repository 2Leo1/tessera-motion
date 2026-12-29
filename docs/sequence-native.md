# Render a film on the CPU

Tessera's [native CLI](platforms.md) accepts standalone scenes and multi-scene edits. A `.tessera` file is UTF-8 JSON. Save the example below as `film.tessera`. It draws two scenes at 30 fps, with a circular reveal across their six shared frames.

```json
{
  "version": 2, "kind": "sequence",
  "name": "Eclipse", "width": 960, "height": 540, "fps": 30,
  "sources": [
    {"id": "sun", "project": {
      "width": 960, "height": 540, "background": "#15151b",
      "layers": [{"shape": "disc", "size": 236, "color": "#ffaf5d",
        "keys": [{"field": "x", "time": 0, "value": -210},
                 {"field": "x", "time": 1, "value": 0}]}]
    }},
    {"id": "moon", "project": {
      "width": 960, "height": 540, "background": "#cde8ed",
      "layers": [{"shape": "ring", "size": 236, "stroke": 18, "color": "#15151b",
        "keys": [{"field": "y", "time": 0, "value": 0},
                 {"field": "y", "time": 1, "value": -110}]}]
    }}
  ],
  "clips": [
    {"id": "opening", "source": "sun", "frames": 30},
    {"id": "answer", "source": "moon", "frames": 30, "overlap": 6, "transition": "iris"}
  ]
}
```

```sh
tessera validate film.tessera
tessera frame film.tessera still.png --time 0.9 --samples 2
tessera render film.tessera frames
tessera bench film.tessera --frames 54
```

The result contains 54 frames, lasting 1.8 seconds. `render` names the first PNG `frame-000000.png`. A destination of `-` streams top-down RGB24. The [film exporter](film.md) handles movie containers. When an input requires Studio, `validate` identifies the source and layer. A native render with an unsupported active source exits with status 3 before writing a partial video.

## Programmatic use

For a runnable program, see [Copper wire](blood.md#turn-a-scene-into-an-edit). The following shorter example uses the same [Blood SDK](blood.md). It references one scene twice, including two independent exposures during the transition. Each copy retains its source camera, layer masks, simulation, pointer performance and post-processing. The output ends on the original first frame.

```blood
pub fn build_reel() needs { std.sys.Fs } fails { tessera.native.Invalid, std.sys.IoError } {
    let source = tessera.Project { width:640, height:360, duration:2.0 }
    let spark = tessera.Layer { shape:"disc", size:80.0, color:"#ffb36b" }
    spark.key("x",0.0,-210.0,"sine")
    spark.key("x",2.0,210.0,"sine")
    source.add(move spark)
    let film = tessera.edit.Sequence {
        width:640, height:360, fps:60,
        sources:[tessera.edit.Source { id:"glow", project:move source }],
        clips:[
            tessera.edit.Clip { id:"away", source:"glow", frames:120 },
            tessera.edit.Clip { id:"home", source:"glow", frames:120,
                reverse:true, overlap:18, transition:"curtain" }
        ]
    }
    film.save("reel.tessera")?
    let renderer = tessera.native.init_sequence(move film,tessera.native.Options {})?
    if tessera.native.draw_frame(mut renderer,112,60) {
        std.sys.Fs.write_atomic("reveal.png",tessera.native.png(renderer))?
    }
}
```

- Call `tessera.native.parse_renderer(bytes, options)` or `open_renderer(path, options)` to compile either version of the format in one step. For editable data, use `parse` and `open_project` for a v1 scene or `parse_sequence` and `open_sequence` for a v2 film.
- `renderer.duration()` returns the computed length in seconds. `renderer.fps()` returns the edit rate. `draw_frame(mut renderer, index, fps)` takes an **absolute** output frame starting at zero. Use it when splitting a job so a held key or press at a cut is sampled on the same frame in every job.
- `draw(mut renderer, seconds)` accepts times in the half-open interval from zero to the film's end. Both drawing calls return a boolean. Invalid times preserve the previous image. `pixels(renderer)` borrows RGB bytes until the next draw. `png(renderer)` returns an encoded copy.

## Editing rules

A source holds one embedded v1 project. Each clip points to its source by unique string id. Its `frames` and optional incoming `overlap` use the **edit rate**. The first clip starts at frame zero. Every other clip begins at the preceding end minus its overlap. Overlap can be zero or at least two frames and must be shorter than each neighboring clip. A three-way overlap is invalid. The transitions are `dissolve`, `iris`, `curtain`, `push`, `prism` and `lattice`. `ease` defaults to `smooth`.

`in_frame` uses the **source rate**. `num` and `den` set the speed as a ratio. Try `1 / 2` for half speed or `0 / 1` to hold a pose. `reverse` traverses the same source interval backwards. `phase` skips edit frames before applying speed. For example, splitting a forward clip after 17 frames increments the second clip's phase by 17. This preserves fractional source positions when the edit and source rates differ.

The renderer centers each scene with its aspect ratio intact, drawing black bars where needed. A source with the same logical aspect ratio fills the output even after scaling to rounded pixel dimensions. Different aspect ratios use a fitted rectangle with dimensions rounded to the nearest pixel, with positive halves rounded up. The right or bottom bar receives an odd leftover pixel.

## Memory and output

The renderer keeps one raster surface, one depth buffer, one model cache and a workspace sized for the largest active batch. A cut needs no second image. Edits with overlaps reserve one additional RGB frame. Spatial transitions borrow a scanline of scratch memory. A repeated clip adds timing data and shares its source's compiled tracks, geometry and textures. A held pose reuses its rendered pixels while the source, local time and pointer inputs stay identical. When the held frame fades out, the renderer updates the transition against those same outgoing pixels. Neither optimization adds another frame buffer.

The native reader accepts files up to 128 MiB, 512 sources, 32,768 clips and one hour of output. It counts up to 384 MiB of structural array payloads before deserialization. The renderer budgets 512 MiB for retained scene data, including decoded images, generated type, procedural simulation samples and compiled tracks. Pixel buffers and temporary decode allocations use additional memory. Reduce `--scale` or `--samples` when rendering very large frames.

Use Studio for system fonts, JPEG or WebP textures and custom shaders. Native rendering supports [transparent output](alpha.md), [3D lettering](type.md), [PNG textures](png.md), [OBJ models](obj.md), [masks](mattes.md) and [frame effects](finish.md). GPU-specific glow may differ from CPU bloom.

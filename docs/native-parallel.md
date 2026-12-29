# Render multiple frames on the CPU

Use `--jobs 4` to work on up to four frames at once. The native renderer works without a display on macOS, Linux and Windows. Start with two or four workers for long animated scenes or PNG sequences.

```sh
tessera render film.tessera frames --jobs 4 --samples 2
tessera render film.tessera - -j 4 --start 1.5 --end 3 > film.rgb
tessera render overlay.tessera - -j 2 --rgba > overlay.rgba
```

Use a binary-safe pipe or file for raw stdout. On Windows use `cmd.exe` for these redirects. For a compressed movie, the [film exporter](film.md) streams frames directly to FFmpeg.

## Choose a worker count

`render` accepts `--jobs N` or `-j N`, from 1 to 64. The default is 1. N is the maximum number of simultaneous frames. The renderer reduces the batch size to fit the available CPUs, frame count and memory estimate. A machine with one available CPU still produces the complete export.

* Use one worker for small jobs, long holds or another process that needs the CPU. Each worker caches its own most recent exposure.
* More workers help most when drawing or PNG compression takes longer than writing the output. The slowest frame in a batch must finish before the next batch can start. Compare the elapsed time of two equal `render` ranges. The `bench` command measures single-frame drawing and excludes PNG encoding.
* Large dimensions, supersampling, mattes and overlapping clips increase working memory. Try a smaller `--scale` or `--samples` if the renderer has room for only one frame.

Tessera compiles scenes, textures, recorded performances and clip timing once. Before adding workers it estimates whether these shared data and all simultaneous frame buffers fit in 512 MiB. The estimate includes color and depth samples, resolved frames, outgoing transition images, effect scratch space, mutable geometry, cached primitive meshes and PNG buffers when requested. A valid single-frame render can exceed this estimate and still runs with one worker. Decoder temporaries, runtime overhead, OS memory and a downstream encoder are outside this calculation. Actual peak process memory also depends on the platform allocator.

## Ordering and reproducibility

Each frame is sampled at its original time in the requested interval, including fractional start times. Integer frame addresses use the output grid even when the source frame rate differs. A different worker count preserves RGB24, straight RGBA8 and PNG bytes on the same build and host. No frames are skipped to keep up with a consumer.

Workers draw and optionally compress their own frames. One writer emits the completed batch in order. Only the current batch is retained. The final batch may be shorter. PNG output starts at `frame-000000.png` for the requested range. Existing destinations are checked before drawing. The writer stops at the first I/O error, keeping earlier completed frames. Raw stdout carries only pixel bytes.

## Blood SDK

The **Crossing orbits** example in the source checkout renders 24 PNGs at 480 × 270. It prints the dimensions, channel count and actual worker limit. With Blood 0.0.26 on your PATH, start at the repository root and run these commands.

```sh
cd examples/blood/frames
blood run --offline -- orbits
```

The destination folder contains `orbit-00.png` through `orbit-23.png`. Pass a different destination after `--` to keep an earlier run. The example uses atomic replacement for existing files of the same name.

For a minimal program, create a `myfilm` package with a dependency on `tessera`. This shorter example writes twelve small PNGs. Run it in an empty working directory because `write_atomic` replaces matching filenames.

```blood
namespace myfilm

pub fn main() needs { std.sys.Fs } fails { tessera.native.Invalid, std.sys.IoError } {
    provide { std.tasks.PoolTasks } {
        let scene = tessera.Project { width:320, height:180, fps:24, duration:0.5 }
        let light = tessera.Layer { shape:"disc", size:36.0, color:"#ffbf61" }
        light.sweep("x",0.0,0.5,-120.0,120.0)
        scene.add(move light)
        let r = tessera.native.init(move scene,tessera.native.Options {})?
        let stream = tessera.native.frames(move r,0.0,0.5,24,true,4)?
        let index = 0u64
        loop {
            let n = stream.next()?
            if n == 0 { break }
            for i in 0..n {
                std.sys.Fs.write_atomic("light-$index.png",stream.bytes(i))?
                index += 1
            }
        }
    }
}
```

`tessera.native.frames(move renderer, start, end, fps, png, jobs)` takes ownership of an initialized scene or sequence. Set live pointer values before the transfer. The interval includes `start` and excludes `end`. For direct pixels choose `png=false`. The renderer uses its native three or four channels.

| Method | Result |
| --- | --- |
| `stream.jobs()` | Maximum simultaneous frames after applying the limits |
| `stream.count()` | Total frames in the requested range |
| `stream.width()`, `stream.height()`, `stream.channels()` | Output geometry and source pixel stride |
| `stream.next()?` | Render and join one batch, returning its size or zero at the end |
| `stream.bytes(i)` | Borrow frame `i` of this batch from zero, or an empty slice outside the batch |

Consume all borrowed data before the next `next()` call. The same buffers are reused without cloning the scene graph. The original `init`, `init_sequence`, `draw`, `draw_frame`, `pixels` and `png` APIs remain available without a task service. Embedders of the CLI can supply `std.tasks.PoolTasks` to `native.run_pool`. The task-free `native.run` keeps a single worker.

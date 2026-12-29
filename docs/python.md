# Tessera from Python

[По-русски](python-ru.md) · [C and C++](abi.md)

In a platform package, open the `native` folder and run `python3 tide.py` on macOS or Linux, or `python tide.py` on Windows. Use 64-bit Python 3.10 or later. Keep `tessera.py` and the matching `libtessera.dylib`, `libtessera.so` or `tessera.dll` together. No packages from pip are needed.

Open `Tide.png` to see your still. Drop `Tide.tessera` into Studio to edit it. Running the program again replaces both files in the current folder. To move the boat, change `pin=58` to `pin=110` in `tide.py`. Both sails, the mast, the pennant and the hull share a parent called `row1-0`. They will ride a different point on that wave.

## Make a loop

Save the following as `orbit.py` next to `tide.py` and run it.

```python
from tessera import Scene

scene = Scene(960, 540, duration=4, fps=30, background="#121529")
arc = scene.add("rect", layout="ring", count=144, radius=175,
                size=3, sy=18, fan=1, color="#75f8e6", end_color="#ff725d")
arc.sweep("twist", 0, 4, 0, 3)
arc.bind("radius", "sine", 22, rate=2)
scene.save("orbit.tessera")
with scene.render(samples=2) as film:
    film.save("still.png", seconds=1.5)
```

`Scene` and `Layer` behave like dictionaries. `scene.add` adds a new layer in front. `sweep` reaches its destination halfway through the interval, then returns. `bind` adds a signal to the existing value. The ring expands and contracts twice over four seconds.

`scene.save` writes editable JSON even without a native library. `scene.render` validates a snapshot and opens it in Blood. Create a new `Film` after changing the dictionary to see those changes.

## Read the pixels

Run this after `orbit.py`. A version 2 sequence with compatible scenes works here too.

```python
from tessera import Film

with Film("orbit.tessera", scale=0.5) as film:
    print(film.width, film.height, film.mode, film.duration, len(film))
    assert film.frame(36, fps=24) == film.at(1.5)
    buf = bytearray(film.nbytes)
    with open("orbit.rgb", "wb") as stream:
        for image in film.frames(fps=24, into=buf):
            stream.write(image)
```

The result is 96 raw frames at 480 × 270. A pixel occupies three bytes for RGB or four bytes for straight RGBA when transparent. Rows start at the top and have no padding. Each draw returns independent `bytes` unless you supply `into`. In that case the result is a view of the same buffer. Its contents will change on the next write. Use `bytes(image)` for a copy.

- `Film` accepts a path, dictionary or raw UTF-8 JSON bytes. `at` takes seconds in `[0, duration)`. Frame indices start at zero and `frames(start, stop)` excludes `stop`.
- Choose `fps` from 1 to 240 on output. On input, `scale` ranges from 0.1 to 4, `samples` from 1 to 4 per axis. Use `samples=2` for four samples per pixel. `detail=4` selects automatic geometry detail.
- Open a separate `Film` in each worker for parallel drawing. Calls on one film are serialized. Use `with` or call `close()` to release memory.
- A `StudioRequired` error means a feature such as browser fonts or a custom shader needs Studio.
- From the source repository, run `python3 tools/build.py --native` first. The example is in `bindings/python`. To select a different trusted library, set `TESSERA_LIBRARY` to its absolute path.

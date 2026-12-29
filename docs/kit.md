# Tessera Developer Kit

Extract the entire ZIP into a writable folder. Open **Hello.html** in a browser. The example runs from a local file on macOS, Linux and Windows. All the drawing code is local, including the Blood engine compiled to WebAssembly inside `tessera.js`. The browser chooses WebGL 2 when available and can draw this example in software.

## Try Phase loom

Drag the ribbon with a mouse or finger. **Morph** moves 1,200 strips and 180 beads between a trefoil and a rose. **Twist** rotates each strip along the curve. Use **Hue** to change both layers together. Drag the time bar to pause and inspect any point in the eight-second loop. The page starts paused when the browser requests reduced motion.

With the canvas focused, press **Space** to play or pause and use the arrow keys to turn the ribbon. Tab to a slider to use its own arrow keys. **Reset** restores the starting view. **Code** shows the scene definition in `scene.js`. The clock, input and resize handling live in `hello.js`.

**Save project** downloads `phase-loom.tessera`. Open it in Tessera Studio with **Open project**. It contains the two editable layers, the current framing, colors and shape settings. The playhead and the surrounding web page belong to the player. Studio is a separate application.

## Put a scene on your page

Copy **tessera.js** next to a new HTML file. The script defines `Tessera` globally and carries its own shaders and WebAssembly. This complete page needs no build step, local server or package manager.

```html
<!doctype html>
<meta charset="utf-8">
<title>A moving rose</title>
<canvas width="800" height="450" style="max-width:100%;height:auto"></canvas>
<script src="tessera.js"></script>
<script>
  const canvas = document.querySelector('canvas');
  const film = new Tessera.Engine(canvas, {
    width: 800, height: 450, duration: 6,
    layers: [{shape: 'rect', layout: 'rose', turns: 5, motion: 'orbit',
      count: 540, size: 2, sy: 25, twist: 3, radius: 170,
      color: '#67f5d2', end_color: '#fc7045'}]
  });
  film.ready.then(() => {
    function draw(ms) {
      film.render((ms / 1000) % film.scene.duration);
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  });
</script>
```

Project positions are in logical pixels relative to the center. Positive X points right, positive Y down and positive Z toward the viewer. `film.resize(width, height)` changes the canvas pixel buffer. Keep its aspect ratio equal to the logical frame to preserve circles. Time is in seconds from zero up to the duration. Call `film.render(1.25)` directly to seek.

After changing a numeric layer field such as `film.scene.layers[0].twist`, call `film.motion.patch(film.scene.layers[0])` and draw again. Use `await film.open(project)` to load a different project object. `Tessera.serialize(film.scene, true)` gives you editable project JSON. When removing a player, cancel its animation frame and call `film.dispose()`.

## Author a loop in Blood

The ZIP includes `workspace.blood`, the local `tessera` package in `engine`, its tests and runnable programs in `examples/blood`. The browser example needs no compiler. To run the source examples, install the Blood 0.0.26 SDK with its matching standard library and put `blood` on your PATH. Native builds need Clang 16 or later and the host linker. On Windows, use an x64 Visual C++ developer prompt with the Windows SDK, Clang and lld-link.

From the extracted folder, run the following in a terminal or PowerShell.

```sh
cd examples/blood/hello
blood run --offline
```

This writes `polar.tessera` in the current folder. Open it in Studio. In `main.blood`, try changing `layout: "trefoil"` to `layout: "rose"` and run the command again. The example replaces its output each time.

For a new program, copy the `hello` folder to `examples/blood/myfilm`. Change the package name to `myfilm` and the entry to `myfilm.main` in that copy's `package.blood`. Change the namespace and output filename in `main.blood`. The workspace discovers the new package automatically.

- `engine/project.blood` and `engine/catalog.blood` define the scene and layer types. `catalog.json` lists layouts, motions and control ranges.
- `engine/author.blood` shows how to key, bind and save layers. `engine/native.blood` draws them on the CPU.
- Try `examples/blood/orrery` for parenting, `frames` for rendering in memory, `reel` for editing, `automata` for character animation and `atelier` for 3D geometry.

Run `blood test --release` in the `engine` folder to exercise the Blood tests. To draw a frame from the first example, run these commands from the extracted root.

```sh
cd engine
blood run --offline tessera.main -- frame ../examples/blood/hello/polar.tessera cover.png --time 1.25
```

## Build the ZIP from the Tessera source tree

This section is for maintainers with the full source tree. After building the SDK, you can also open `examples/web/index.html` directly. Packaging uses Python 3.12+ and its standard library. Git, npm and browser binaries are unnecessary for packaging.

```sh
python3 tools/build.py
python3 tools/kit.py --output build/Tessera-Developer-Kit.zip
python3 tests/kit.py
```

Use a reviewed source tree. The kit includes all direct, namespaced `engine/*.blood` modules. The Studio gallery decoder lives in `engine/library/` and stays outside the kit. The standalone SDK loads its embedded engine directly. The `DEMOS` list in the packager keeps personal example packages out of the archive. The packager reads the existing `build/tessera.js` and `build/engine.wasm` and checks their contents against the browser modules, shaders and catalog. Rebuild the SDK after changing the Blood sources. The archive uses a fixed order, permissions, timestamps and line endings. Identical inputs with the same Python and zlib versions produce identical bytes.

For the full check, run `python3 tests/kit.py --complete` with the native compiler tools, Node.js and a local Playwright installation with Chromium and WebKit. It runs the extracted Blood example, opens the extracted page offline in both browsers, saves projects and renders them with the extracted native code.

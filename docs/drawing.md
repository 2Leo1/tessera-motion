# Draw in 3D

[По-русски](drawing-ru.md) · [Studio guide](studio.md)

## Make a spring

1. Choose **Scenes → Blank scene**. Press <kbd>D</kbd> or choose **Layer → Draw in 3D…**.
2. Pick **Coil** under the sketch. Drag the model on the right to look through its turns. Choose a color and material.
3. Set **Motion** to **Draw on**. Click ▶ above the model to watch the spring extend at a constant thickness.
4. Click **Add layer**. Press Space to play or pause. To change the shape, choose **3D drawing → Edit drawing…** on the layer.
5. **Save** downloads the editable project. Use **Export** for a finished animation.

## Three ways to draw

| Mode | Sketch | Result |
|---|---|---|
| Tube | One continuous stroke | A wire. Use **Close path** to join its ends. Change **Diameter** to make it thicker and **Undulation** to bend it in depth. |
| Lathe | One side of a vase from top to bottom | A surface of revolution. The distance from the amber axis defines the radius. Draw near the axis to form a narrow neck. |
| Solid | An outer silhouette and a smaller shape inside it | A plate with a hole. Click **Add contour** before each new stroke. Draw an island inside the hole to fill that part again. |

A new stroke replaces the previous one unless **Add contour** is on. The arrows above the pad undo and redo strokes. <kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> work too. Use <kbd>⌘</kbd> on Mac. Tabs retain their sketches for the lifetime of the dialog. **Cancel** leaves the scene untouched.

**Open SVG** reads geometry. Solid uses every contour. Tube and Lathe use the longest path. For a particular path choose **Layer → SVG outlines…**, select its number and click **Make 3D**. See [SVG paths](paths.md) for supported elements.

## Animate a drawing

**Turntable** rotates each copy about its local Y axis. **Breathe** stretches and squeezes. **Draw on** extends, holds and retracts the stroke. On a solid plate it changes the size of the whole object. In **3D drawing**, a speed of `1` gives one cycle over the clip. Use `−2` for two cycles in reverse. Phase offsets the starting point. Zero speed freezes the gesture at that phase. Choose **Still** for a static shape.

For manual timing, set the style to **Still** and key **Growth** on a tube or lathe. Start with `0`, move forward one second and set the second key to `1`. A solid has **Thickness ×** instead. Manual keys, bindings and modifiers continue to apply when changing style.

**Sides** controls tessellation from 3 to 32. Try 24 for a smooth curve or 6 for a faceted sculpture. If the tube folds into itself at a sharp bend, use a smaller diameter or draw a wider turn.

## Put objects in the same 3D space

By default, the upper track draws over the lower one. To make objects pass around each other, place their layers next to each other. Enable **Geometry → Shared depth** for each. You can also press <kbd>L</kbd>, check the layers and click the cube beside the filter.

- Larger camera-space Z is closer to the viewer. At an intersection a click picks the nearest selectable surface.
- Group members must all use the same camera space or all ignore the camera. An intervening layer without depth sharing breaks the group even if hidden.
- A camera, shader or masked layer also breaks the group. Connecting strokes keep their paint order. Arrange translucent layers back to front.

## What gets saved

A `.tessera` project stores the actual sketches. Reopen it to change the thickness or cut another hole. **OBJ** exports triangles, normals and UVs. The drawing table exports a full model. **Save mesh as OBJ** on the layer includes growth and mesh deformation at the current frame. The file uses local coordinates. The camera, lighting, layer pose, animation and instanced copies belong to the project.

One profile can have 320 points. A solid can have 8,192 points across all contours. Hand drawing automatically evens out the spacing. Dense intersections can exceed the geometry budget. Touching and crossing contours can produce non-manifold edges. Inspect them before 3D printing.

## Developer API

The [Blood relief kernel](relief-kernel.md) uses even-odd fill. `T.extrude(motion, contours, depth)` accepts an array of flat XYZ arrays with normalized coordinates. It returns local coordinates spanning up to `−1…1`. Studio divides all three position components by two to make the maximum outline width equal to the layer size. The layer fields are `shape:"solid"`, `contours` and `extrusion`.

`T.profileMesh(motion, options)` returns a fully drawn or partial tube or lathe. Set `shape` to `"tube"` or `"lathe"`. Pass `profile` as up to 320 XYZ triples flattened into one array. Coordinates range from `−1` to `1`. Use `profile_closed`, `pipe`, `growth`, `facets`, `ripple` and `phase` to control the mesh. With no points, the kernel supplies a procedural starter shape. Both helpers return an owned `Float32Array` with XYZ, normal XYZ and UV per vertex. Every three vertices form a triangle. `T.toOBJ(mesh)` encodes the result as an OBJ string.

`T.pick(engine,x,y,t)` compares depth inside contiguous groups with `shared_depth:true`. It returns the layer ID, zero-based instance index, world-to-editor grab basis and the instance center. The native `tessera.pick.nearest` returns the one-based instance index and actual camera-space intersection Z. A zero index indicates a miss.

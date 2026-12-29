# Give a still image motion

[По-русски](pins-ru.md) · [Studio guide](studio.md)

Open **Layer → Animate a new image…** and choose a PNG, JPEG or WebP. Try **Presets… → Crosswind**, then click the small moving picture. Press <kbd>Esc</kbd> to return to the arrows. **Apply** adds the image and its motion together, so one Undo removes both. **Cancel** discards the draft, including a new upload.

For an image already on the canvas, use **Motion pins → Animate picture…**. Each arrow moves the pixels around its base. The other end shows the direction and distance at full strength. With several arrows close together their areas of influence blend.

## Make the bird fly

1. Open **Scenes → Kingfisher**. The bird, sun, plants and water are part of a single illustration.
2. Open **Motion pins → Animate picture…**. The first arrow moves the long wing. Pull the tip a little higher. The nearby anchor keeps the shoulder still.
3. Follow the wingtip in the small preview. Change **Phase** by about −30° so that the tip lags behind the shoulder. Try **Radius** to spread the bend across more feathers. Compare using the Undo and Redo arrows in the dialog.
4. Click **Play** to watch the picture without arrows. Pause and move the time slider to inspect a pose. Click the large preview to return to editing.
5. Choose **Apply**. The layer has four wingbeats per loop. In the inspector set **Pin cycles** to 2 for a slower flight. The original timing also uses two sine signals, so a change in speed will alter their relationship to the beats.

The pin preview isolates the artwork. It respects pin keyframes, signal bindings and recorded input. The scene canvas adds the layer's position, camera, lighting, copies, attached layers, masks and effects. In reduced motion mode, choose **Play** for animation.

## Place and adjust points

| Goal | Action |
| --- | --- |
| Move a feature | Drag from it. Start with a short arrow. |
| Hold part of a face still | Click once to anchor it. An anchor has a dark center. |
| Change an arrow | Drag its tip, or hold Shift while dragging from the base. The extra dot on a short selected arrow is a larger handle. |
| Reposition an arrow | Drag its base. |
| Freeze an existing arrow | Choose **Hold** and click it. Choose **Move** to draw again. |
| Select a point that is hard to reach | Choose its number in the point list. The + button adds a point near the middle. |
| Move without a mouse | Focus the artwork. Enter adds a point. Arrow keys move it. Shift and an arrow adjust its direction. Delete removes it. |
| Add depth | Raise **Depth** and tilt the picture on the canvas. A positive offset comes toward the viewer. |
| Let the edge move | Enable **Free edges** on a cutout. Leave it off on a full-screen photo. |

## Choose a rhythm

- **Sine** rocks the artwork to either side of its rest pose.
- **Swing** moves from the original pose to the tip of each arrow and back.
- **Orbit** turns the arrow around its base.
- **Ripple** sends a wave outward from each point.
- **Manual** holds the picture at a pose. Keyframe **Pin strength** from 0 to 1, or bind it to a signal. Negative values reverse the displacement.

A layer can hold up to 64 points. Radius and depth are percentages of image height. A positive phase advances the movement. An integer number of cycles usually makes a clean loop. For sharp creases, shorten opposing arrows, increase the radius or add an anchor. Very strong opposing movements can fold the sheet over itself.

Studio embeds the file in the project. For native CPU rendering use PNG. The [Blood reference](warp-kernel.md) describes the seven values per point and the adaptive triangle mesh.

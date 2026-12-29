# Time brush

[По-русски](time-brush-ru.md) · [Studio](studio.md)

Draw a line across the composition. Objects react in the same order your hand passed them. Set the speed of the wave independently of the duration of a single response. Scrubbing, reversing a shot and rendering directly to a frame all reproduce the movement.

## Try a spiral in 30 seconds

1. Choose **Scenes → Blank scene** and press <kbd>W</kbd>. Studio offers a field of 900 hexagons.
2. Choose **Spiral** and **Flip**. Press ▶ if paused. Set **Travel, s** to 2 and **Per object, s** to 0.7.
3. Drag from the lower left to the upper right. Slow down halfway and then accelerate. Uncheck **Follow my hand speed** to compare with constant travel. The ← button reverses the order.
4. Click **Apply** and save the project. Open **Time brush** in layer properties to change the effect or add keyframes. A single undo restores every affected layer.

Try the same gesture on **Porcelain** in **China blue**. To reuse existing layers press <kbd>W</kbd> or choose **Motion → Draw timing…**. For several layers at once use <kbd>L</kbd>, check them and click the brush beside the filter. You can also choose all editable layers in the brush dialog. Cameras, full-canvas shaders, locked layers and hidden layers are skipped.

## How a stroke works

Studio uses the projected centers of copies at the frame where you opened the brush. The camera, parents and contact effects are included. Each copy keeps its mark by index as it moves. Use [Contact trail](contact.md) for a moving source that affects objects as it passes.

- **Start** sets the first trigger in project seconds. **Travel** sets the time from the first point to the last. Zero activates the entire set at once.
- **Per object** sets the length of one response. Short responses create a narrow traveling crest. Longer responses overlap.
- **Brush radius** at the far left covers all centers. Move the slider to the right for local strokes. With **Keep earlier strokes**, combine up to eight strokes in one edit. The latest hit wins where they cross. <kbd>Ctrl</kbd> or <kbd>⌘</kbd> + <kbd>Z</kbd> removes the last additional stroke.
- **Loop across ends** carries the response across the project seam. It works with Spring, Flip, Scatter and Glint. Arrive and Leave have different starting and ending states.
- **Spring** follows the tangent. **Scatter** sends each copy on its own arc. **Glint** brightens and stretches the shape. **Arrive** and **Leave** assemble and disassemble the picture. **Flip** rotates each copy in depth.

The project keeps the time and direction per copy. The guide stroke lasts until you close the dialog. You can return and change the effect without repainting. A single copy receives one trigger. To animate individual letters, use text animation or convert text to particles. **Remove timing** clears the effect. Existing keys and bindings take precedence over base slider values.

See [the scene format and Blood API](trace-kernel.md) for a four-tile example.

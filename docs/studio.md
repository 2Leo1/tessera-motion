# Tessera Studio

[Русская версия](studio-ru.md)

Download [Tessera.html](../portable/Tessera.html) and open it in a browser. Studio works offline. If the menus are in Russian, choose **Tessera → English**. On a small screen, tap **Properties** for the selected layer’s controls.

You can also start with your own picture. Choose **Layer → Animate a new image…**, pick a file and drag an arrow across the detail you want to move. The [kingfisher exercise](pins.md) shows how to move a wing while holding the head still.

Press <kbd>W</kbd> to [paint the timing](time-brush.md) of an entire layer or a group. On a blank canvas, applying a stroke creates a new field of shapes.

Press <kbd>K</kbd> to [animate a drawing](sketch.md). Draw a pose, duplicate it and pull one detail into a new position. Double-click a visible stroke to edit it again.

Press <kbd>D</kbd> to [draw in 3D](drawing.md). Make a tube from a stroke, spin a vase, or cut holes in a solid shape. Double-click a visible title to type over it.

Changing the canvas from landscape to portrait with **Fit content when resizing** enabled remembers the original aspect ratio, even after saving. Resize it back to restore the scale. Disable fitting for a resize to keep pixel sizes and set a new composition frame.

## Working with layers

Choose **Scenes → Blank scene** to start from scratch. Use the folder beside it to open a saved file. Space toggles playback.

Open **Golden current**. Studio selects **Gilding**, where **Trail, s** changes the length of the golden wake. Press <kbd>L</kbd> or click **Layers · 96** above the tracks. Search by role (water), name (Gilding) or number (#5). Use the arrow keys to move through the results and <kbd>Enter</kbd> to edit one.

Check layers to edit them together. <kbd>Shift</kbd> selects a range. The branching icon beside the filter adds parents, children, masks and brushes. **Solo** previews the checked layers until you close the panel. **Folder** labels a set for filtering without changing paint order. Clear the name to ungroup. Duplicating the set reconnects internal links to the copies and leaves outside references intact. A single undo restores the entire group.

## Position objects on the canvas

Press <kbd>E</kbd> and select an object. Drag any corner to scale, the circular arrow to rotate, the cube to tilt in 3D or the center pin to move. Mint guides align edges and centers. Hold <kbd>Ctrl</kbd> or <kbd>⌘</kbd> to bypass snapping. <kbd>Shift</kbd> locks the drag axis or turns in 15° steps. Arrow keys nudge by one pixel, or ten with Shift. For precise placement try the seven alignment buttons in **Transform**. Press <kbd>V</kbd> to hide the handles.

## Make a scene your own

1. Click **Scenes → China blue**. Click the **Porcelain** layer in the timeline.
2. In **Geometry → Copies**, change **38** to **12** and press <kbd>Enter</kbd>. Watch the blue sculpture open into separate rings. Click ▶ if playback is paused.
3. Click **Save**. Your browser downloads an editable `.tessera` project.

Try [Pollen press](../examples/07-pollen-press.tessera) next. Drag a diamond on the **Butterfly** track to change when the butterfly turns. Click the diamond to adjust the easing.

| What you want to do | Where to click |
| --- | --- |
| Open a complete example | **Scenes** replaces the current project. **Undo** brings it back. |
| Animate the selected layer | **Motion ideas → Motion** previews moves on your artwork. Click a card to apply one. |
| Recolor the scene | **Motion ideas → Color** changes the background and palette. Locked layers keep their colors. |
| Add a simulation | **Layer → Simulations… → Wind cloth** adds a new layer. Open **Physics** to change how it moves. |
| Turn one word into another | **Layer → Particle morph…** lets you preview the transition before adding it. |

## Build a five-second title from scratch

Metal letters assemble in front of a folding cloud of dots. The cloud expands while the title holds, then closes as the letters scatter.

1. Choose **Tessera → New empty scene**. Click **Untitled** at the top, name the project **Polar**, set **Duration, s** to **5** and click **Done**.
2. Choose **Layer → 3D lettering**. Replace the selected text with **POLAR**. Press <kbd>Esc</kbd>, then click **Animate text… → In and out → Assemble**.
3. Choose **Layer → Particle field**. In the timeline, click **… → Move down** on that layer to put the dots behind the letters.
4. With **Particle field** selected, choose **Motion ideas → Echo chamber**. Open **Motion ideas** again and choose **Color → Graphite**.
5. Pause playback and press <kbd>Home</kbd>. Set **Layout → Radius** to **300**, press <kbd>Enter</kbd> and click the diamond beside **Radius** once. That records the first value.
6. Click halfway along the timeline ruler. Set **Radius** to **470** and press <kbd>Enter</kbd>. Press <kbd>End</kbd>, enter **300** again and press <kbd>Enter</kbd>. Studio adds both keys automatically.

Press <kbd>Home</kbd>, then <kbd>Space</kbd>. To make the cloud open faster, drag its middle diamond to the left. Click **Save** when you like the timing.

## Keep editing or share the result

Open a saved file with **Tessera → Open project…** or drag it onto the editor. If Studio offers **Restore** after a reload, use it to recover the local draft. Keep a downloaded copy of important work.

For video, click **Export**, choose **MP4 · H.264** or **WebM**, then click **Render**. Available formats depend on your browser. If you used [local audio](sound.md), reconnect the recording after reopening the project and check **Include sound**.

Choose **PNG frame** for a still. **Interactive HTML** preserves pointer interactions and plays without sound. Try it with [Deep listening](../examples/09-deep-listening.tessera). Move the pointer over the eclipse, then hold <kbd>Shift</kbd> and click.

## Keyboard shortcuts

Press <kbd>Esc</kbd> to leave a text field first. Use <kbd>⌘</kbd> on Mac and <kbd>Ctrl</kbd> on Windows or Linux.

| Keys | Action |
| --- | --- |
| <kbd>Space</kbd> · <kbd>←</kbd> <kbd>→</kbd> | Play or pause · Step one frame |
| <kbd>↑</kbd> <kbd>↓</kbd> · <kbd>[</kbd> <kbd>]</kbd> | Select a layer · Jump between its keys |
| <kbd>P</kbd> · <kbd>R</kbd> | Draw a path · Record a drag in real time |
| <kbd>F</kbd> · <kbd>0</kbd> | Show only the canvas · Fit the canvas |
| <kbd>Ctrl/⌘</kbd> + <kbd>K</kbd> | Find a layer, command or property |
| <kbd>Ctrl/⌘</kbd> + <kbd>Z</kbd> · <kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> | Undo · Redo |

Explore [animated text](kinetic.md), [motion effects](modifiers.md), [simulations](lab.md), [3D models](obj.md) and [shaders](shaders.md).

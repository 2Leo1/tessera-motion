# Animate a drawing

[По-русски](sketch-ru.md) · [Studio guide](studio.md)

## Two wingbeats in half a minute

1. Open [Tessera](../portable/Tessera.html) and choose **New scene → Animate a drawing**. Pressing <kbd>K</kbd> works in any scene.
2. Choose **Wings**. Select the second of the three drawings. Blue shows the preceding pose and red the next. **Onion skin** hides both guides.
3. Choose **Pull**. Drag a wingtip upward. Adjust the pull radius to bring more of the wing with it. You can undo that stroke without leaving the drawing table.
4. Choose **Back and forth** and set **Cycles** to 2. Press ▶, then scrub to a moment between two drawings. **Insert in-between** turns that pose into an editable drawing.
5. Choose **Add layer** and play the result. The timeline holds ordinary keys. Stretch the first wingbeat by moving its key, or press <kbd>P</kbd> and draw a flight path.

## From an empty sheet

Draw a line. A pressure-sensitive pen varies the width as you press. A mouse makes an even stroke. **Taper tips** controls both ends and **Stabilizer** affects new strokes. Tap to leave a dot. Returning near the start of a long stroke closes it.

Choose **Duplicate** to create the next pose with the **Pull** tool ready. Hold <kbd>Shift</kbd> to move the entire drawing. The **+** button adds an empty drawing. Give each drawing at least one mark. The eraser removes a whole stroke. Outside an input field, left and right arrows select adjacent drawings.

Open [Night watch](../examples/ink/Night-watch.tessera), a three-layer scene drawn in Studio. Pause it. Double-click the whale's outline and turn on **Underlay**. You'll see the other layers at the current time. The reference accounts for position, rotation and perspective of the first copy. Drag the time slider to see where a wave meets the whale’s tail. Click **Back to drawing** to add droplets. The underlay can update less often during playback. Scrubbing or pausing brings it to the exact time on the slider. When adding a new layer, enable **Fit entire stage** to reach the corners of a wide shot. The reference and onion skins stay out of exports.

## Reopen a closed drawing

Closed the drawing window by accident? Click **Restore drawing** next to its thumbnail. If the hint has already faded, press <kbd>K</kbd> and choose **Restore drawing** at the top before making another mark. You can continue from an unfinished pose and still undo earlier strokes. For a drawing on an existing layer, check its name at the top. Changes go back to that layer when you click **Done**.

Studio remembers the latest unfinished drawing in this tab. You can edit other layers. Restore the drawing before changing the original layer, undoing a scene edit, opening another project or reloading the page. To keep the work, apply the drawing and save the project.

## Timing

| Mode | Result |
| --- | --- |
| Draw on | The brush follows the original stroke order. Available with a single drawing. |
| Back and forth | Move to the final pose and return along the same route. |
| Smooth loop | Continue from the final pose back to the first. |
| Frame by frame | Hold each drawing until the next exposure. |
| Still | Keep one complete drawing. You can move and rotate it in the timeline. |

To edit again, double-click a line or select **Drawings → Edit drawings…**. Reopening preserves the existing keys. Adding poses can extend an existing preset. For custom timing, **Keep key times** scales drawing numbers while retaining key times and easing. **Keep timeline** leaves values alone, so added drawings may be outside the animated range. Choosing a different preset replaces drawing and growth keys.

In a loop the **Drawing** value continues to increase. With three poses, 4 means the first drawing of the second cycle. A value of 1.5 represents the midpoint between the first and second drawings.

## When to match by shape

In [Nocturne](../examples/17-nocturne.tessera), edit **Beaded arc · north**. Try scrubbing across a blink with **Match by shape** on, then off. The little rings were drawn in a different order with reversed paths. Watch which ring each one travels to. Matching is useful when stroke order or direction changes. Turn it off when each stroke has a specific partner at the same index.

A layer can hold up to 32 drawings and 32,768 points. Each drawing supports 128 strokes and 4,096 points. Use separate layers for different colors. Overlapping translucent strokes can intensify. For a changing drawing that is also being revealed, keep the same stroke order or finish the reveal before switching poses.

## Developer API

In Blood, use `tessera.Layer` with `shape: "sketch"`. Its `cels` hold `tessera.Cel` values. Each `strokes` list contains vectors of `[x, y, pressure]` triples. Positions run from −1 to 1, with positive Y down. Pressure runs from 0 to 1. The square covers `size` pixels before transforms. `nib` is the maximum diameter in drawing units. `pointed` tapers the ends and `growth` reveals an arc-length prefix.

Animate `pose` from 1 through the cel count. Set `loop_cels` to reach the first drawing again at `count + 1`. Set `hold_cels` to keep the preceding pose through each fractional interval. `match_strokes` selects automatic pairing.

In a web host, `Tessera.fitStroke(motion, packets)` filters pointer packets. `Tessera.tween(motion, a, b, fraction, {match: true})` produces a new editable cel. `Tessera.pullStrokes(motion, strokes, x, y, dx, dy, reach)` works from the original points at pointer-down. `Tessera.nearestStroke(motion, strokes, x, y, radius)` returns the stroke index or −1. See the [stroke triangulator](nib-kernel.md) and [in-between solver](inbetween.md) for executable Blood examples.

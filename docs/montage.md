# Cut a film in Tessera

[Русская версия](montage-ru.md) · [Studio basics](studio.md)

Open [Tessera.html](../portable/Tessera.html) in a browser. To explore a finished film, choose **Scenes → Play the sample film**. In *Signal garden*, pause with <kbd>Space</kbd> and drag along the ruler above the clips to see where two scenes overlap. If you already had a montage open, **Undo** brings it back.

On a phone, open the **Tessera** menu at the top left for **Montage** and **Record interaction…**.

## Make a six-second film, *Night signal*

Turn a ribbon of light into a jellyfish, scatter the plankton with a swipe, then open a circular window onto a spinning turbine.

1. From the sample film, click the top-left arrow to return to Studio. Choose **Scenes → Solar silk**, then **Montage** or <kbd>B</kbd>.
2. If the sample is still open, click the arrow beside **+ Add scene**. Under **Open another montage**, choose **Start from the current scene**. You should see a single clip. If you see **Continue editing**, **Open draft** recovers your last film. Save any draft you want to keep before editing another film.
3. Click the title at the top, name the film **Night signal** and keep **60 fps**. Click **Done**.
4. Set **Length in frames** for *Solar silk*. Then use **+ Add scene** twice, working down the table. Enter each length, press <kbd>Enter</kbd>, then set **Transition in** and **Frames** on the incoming clip. On narrow screens, open **Properties** to see these controls.

| Scene | Length in frames | Transition in | First frame in the film |
| --- | ---: | --- | --- |
| Solar silk | 120 | — | 0 s |
| Moon jelly | 150 | Prism · 30 frames | 1.50 s |
| Aeolian engine | 150 | Iris · 30 frames | 3.50 s |

Each transition plays both clips together for half a second. Seven seconds of material now fit into six. Press <kbd>Home</kbd> and <kbd>Space</kbd> to watch.

## Land a gesture on the two-second mark

1. To sync to a sound cue, click the waveform next to **+ Add scene**, then **Choose audio…**. One local track plays across the whole film. You can also try this in silence.
2. Click the orange time display above the timeline. Enter frame **120** and click **Done**. *Moon jelly* has just filled the screen. Choose **Edit scene**.
3. Press <kbd>I</kbd>. Keep **Use connected layers**, check **Start here and keep the opening** and click **Set up**. The scene clock reads `00:00:30`. Those 30 frames are the half-second that played during the prism transition.
4. Press on the canvas, sweep an arc past the jellyfish, release and press <kbd>Space</kbd> to stop recording. Click **Update film**. Play from the beginning to check the timing.

To start two frames later, choose **Undo** in the montage, jump to frame **122** and record the gesture again.

## Try a different cut

- Drag a clip card to reorder it. Drag on the ruler to change the playhead position. <kbd>←</kbd> and <kbd>→</kbd> step one frame.
- Select *Aeolian engine*, click **Duplicate**, then turn on **Reverse** for the copy. Both clips share the scene. Choose **Unlink** before **Edit scene** if you want to change the layers in just one copy.
- Press <kbd>S</kbd> inside a clip, clear of the transition, to split it. <kbd>[</kbd> trims the start and <kbd>]</kbd> trims the end to the playhead. **Undo** restores the previous edit.

## Save the film or render a video

**Save** downloads an editable `.tessera` file with the scenes, cuts and recorded gestures. Reattach the local audio after reopening it. The top-left arrow returns to your separate Studio scene. Press <kbd>B</kbd> to return to the montage in the same tab.

Choose **Export → MP4 · H.264** or **WebM**, depending on browser support. Check **Include sound** if you attached a track, then click **Render**. At 30 fps the six-second cut gives you 180 frames.

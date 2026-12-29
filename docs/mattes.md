# Reveal a layer through another layer

Select the layer you want to reveal. Open **Layer → Animated mask…** and choose **Type cutout**. The project keeps your original layer and adds a hidden title called **Mask · Type cutout**. Its shapes determine where the original is visible.

1. In the **Mask** section, choose **Edit mask layer**.
2. In **Text**, replace `OPEN` with your own short title. Resize it with **Geometry → Size**.
3. Scrub the timeline. Move the title's keys to change the opening and closing times.
4. Select the original layer and change **Mask → Channel** to **Inverted alpha**. The letters now punch holes through that layer.

The other five recipes use discs, rectangles and a grid. Every recipe makes a normal editable layer. **Undo** restores the whole previous composition, including the source hidden by a selection.

## Use an existing source

Select the layer to clip, expand **Mask** and choose another layer in **Source**. Studio hides an unlocked source so it contributes only its mask. Use **Show layer** to draw the source as well. A locked source keeps its visibility. Choose **None** to remove the link. You can turn the source back on using its eye button.

Several layers can share one source. A source may be above or below a recipient. The link uses its ID and survives renames and reordering. Deleting a source clears all links to it. Cameras and self-references are unavailable.

| Studio | Project value | Amount kept |
|---|---|---|
| Alpha | `alpha` | The source opacity |
| Luminance | `luma` | Brightness times opacity |
| Inverted alpha | `alphaInvert` | The area outside the source |
| Inverted luminance | `lumaInvert` | Dark or transparent areas |

Key **Strength** from 1 down to 0 to reveal the whole image through a title. Change one recipient's strength to dissolve into a different scene while other recipients stay cut out.

## Minimal project

Save the following as `aperture.tessera`. Two copies of the artwork use opposite sides of the same moving circle. The hidden aperture travels from left to right and back.

```json
{
  "name": "Aperture",
  "width": 960, "height": 540, "duration": 4,
  "background": "#15182e",
  "layers": [
    {
      "id": "ink", "name": "Amber", "matte": "gate",
      "shape": "disc", "layout": "phyllotaxis", "count": 680,
      "size": 11, "radius": 258, "color": "#ff6847", "end_color": "#ffe996"
    },
    {
      "id": "paper", "name": "Ice", "matte": "gate", "mask_mode": "alphaInvert",
      "shape": "ring", "layout": "phyllotaxis", "count": 680,
      "size": 13, "stroke": 2, "radius": 258, "color": "#68edff", "end_color": "#5c8bf0"
    },
    {
      "id": "gate", "name": "Aperture", "shape": "disc", "size": 414, "enabled": false,
      "keys": [
        {"field": "x", "time": 0, "value": -228, "ease": "sine"},
        {"field": "x", "time": 2, "value": 228, "ease": "sine"},
        {"field": "x", "time": 4, "value": -228}
      ]
    }
  ]
}
```

```sh
tessera frame aperture.tessera reveal.png --time 1
```

## Evaluation

The material, geometry, textures, transforms, camera, trails and opacity of the source contribute to a single coverage field. The source's own mask, standalone visibility, blend mode and glow are ignored during this pass. A mask sampled outside its clip contributes zero coverage before inversion. A raw source can therefore be reused without recursive composition.

Brightness uses `0.2126 R + 0.7152 G + 0.0722 B` on premultiplied color. The full recipient layer, including intersections of copies and echoes, blends with the backdrop first. A single interpolation between the unobstructed result and the backdrop applies the mask. `mask_mix` controls that interpolation and accepts keys or signals. At zero, the renderer skips the mask.

Signals are evaluated at the same project time as the rendered frame. The native renderer and browser CPU support Signal Mono `letters`, meshes and PNG sources. Use the browser for system fonts and WebGL 2 for custom shaders, per-layer glow and transparent output. A mask made with those features has the same requirements as its source.

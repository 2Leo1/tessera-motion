# Contact trail

A bright dot skates across a sheet of blue diamonds. The diamonds part, a gold grid appears in its wake, and the surface closes behind it. Move the dot and both layers follow its new path.

For a quick experiment, choose **Layer → Contact trail… → Brush and field → Part the field**. Adjust **Influence radius** to open a wider gap. Choose **Edit brush layer** to change the movement. For existing artwork, select the receiving layer, open **Contact trail** in its properties and pick another layer as the **Brush**.

## One brush, two responses

Save this as `thaw.tessera` and open it in Studio. Pause at 0.5 s. On **Reflection**, drag **Delay** from 0.08 s to 0.35 s to move the gold grid farther behind the skater. Switch **Ice** to **Pull along** to see a current flow through the diamonds.

```json
{
  "name": "Thaw", "width": 960, "height": 540, "duration": 6,
  "background": "#080e20",
  "layers": [
    {
      "name": "Ice", "shape": "diamond", "layout": "grid",
      "count": 2025, "radius": 424, "flatness": 0.53, "size": 8, "sx": 1.4, "sy": 0.62, "roll": -27,
      "color": "#214276", "end_color": "#55bacc",
      "contact": "skater", "contact_mode": "part", "wrap_trails": true,
      "contact_radius": 98, "contact_time": 0.65
    },
    {
      "name": "Reflection", "shape": "disc", "layout": "grid",
      "count": 2025, "radius": 424, "flatness": 0.53, "size": 4,
      "links": "grid", "stroke": 1.4, "color": "#ff7452", "end_color": "#ffde7c",
      "contact": "skater", "contact_mode": "reveal", "wrap_trails": true,
      "contact_radius": 112, "contact_time": 1.4, "contact_delay": 0.08
    },
    {
      "name": "Skater", "id": "skater", "shape": "disc", "size": 17,
      "color": "#fff4d8", "echoes": 12, "shutter": 0.18, "wrap_trails": true,
      "bindings": [
        {"field": "x", "source": "sine", "amount": 306, "rate": 1},
        {"field": "y", "source": "sine", "amount": 114, "rate": 2}
      ]
    }
  ]
}
```

To render the same moment with the native command line, run `tessera frame thaw.tessera thaw.png --time 0.5`.

## Choose a response

| Response | Project value | What happens near the brush |
| --- | --- | --- |
| Part the field | `part` | Copies move away from the path and shrink near its center. |
| Pull along | `drag` | Copies move in the direction of travel. Slow strokes pull less. A stationary path exerts no drag. |
| Lift | `lift` | Copies move toward positive Z and grow. The size change also reads in an orthographic view. |
| Illuminate | `light` | The color of each copy fades toward white. Start with a dark color. |
| Reveal | `reveal` | Only copies near the stroke remain visible at full strength. |
| Erase | `erase` | Copies near the stroke fade out. |

The brush measures distance to each **copy center**. A single block of text reacts as one object. To reveal individual strokes, make a [particle morph](routes.md) from the lettering and use it as the receiving layer. Lines between copies move with their endpoints. To cut a silhouette through a single image, use a [matte](mattes.md).

## Tune the gesture

- **Brush** (`contact`) stores the ID of another layer. You can hide the brush and still use its path. Clear the selection to disable contact.
- **Brush copy** (`contact_pin`) picks a particle on the brush. Pick one marble in a [simulation](lab.md) to paint with its motion. Studio numbers copies from 1, project files from 0. The index wraps when the number of copies changes.
- **Influence radius** (`contact_radius`) runs from 1 to 8,192 logical pixels. Try 10–20% of the shorter canvas dimension.
- **Trail** (`contact_time`) remembers up to four seconds of motion. At zero, only the present position is available. Pull along needs a positive duration to sense direction.
- **Delay** (`contact_delay`) shifts the whole response up to four seconds later. Several layers can react to one brush at different times.
- **Reaction** (`contact_mix`) fades between the original layer at 0 and the full effect at 1. Key it or bind it to a signal. At full strength, Reveal hides everything when there is no stroke.
- **Include Z** (`contact_depth`) measures distance in 3D. Leave it off for a flat field. Both layers must share the same screen or world setting. Camera movement alone leaves the world-space path unchanged.

**Wrap trails** on the receiving layer lets a stroke continue across the loop boundary when the brush and all its parents span the entire project. Otherwise the trail starts at the first active instant and fades after the last. Match the first and last brush positions for a smooth seam.

## Sampling and limits

The engine rebuilds the stroke at each requested time, including earlier samples for echoes. Seeking directly to a frame gives the same contact response as playing from the start with the same inputs. Record live pointer motion before exporting if you want to keep its path.

The brush inherits keys, signals, parent transforms, paths, simulations and motion effects. It uses its own motion before contact. Two layers can therefore paint one another in either drawing order. A child attached to a brush follows that original motion too. To give several layers a coordinated response, assign the same brush to each.

The stroke joins up to 13 positions with straight segments. A fast sweep can touch copies between those positions. Use a shorter trail for tight curves, several turns in quick succession or loops shorter than the trail. A jump between two positions creates a straight stroke. For a clean cut, key the trail to zero during the jump and let it grow again afterward.

## Blood API

`tessera.contact.times(time, start, end, memory, delay, mut out)` takes three `f64` project times, two `f32` durations and an output slice of at least 26 `f64` values. It writes up to 13 pairs of project seconds and normalized age, newest first, and returns the count. The brush and all its ancestors must be active in the half-open interval from `start` to `end`. For a continuous loop, use `cycle` with the same arguments and the full project interval.

Sample one carrier per time with `tessera.playback` in single-copy mode and apply its parent transforms. Store each position and age in four `f32` values. Pass only the used part of that path to `tessera.contact.apply(mode, radius, gain, depth, path, mut instances)` after parent attachment and before view transformation and line generation. The mode indices follow the table above from 0 to 5. Depth is 0 or 1. Each instance has 16 `f32` values. The return value counts processed instances.

The WebAssembly exports are `tm_contact_times`, `tm_contact_cycle` and `tm_contact`. Slice lengths count elements. The same Blood code prepares the instances for native rendering, Studio software rendering and WebGL.

Distance uses the nearest point on a segment with coordinates `(x, y, z × depth, radius × age)`. For distance `d` and radius `r`, the influence is `max(0, 1 − d²/r²)²`. Older samples taper smoothly. Crossings keep the strongest influence. Pull along blends nearby directions to soften changes at corners.

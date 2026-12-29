# Animate an SVG path

Drop [flight.svg](../examples/svg/flight.svg) onto [Studio](../portable/Tessera.html). Choose **Trace the outline** to draw it in strokes, **Release particles** to turn its contours into a morph, or **Send a comet** to leave a moving trail. Choose one contour to follow. **Animate selected layer** sends an existing unlocked, unparented object along the route. Studio reads geometry, so text must have been converted to outlines in your vector editor. The original file stays on disk.

To adjust the timing later, select the moving layer and drag either of its **Path offset** keys. Use the layer's **Radius** to scale the route without resizing the moving object. Save the project to keep the resulting points.

## Work with Blood

Give `tessera.svg.parse` the value of one SVG `d` attribute. The result is a list of independent contours in the same coordinate system. You can put each one on its own layer, distribute particles along it or pair it with another curve for a morph. Everything below runs locally in Blood.

## Try two contours

Create a [Blood example package](blood.md#start-a-separate-project) named `myfilm`. Put this program in `main.blood` and run `blood run --offline` in that package.

```blood
namespace myfilm

pub fn main() needs { std.sys.Fs }
    fails { tessera.svg.InvalidPath, tessera.native.Invalid, std.sys.IoError } {
    let d = "M-120 0C-120-95 -36-95 0 0S120 95 120 0S36-95 0 0S-120 95 -120 0Z M-34 0A34 34 0 1 1 34 0A34 34 0 1 1 -34 0Z"
    let drawing = tessera.svg.parse(d, 0.0)?
    let film = tessera.Project { name: "Two orbits" }
    for part in drawing.contours {
        let start = 3 * part.first.to_u64()
        let end = start + 3 * part.count.to_u64()
        let path = Vec.filled<f32>(320 * 3, 0.0)
        let n = tessera.ink.resample(drawing.xyz.view_of()[start..end], mut path)
        let line = tessera.Layer {
            layout: "path", path: move path, count: n.to_f32(), radius: 465.0,
            motion: "orbit", size: 3.0, links: "chain", stroke: 3.0, blend: "add",
        }
        line.sweep("ry", 0.0, film.duration, -25.0, 25.0)
        line.bind("stroke", "beat", 3.0)
        film.add(move line)
    }
    film.save("curves.tessera")?
}
```

Open `curves.tessera` in Studio. One layer traces a figure eight and the other a circle. Both use the same origin and radius, so the circle stays inside the larger drawing. Sampling each contour separately prevents a line from jumping across the pen lift.

## Choose a sampling method

- **Keep corners** by copying the relevant slice of `drawing.xyz` into the layer's `path` and using `part.count` instances. Each emitted point stays in place. The vertices are denser where the curve bends.
- **Move at a steady speed** by calling `tessera.ink.resample` as above. It spaces points by distance along the flattened contour and keeps the two endpoints. Increase the count if an evenly spaced segment cuts across a sharp corner.
- **Morph two drawings** by resampling each to the same count, setting `layout` and `target` to `"path"`, assigning `path` and `path2` and animating `mix` from 0 to 1. Choose matching start points and traversal directions to reduce twisting.

A closed contour includes a final copy of its starting point. Use `links: "chain"` with that copy. For a closed ring of distinct particles, resample to one extra point and omit the final triple, then use `links: "loop"`.

## What the parser reads

The input follows [SVG path data](https://www.w3.org/TR/SVG2/paths.html#PathData). It accepts uppercase and lowercase `M L H V C S Q T A Z`, repeated groups, adjacent signed coordinates, decimals and exponents. A decimal point requires a following digit. Each `M` starts a new contour. Extra coordinate pairs on `M` become lines. After `Z` a drawing command can start again at the just-closed contour's origin. Empty moves and zero-length sections contribute no points.

Bézier curves split until their control points lie within the requested distance of the finite chord. Ellipses use [SVG endpoint conversion and radius correction](https://www.w3.org/TR/SVG2/implnote.html#ArcImplementationNotes) and adaptive subdivision. A zero radius gives a straight line. An arc whose endpoints coincide adds no segment. Two half-arcs can describe a full ellipse.

A positive `tolerance` is in source coordinates. Zero chooses one 4096th of an estimated drawing span. Smaller values make finer curves and require more space. The parser normalizes the entire flattened drawing about its bounding-box center with the same scale on both axes. Positive Y points down. The Z value of every point is zero. Recover source X as `drawing.center_x + drawing.radius * x`, and similarly for Y.

This API consumes path data only. The caller handles XML, transforms, units, view boxes, paint and visibility. Malformed path data fails as a whole. Blood callers receive `tessera.svg.InvalidPath { code, at }` with a positive code and a zero-based byte offset.

## WebAssembly

Call `tm_svg(dataPtr, byteLength, tolerance, xyzPtr, xyzFloatCount, metaPtr, metaFloatCount)`. Supply UTF-8 bytes and separate writable float32 buffers. Pointers use bytes. Each successful call returns the total point count.

1. Query with `xyzFloatCount = 0` and at least five metadata floats. Read `[contourCount, totalPoints, centerX, centerY, radius]`.
2. Allocate `3 * totalPoints` floats for XYZ and `5 + 3 * contourCount` floats for metadata. Repeat the call with the same bytes and tolerance. Recreate typed views after calls that may grow WebAssembly memory.
3. For contour `i` read `[first, count, closed]` at metadata index `5 + 3 * i`. Both offsets and counts here are in **points**. The closed flag is 0 or 1. To resample just this contour, use `tm_resample(xyzPtr + first * 12, count * 3, outPtr, outputPoints * 3)`. Supply at least two output points.

Negative return values report errors. With five or more metadata slots, `meta[0]` holds the byte offset for parse errors. A failure detected at the end of the drawing can point one byte past the last character. Insufficient capacity leaves XYZ untouched.

| Return | Meaning |
|---|---|
| `-1` | Malformed command, separator, number or arc flag. |
| `-2` | Numeric range or precision loss. Nonzero literals must have magnitudes from 10⁻¹² through 10¹² and at most 96 bytes. Each contour must retain two distinct float32 positions. |
| `-3` | Input exceeds 1 MiB, 65,536 points or 4,096 drawable contours. Subdivision depth is capped at 24 and each pass permits 262,144 command groups and subdivision visits combined. |
| `-4` | No drawable contour. |
| `-5` | Tolerance is negative or nonfinite. |
| `-6` | Output capacity is too small. |

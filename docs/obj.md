# Importing 3D geometry

Try the editable [Iris scene](../examples/obj/Iris.tessera). For a new scene,
drop an OBJ file onto Studio, or choose **Layer → 3D model (OBJ)**. The model
starts rotating. Set its material and color in the inspector. Increase **Copies**
and choose a layout to animate a whole field with a single mesh.

Studio stores the OBJ text inside your project, so you can move a scene to a
different machine. Every layer with the same asset ID shares one decoded model.
A material library, file paths and network references are ignored. Tessera
shades imported objects with the same materials as its built-in meshes.

## Supported mesh data

- Use standard `v`, `vt`, `vn` and `f` records. A face can contain bare indices
  or any of `v/vt`, `v//vn` and `v/vt/vn`. Declare the corresponding records
  before the face. Each table counts from one. Negative indices count back
  from its most recently declared entry.
- Simple convex and concave faces with 3 through 256 corners are projected
  onto the dominant plane and split with ear clipping. For highly curved
  polygons or faces with holes, triangulate them in your modeling tool first.
- Unit normals take precedence when supplied. Missing or zero normals follow
  the face unless a smoothing group is enabled with `s on` or `s 1` through
  `s 4294967295`. Smoothing uses corner angles, so triangulating a planar
  quad preserves its contribution. Use `s off` or `s 0` for flat facets.
- The parser accepts UTF-8 comments and group labels, ordinary decimal and
  scientific notation, tabs, line continuations and LF, CR or CRLF endings.
  Optional vertex weights and RGB(A) fields are accepted but do not change
  the layer color or coordinates. Objects and groups are combined.
- Curves, free-form surfaces, loose points, lines, texture files and animation
  rigs are outside this geometry importer. Convert geometry to faces before export.

The source is interpreted with +Y up and +Z toward the viewer. Positions are
fitted around the centre of the referenced bounding box. The longest dimension
is one, and aspect ratios are preserved. Y is flipped and triangle winding is
reversed to keep front faces consistent. The texture V axis is flipped to
Tessera's top-left origin. Missing UVs use the XY projection. Imported UVs are
used by the GPU and CPU renderers. Under **Color & light**, choose **Add surface image…**.
A white layer with the Flat material gives the image's own colors. Try satin
or chrome for directional highlights. The `decal` property names the embedded
image, leaving `asset` available for the OBJ. Use PNG up to 4096 pixels on
each side for native rendering. Studio also reads JPEG and WebP.

## Practical limits

Studio's file picker limits individual assets to 22 MiB. The Blood parser accepts
up to 32,000,000 UTF-8 bytes, 300,000 records in each index table and 100,000
output triangles per model. Keep a model simple when duplicating it many
times. A 40,000-triangle mesh repeated 50 times submits two million triangles
per pass before echoes or extra transparency passes.

If a face fails to import, the diagnostic identifies its source line. Index
zero is illegal. Duplicated corners, crossing edges and faces with no area
need repair. Very thin features may collapse after fitting the object to a
single-precision unit box. Split widely separated parts into separate assets
if this occurs. A line of zero in the API denotes an issue with the whole mesh.

## SDK

The native parser returns an interleaved triangle list.

```blood
namespace tessera
pub fn triangle() -> Vec<f32> fails { obj.InvalidObj } {
    obj.parse("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3")?
}
```

Each vertex has eight floats in the order X, Y, Z, normal X, normal Y, normal Z,
U, V. Every 24 floats form a triangle. On failure, catch
`tessera.obj.InvalidObj { line, code }` and use `tessera.obj.explain(code)`.

```js
const triangles = Tessera.decodeObj(await file.text(), engine.motion);
const triangleCount = triangles.length / 24;
```

The optional motion instance reuses a live WebAssembly module. The returned
`Float32Array` owns its data and survives later renders. Invalid geometry throws
`Tessera.ObjError` with `line` and `code`. An asset can be packed into a scene
as `{id: "part", kind: "obj", data: text}` and referenced from a layer as
`{shape: "mesh", asset: "part", material: "satin"}`. The native CLI and
WebAssembly share the parser.

## Verification

Run the following from the repository root after building the runtime. The
last command needs Playwright and its three test browsers.

```sh
(cd engine && blood test obj_tests.blood --release)
node tests/obj.cjs --stress
REQUIRE_GL=1 node tests/obj_render.cjs chromium webkit firefox
```

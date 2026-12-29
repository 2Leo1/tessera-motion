# PNG textures in native Blood

For a project that will be rendered on multiple machines, use static PNG
images up to 4096 pixels on either side. An 8-bit RGB or RGBA image gives the
simplest workflow. Convert colors to sRGB before export if the source uses
a different color profile. Studio also reads other formats with the browser's
image decoder.

## Embed an image

A project stores its images alongside the animation. Give each image a unique
ID and refer to it from an image layer. This complete example embeds a
5 × 3 pixel gradient. The layer tint is pure white, so it preserves the
texture colors.

```json
{
  "width": 640, "height": 360, "duration": 3,
  "assets": [{
    "id": "gradient",
    "kind": "image",
    "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUAAAADCAIAAADUVFKvAAAAO0lEQVR4nAEwAM//AEXqykbP6jRL4Mc52f+KZwAmqNtAT+OzRN7wQnf/02kANDaMu0zb7Fh5/6Jj/+2qfEAbJDbqq6oAAAAASUVORK5CYII="
  }],
  "layers": [{
    "shape": "image", "asset": "gradient", "color": "#ffffff", "size": 150,
    "keys": [
      {"field": "rz", "time": 0, "value": -12, "ease": "sine"},
      {"field": "rz", "time": 1.5, "value": 12, "ease": "sine"},
      {"field": "rz", "time": 3, "value": -12}
    ]
  }]
}
```

To place this image on a 3D surface, replace the layer with the following
one. The `decal` field refers to the same image as the sprite. An OBJ layer
can keep a separate model ID in `asset`.

```json
{"shape": "cube", "decal": "gradient", "color": "#ffffff", "size": 170,
 "material": "satin", "rx": -20, "ry": 32, "motion": "tumble"}
```

The native renderer shares one decoded image across all layers that use the
same ID. The total decoded PNG budget is 256 MiB per scene. Render JPEG and
WebP projects with Studio or convert the textures to PNG.

## Use the decoder directly

```blood
namespace tessera
pub fn embedded_png(asset: Asset) -> bitmap.Image fails { bitmap.Invalid } {
    bitmap.from_uri(asset.data)?
}
```

- `tessera.bitmap.decode(data: [u8])` takes a PNG byte slice up to 80 MiB.
- `tessera.bitmap.from_uri(data: str)` accepts the exact prefix
  `data:image/png;base64,` followed by standard, padded Base64 with no
  whitespace. The complete URI must fit within 32,000,000 bytes. Both
  functions work in memory and make no file or network requests.
- Both return `tessera.bitmap.Image` with `width: u32`, `height: u32` and
  `pixels: Vec<u8>`. Each row has `width * 4` bytes. The first pixel is the
  top left. The channels are red, green, blue and straight alpha. RGB is
  retained at zero alpha. To handle a malformed or unsupported image, catch
  `tessera.bitmap.Invalid { reason }`.
- Decode once and keep the result for all frames that use this image. Allow
  up to 64 MiB for one decoded 4096 × 4096 texture plus temporary space for
  decompression. For ordinary non-interlaced RGBA8 the returned vector reuses
  the decompressed allocation.

## Coverage and limits

The decoder reads grayscale and indexed images, RGB, grayscale with alpha
and RGBA. It supports the legal sample depths for each color type, all five
scanline filters, split IDAT chunks, palette alpha, transparency keys and
Adam7. It compares transparency keys at the source precision and rounds to
the nearest 8-bit channel value. The [PNG specification](https://www.w3.org/TR/png-3/#11tRNS)
describes the transparency rules.

The decoder reads the default image of an animated PNG. It ignores timing,
additional frames, embedded profiles, orientation tags, gamma, text and
other ancillary metadata. Browser-managed color or differing downsampling
can give slightly different pixels.

The decoder checks the signature, dimensions, critical chunk order, palette
indices, chunk CRCs, zlib checksum and exact inflated scanline count. The
decompressor's output limit is derived from the validated dimensions, sample
depths and interlace grids. Errors include unsupported critical chunks, bad
indices and trailing bytes after the zlib stream or IEND.

Run the fixture tests from the `engine` directory.

```sh
blood test decode_png_tests.blood --engine vm
blood test decode_png_tests.blood --release
```

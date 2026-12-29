# Write a shader or filter

In Studio choose **Layer → Shader layer** for a generator, or **Layer → Filter layers below** for a live effect. Press **Shader code…** in the inspector. Use the GLSL button to read a local file or paste a function. Review the source before choosing **Use shader**.

This small chromatic lens processes the whole frame. Move the pointer across the preview with Shift held. Add two keyframes to **Prism** to animate the separation.

```glsl
// @knobs Prism | Angle | Lens | Tint
void mainImage(out vec4 c, in vec2 pixel) {
    vec2 uv = pixel / iResolution.xy;
    vec2 q = uv - iMouse.xy / iResolution.xy;
    q.x *= iResolution.x / iResolution.y;
    float weight = 1. - smoothstep(.02, .08 + .5*iKnobs.z, length(q));
    float a = iKnobs.y * 6.2831853;
    vec2 shift = vec2(cos(a),sin(a)) * .026 * iKnobs.x * weight;
    vec4 center = texture(iChannel0, uv);
    vec3 split = vec3(texture(iChannel0,uv+shift).r, center.g,
                      texture(iChannel0,uv-shift).b);
    vec3 ink = split / max(center.a,.001);
    c = vec4(mix(ink, iColor, .26 * iKnobs.w * weight), center.a);
}
```

The optional `// @knobs` line names the four sliders in A–D order. With a custom shader, the underlying channels remain `p1` through `p4` for keyframes and bindings. The range sliders cover 0 to 1. Numeric fields allow wider values.

## Port an existing effect

Supply one fragment pass in GLSL ES 3.00 with a `mainImage(out vec4, in vec2)` entry point. Keep any helper functions. Remove the version, precision, duplicate uniform declarations and `main` wrapper. Use `texture` for texture lookups. The wrapper supplies high precision and writes color and bloom. Return straight RGBA in 0–1. All sampling uses normalized UVs with the origin at the lower left. Texture edges clamp.

| Uniform | Meaning |
| --- | --- |
| `vec3 iResolution` | Layer width and height in design pixels, then 1. Pixel coordinates passed to `mainImage` follow the layer, including rotation. |
| `vec2 iViewport` | Actual frame size in device pixels. Use `gl_FragCoord.xy / iViewport` to sample through a moving window in screen space. |
| `float iTime`, `int iFrame` | Absolute project seconds and zero-based frame for this exposure. |
| `float iTimeDelta`, `float iFrameRate` | Authored frame period and frames per second, independent of preview speed. |
| `float iProgress` | Layer progress × Cycles + Phase. Use `sin(iProgress * 6.2831853)` for a loop. |
| `vec4 iMouse` | Pointer mapped from the canvas to layer dimensions. ZW contain the current XY with a negative sign while released. |
| `float iBeat`, `float iCue` | Pulses from project tempo and markers. |
| `vec4 iAudio` | Normalized low, middle, high and overall level from the embedded envelope. |
| `vec3 iColor`, `vec3 iColor2` | First instance color and second palette color. |
| `vec4 iKnobs` | Four keyable values. Each can also follow audio, time or the pointer. |
| `sampler2D iChannel0` | With **Layers below**, the resolved premultiplied composition below this layer before global finishing. Otherwise the selected image, in straight RGBA. |
| `sampler2D iChannel1` | The selected image, including while channel 0 reads lower layers. |
| `vec3 iChannelResolution[2]` | Width, height and 1 for each input. A missing input is transparent black, 1 × 1. |

Use **Add shader image…** to embed a PNG, JPEG or WebP. Images larger than 4096 on a side are resampled. Layer order determines the inputs. A second filter can read the first. Each exposure takes a fresh snapshot, so seeking to frame 100 gives the same inputs as playing to frame 100. There is no frame-history buffer, network lookup, sound shader, cubemap or external plugin ABI.

## From code

A built-in filter is a regular layer. Set its size to the project height, width scale to the project aspect ratio and `screen` to true to protect the frame from camera motion.

```js
const filter = {
  shape: 'shader', shader: 'plates', backdrop: true, screen: true,
  size: 1080, sx: 1920 / 1080, p1: .22, p2: .4, p3: .55, p4: .3
};
```

Included generators are `silk`, `bathysphere`, `interference`, `riso` and `tectonic`. Included filters are `fluted`, `plates` and `etch`. All eight sources live in [shaders](../shaders). For an original effect set `source` on the layer and call `engine.useShader(source)` on the exact reviewed string. The engine compiles that string for one engine instance. Browsers can reset a graphics context if a shader stalls the GPU. Use bounded loops and trusted code.

Opening a project in Studio leaves external code disabled until approved. A standalone HTML export embeds the runtime and runs the shaders its author enabled. Only open HTML from a trusted source. WebGL 2 is required for all shaders. Browser software rendering skips them with a warning and the native CLI reports unsupported layers.

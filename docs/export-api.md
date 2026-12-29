# Exporting a Tessera scene

Load `build/tessera.js` and then `studio/exports.js` if the host bundle does not already include it. Both work from local files. The browser handles media codecs. A separate export canvas lets the user scrub the editor without changing a frame mid-export.

```js
async function renderClip(scene, format, signal, progress, audio) {
  const canvas = document.createElement('canvas');
  const film = new Tessera.Engine(canvas, scene);
  try {
    await film.ready;
    film.resize();
    const { fps, duration } = film.scene;
    const options = { canvas, fps, duration, audio };
    const choices = await Tessera.formats(options);
    if (!choices[format]?.ok) throw new Error(choices[format]?.reason || 'Unknown format');

    return await Tessera.exportMovie({
      ...options, format, signal, progress,
      render(time) { film.render(time); }
    });
  } finally {
    film.dispose();
  }
}
```

`renderClip` returns a `Blob`. The host chooses how to save or preview it. No media file is uploaded or written without the host's involvement.

## Pick an output format

| `format` | Result | Audio | Alpha |
|---|---|---|---|
| `mp4` | H.264 with seek tables at the front of the file | AAC-LC when supported | Opaque |
| `webm` | VP8, or VP9 when VP8 is unavailable | Opus when supported | Opaque |
| `gif` | Looping GIF89a with an adaptive palette per frame | None | One transparent index |
| `png` | The frame at `start` | None | Full |
| `zip` | PNG sequence starting at `frame-000000.png` | None | Full |

Run `await Tessera.formats({ width, height, fps, duration, audio })` to check all five formats before showing an export dialog. You can pass `canvas` in place of `width` and `height`. Each result, such as `choices.mp4`, includes these fields.

| Field | Meaning |
|---|---|
| `ok` | The requested dimensions, frame rate and audio choice passed initial checks. |
| `codec` | Display label such as `H.264 + AAC`. |
| `audio` | The requested export includes an audio track. Omit the audio buffer for a silent export. |
| `reason` | Empty string on success or a description of the limitation. |

Check the audio and silent configurations separately. A device can have H.264 video encoding without AAC audio encoding. Some browsers expose WebCodecs only in secure contexts. Actual encoder availability depends on the system, so handle failures from `exportMovie` as well. If a browser cannot encode video, use PNG or a PNG sequence. A request to embed audio into an image format fails explicitly.

## Capture parameters

`Tessera.exportMovie(options)` returns `Promise<Blob>`.

| Option | Details |
|---|---|
| `canvas` | Required render target. Use an origin-clean canvas with fixed dimensions through export. |
| `render(time, index)` | Required. Draw the requested frame synchronously or return a promise that resolves when it is ready. Index starts at zero. |
| `format` | Required. One of the five keys above. |
| `fps` | Frames per second from 1 to 240. Default 60. |
| `duration` | Length of the selected range in seconds, up to 3600. Default 1. |
| `start` | Nonnegative source time in seconds. Default 0. |
| `audio` | Optional explicitly loaded mono or stereo `AudioBuffer` at 8–192 kHz. The selected range starts at `start` in that buffer. Short sources are padded with silence. |
| `quality` | Video bitrate preference from 0 to 1. Default 0.85. |
| `bitrate` | Optional target in bits per second. Overrides `quality`. |
| `maxBytes` | Upper bound on retained encoded payload and final file, in bytes. Default 1 GiB. Lower this on memory-constrained devices. |
| `signal` | Optional `AbortSignal` from an `AbortController`. |
| `progress(value)` | Optional callback. Values run from 0 to 1. A value of 1 means container assembly completed. |

The canvas bounds are 8192 pixels per side and 33,554,432 pixels total. H.264 needs even dimensions. GIF accepts up to 50 fps and 16,777,216 pixels. ZIP accepts up to 65,535 frames. There is extra working memory for the canvas, codec queues, temporary image buffers and file tables.

## Timing and fidelity

Each call requests `start + index / fps` within the half-open interval from `start` to `start + duration`. If the range starts on a frame boundary, Tessera divides the absolute frame index by the frame rate just once. A hold key therefore changes on the same frame during a full render and a subrange render. Set a project frame rate explicitly. The encoder reads the canvas immediately after `render` resolves. With a WebGL drawing buffer that expires on presentation, finish the render before yielding to a new browser task.

Video capture is independent of playback speed. An incomplete final frame is shortened to the selected end time. MP4 timestamps use microseconds. WebM timestamps use 100 µs ticks. GIF timestamps round to centiseconds with a minimum delay of two centiseconds per frame. Rounding is based on absolute timestamps so small per-frame errors do not accumulate. Some WebM players display the length of the last complete video frame or audio packet when the selection ends partway through it.

The audio path samples at 48 kHz. For AAC, a separate in-memory impulse measures local codec delay and the MP4 edit list trims that delay. For Opus, the WebM track carries codec delay and final padding information. The calibration data never enters the clip. Store the selected audio separately from the project’s analysis envelope.

Video uses lossy encoding and chroma subsampling. Set a solid scene background for video and use PNG for exact pixels or smooth transparent edges. In GIF, alpha below 128 becomes transparent. The palette keeps up to 255 opaque colors losslessly before switching to adaptive quantization.

## Cancellation and errors

Calling `controller.abort()` rejects the export with `AbortError` and releases the codecs. The caller owns cancellation of any separate work its `render` callback started. A rejected render, codec error, missing frame or unsupported combination never yields a partial file. Handle `NotSupportedError` for unsupported formats or codec behavior, `RangeError` for invalid ranges or a byte limit, and `TimeoutError` for a stalled encoder.

## Verify locally

Install Playwright and its target browsers for development. Ensure `ffmpeg` and `ffprobe` are on `PATH`. Their paths can also be supplied via `FFMPEG` and `FFPROBE`. From the repository directory, run the browser checks with or without the compiled engine.

```sh
node tests/exports.cjs chromium
node tests/exports.cjs chromium webkit firefox --runtime
node tests/exports.cjs chromium --runtime --long
```

`--runtime` reads `build/tessera.js` or the path in `TESSERA_JS`. The suite decodes the artifacts, checks timestamps, colors, alpha, ZIP integrity, browser seeking, cancellation, limits and audio alignment using isolated timing impulses. It reports codecs unavailable on the chosen host. The generated fixtures are temporary. Add `--long` for a 213-second, 60 fps sync and random-seek test. It checks all 12,780 video timestamps and the last 90 decoded frames.

The implementation follows the WebCodecs registrations for [AVC](https://www.w3.org/TR/webcodecs-avc-codec-registration/), [AAC](https://www.w3.org/TR/webcodecs-aac-codec-registration/) and [Opus](https://www.w3.org/TR/webcodecs-opus-codec-registration/), plus the [WebM container guidelines](https://www.webmproject.org/docs/container/).

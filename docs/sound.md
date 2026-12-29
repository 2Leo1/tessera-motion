# Local audio and subtitles

Open **Audio & captions**, select **Choose audio…** and try **Pulse this layer with the bass**. Watch the markers on the timeline and keep or replace them as needed. A project stores time stamps and four signal envelopes. The recording stays in the current session. Reattach the local file after reopening a project if you want to hear it or include it in a video.

## Connect a local file

The browser API lives in `studio/sound.js`. Load it after `build/tessera.js` if your bundle omits this module. The browser decodes audio locally. The Blood kernel computes frequency levels, accents and tempo. Importing a file leaves playback stopped.

```js
async function attach(engine, file, signal, progress) {
  const audio = await Tessera.decodeSound(file);
  const { analyzer, cues, bpm } = await Tessera.analyze(engine.motion, audio, {
    signal, progress, sensitivity: 0.5
  });
  const scene = engine.scene;
  scene.analyzer = analyzer;
  scene.cues = cues;
  if (bpm) scene.bpm = bpm;
  scene.duration = Math.max(0.01, audio.duration);
  const layer = scene.layers[0];
  if (layer) {
    layer.bindings.push({ field: 'scale', source: 'low', amount: 0.32, rate: 1, phase: 0 });
  }
  await engine.compile();
  return new Tessera.Soundtrack(audio);
}
```

- `decodeSound(file)` accepts a local `File` or `Blob` and resolves to an `AudioBuffer` at 48 kHz. Available codecs depend on the browser. The browser holds the decoded recording in memory.
- `analyze(motion, buffer, options)` also accepts an existing `AudioBuffer`. The duration limit is one hour. Work proceeds in bounded chunks with regular yields. Pass an `AbortSignal` as `signal` and a callback as `progress` to receive values from 0 to 1. Cancellation rejects with `AbortError`. The function leaves the scene untouched.
- `sensitivity` ranges from 0 to 1. Lower values favor isolated accents. Higher values allow closer, quieter ones. Change this value to adjust marker detection without affecting the four envelopes.
- The example replaces any existing markers and duration. In a user interface, offer to retain existing edits. Layer start, end and key times remain absolute seconds.

## Follow playback

Call `play` from a user gesture such as a Play button. The browser may reject unsolicited playback. Use the resulting audio clock as the master for the viewport.

```js
playButton.onclick = async () => {
  await track.play(currentTime, { loop: engine.scene.duration });
  function tick() {
    if (!track.playing) return;
    currentTime = track.time();
    engine.render(currentTime);
    requestAnimationFrame(tick);
  }
  tick();
};
pauseButton.onclick = () => { currentTime = track.pause(); };
```

- `track.time()` returns seconds, accounts for reported output latency and respects a loop boundary. Device latency is an estimate. Export samples the timeline directly.
- `track.play(time)` starts at a position in seconds. If the scene outlasts the audio, the clock keeps advancing on silence. Stop at the project boundary in your transport. The optional `end` cuts the audio at an absolute time for single playback.
- `track.play(time, { loop: duration })` loops from zero to the requested duration on the audio clock. Shorter clips preserve the remaining silence of each cycle.
- `await track.seek(time)` keeps the current transport state. `track.pause()` returns the frozen time. Call `track.dispose()` when replacing the recording or closing the editor.
- Pass `audio: track.buffer` to the [video exporter](export-api.md) only when including the selected sound. The project JSON contains no recording or filesystem path.

## Signals in the scene

| Source | Value |
|---|---|
| `low` | Low frequencies below the 180 Hz crossover |
| `mid` | Middle frequencies between the 180 Hz and 2.4 kHz crossovers |
| `high` | Upper frequencies above the second crossover |
| `level` | Full-band energy envelope |
| `cue` | A pulse at each authored or detected marker with a short decay |
| `beat` | Regular pulses from project BPM, starting at time zero |

`analyzer` contains repeating groups of four numbers in `low, mid, high, level` order, 60 groups per second. Values are normalized to 0…1 and interpolated between frames. The filters have gradual slopes. At low sample rates the second crossover is capped at 42% of the sample rate. Channels contribute their powers independently to preserve stereo signals of opposite polarity.

`cues` contains ordered seconds. The detector compares energy and brief peaks with the local background in 240 windows per second. It timestamps a candidate at the strongest sample in the selected window. This estimates accents. It does not transcribe speech or guarantee a marker on every beat. The interval estimator suggests a tempo between 50 and 210 BPM, or zero when evidence is weak. Use `cue` for expressive timing or a delayed downbeat. Use `beat` for a fixed grid.

## Import SRT or WebVTT

```js
const rows = Tessera.captions(await file.text());
for (const { text, start, end } of rows) {
  console.log(start, end, text);
}
```

The parser returns plain text and absolute times in seconds. Millisecond and finer timestamps stay independent of frame rate. Multiline text and overlapping cues survive import. Common inline style tags are removed, basic entities are decoded and malformed or empty intervals are skipped. Render the strings as text. WebVTT styling and speaker positioning do not carry over. Studio creates one text layer per cue, up to 1,024 total layers.

## Check the adapter

Build the WebAssembly kernel first or set `TESSERA_WASM` to its path. The browser tests require Playwright and the specified browsers. The Studio test also requires `build/Tessera.html`. The tests connect only silence to the audio output. The signal tests use deterministic noise and impulses without a music recording.

```sh
node tests/sound.cjs
node tests/sound-browser.cjs chromium webkit firefox
node tests/sound-studio.cjs chromium webkit firefox
```

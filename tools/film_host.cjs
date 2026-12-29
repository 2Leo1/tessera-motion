'use strict';
// Private Studio adapter for film.py. The only bytes on stdout are complete
// consecutive PNG files. Both OS pipes exert backpressure, even on long movies.
const fs = require('node:fs/promises');

function playwrightModule() {
  try { return require('playwright'); }
  catch {
    throw new Error('Studio needs Node and Playwright. See docs/film.md or select --backend native.');
  }
}

async function start(page, config) {
  const text = await fs.readFile(config.scene, 'utf8');
  await page.setContent('<!doctype html><meta charset="utf-8"><canvas></canvas>');
  if (config.runtime.toLowerCase().endsWith('.html')) {
    // Official portable builds contain this exact block. Skip editor scripts.
    const html = await fs.readFile(config.runtime, 'utf8');
    const marker = '<script id="runtime">';
    const start = html.indexOf(marker);
    const end = html.indexOf('</script>', start + marker.length);
    if (start < 0 || end < 0) throw new Error('Cannot find the Tessera runtime in this HTML file.');
    await page.addScriptTag({content: html.slice(start + marker.length, end)});
  } else {
    await page.addScriptTag({path: config.runtime});
  }
  await page.evaluate(async ({text, width, height, trusted}) => {
    const canvas = document.querySelector('canvas');
    // Older Studio bundles can still open a v1 scene. A v2 document
    // must never fall back to rendering a single source.
    let engine;
    if (Tessera.viewer) engine = Tessera.viewer(canvas, text);
    else {
      const scene = JSON.parse(text);
      if (scene.kind === 'sequence' || scene.version === 2) {
        throw new Error('This Studio bundle cannot play sequences. Update TESSERA_JS or rebuild Tessera.');
      }
      engine = new Tessera.Engine(canvas, scene);
    }
    await engine.ready;
    engine.resize(width, height);
    if (engine.kind !== 'webgl2') {
      throw new Error('WebGL 2 unavailable. Try another --browser or --backend native.');
    }
    // The viewer validates every source. Authorize only programs reachable
    // from the edit. A hidden layer can still be sampled as a track matte.
    const projects = Tessera.outputProjects ? Tessera.outputProjects(engine.scene) : [engine.scene];
    const shaders = new Set();
    for (const project of projects) {
      let visible;
      if (Tessera.visibleLayers) visible = Tessera.visibleLayers(project);
      else {
        const masks = new Set(project.layers.filter(l => l.enabled && l.matte).map(l => l.matte));
        visible = project.layers.filter(l => l.enabled || masks.has(l.id));
      }
      for (const l of visible) {
        if (l.shape === 'shader' && l.source) shaders.add(l.source);
      }
    }
    if (shaders.size && !trusted) {
      throw new Error('Review the embedded GLSL in all scenes and pass --trust-shaders to enable it.');
    }
    for (const source of shaders) engine.useShader(source);
    globalThis.filmEngine = engine;
  }, {text, width: config.width, height: config.height, trusted: config.trusted});
}

async function main(config) {
  const {fps, count, start: offset, first, aa, quality} = config;
  const chrome = config.browser === 'chrome';
  const type = playwrightModule()[chrome ? 'chromium' : config.browser];
  const browser = await type.launch({
    headless: true,
    ...(chrome ? (process.env.TESSERA_CHROME ? {executablePath: process.env.TESSERA_CHROME} : {channel: 'chrome'}) : {}),
    ...(type.name() === 'chromium' ? {args: ['--enable-unsafe-swiftshader']} : {}),
  });
  try {
    const page = await browser.newPage({offline: true, serviceWorkers: 'block'});
    await page.route('**/*', route => route.abort());
    await start(page, config);
    for (let i=0; i<count; i++) {
      const frame = first === null ? null : first + i;
      const t = frame === null ? offset + i / fps : frame / fps;
      const data = await page.evaluate(async ({t, frame, fps, aa, quality}) => {
        const engine = globalThis.filmEngine;
        // Keep the frame number absolute when splitting a long render.
        // Blood computes source time from integer rates in one division.
        const {warnings} = engine.scene.kind === 'sequence' && frame !== null
          ? await engine.frame(frame, fps, {aa, quality})
          : await engine.render(t, {aa, quality});
        if (warnings.length) throw new Error(warnings.join(', '));
        const error = engine.backend.gl.getError();
        if (error) throw new Error('WebGL error ' + error + ' at ' + t + ' s');
        return engine.canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
      }, {t, frame, fps, aa, quality});
      const packet = Buffer.from(data, 'base64');
      if (packet.length < 24 || packet.readUInt32BE(0) !== 0x89504e47 ||
          packet.readUInt32BE(16) !== config.width || packet.readUInt32BE(20) !== config.height) {
        throw new Error('Cannot read canvas at ' + t + ' s. Try a smaller --scale.');
      }
      await new Promise((ok, fail) => process.stdout.write(packet, err => err ? fail(err) : ok()));
    }
    await page.evaluate(() => globalThis.filmEngine.dispose());
  } finally {
    await browser.close();
  }
}

process.stdout.on('error', () => {}); // write callbacks handle errors, including a closed FFmpeg pipe
main(JSON.parse(process.argv[2])).catch(err => {
  if (err.code !== 'EPIPE') console.error('Studio · ' + err.message);
  process.exitCode = 1;
});

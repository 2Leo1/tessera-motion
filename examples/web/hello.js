// The page owns its clock and controls. The engine can seek to any time.
async function start() {
  const get = id => document.getElementById(id);
  const canvas = document.querySelector('canvas');
  const film = weave(canvas);
  await film.ready;

  const play = get('play'), seek = get('seek'), code = document.querySelector('dialog');
  const sliders = [get('mix'), get('twist'), get('hue')];
  let seconds = 0, last = null, frame = 0, drag = null;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const home = film.scene.layers[0];
  const initial = {rx: home.rx, ry: home.ry};

  function queue() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function show(input, text) {
    input.style.setProperty('--value', (input.value - input.min) / (input.max - input.min) * 100 + '%');
    document.querySelector('output[for="' + input.id + '"]').textContent = text;
  }
  function draw(now) {
    frame = 0;
    if (playing && last !== null) seconds = (seconds + (now - last) / 1000) % film.scene.duration;
    last = now;
    film.render(seconds);
    seek.value = seconds;
    show(seek, seconds.toFixed(2) + ' s');
    if (playing) queue();
  }
  function transport(on) {
    playing = on;
    last = null;
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    play.querySelector('path').setAttribute('d', playing ? 'M6 4v12m8-12v12' : 'M6 4l10 6-10 6z');
    queue();
  }
  play.onclick = () => transport(!playing);
  seek.oninput = () => { seconds = +seek.value; transport(false); };

  function update(patch) {
    for (const layer of film.scene.layers) {
      Object.assign(layer, patch);
      film.motion.patch(layer);
    }
    queue();
  }
  function adjust() {
    const [mix, twist, hue] = sliders;
    show(mix, mix.value + '%');
    show(twist, Number(twist.value).toFixed(1));
    show(hue, hue.value + '°');
    home.twist = +twist.value;
    update({mix: mix.value / 100, hue: +hue.value});
  }
  for (const slider of sliders) slider.oninput = adjust;
  get('reset').onclick = () => {
    for (const slider of sliders) slider.value = slider.defaultValue;
    update(initial);
    adjust();
    seconds = 0;
    last = null;
  };

  function turn(x, y) {
    update({ry: x % 360, rx: Math.max(-65, Math.min(65, y))});
  }
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {x: e.clientX, y: e.clientY, rx: home.rx, ry: home.ry};
  };
  canvas.onpointermove = e => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    turn(drag.ry + (e.clientX - drag.x) * 240 / canvas.clientWidth,
         drag.rx - (e.clientY - drag.y) * 160 / canvas.clientHeight);
  };
  canvas.onlostpointercapture = () => { drag = null; };
  canvas.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const dx = (e.key === 'ArrowRight') - (e.key === 'ArrowLeft');
    const dy = (e.key === 'ArrowUp') - (e.key === 'ArrowDown');
    if (dx || dy) turn(home.ry + dx * 5, home.rx + dy * 5);
    else if (e.code === 'Space') { if (!e.repeat) play.click(); }
    else return;
    e.preventDefault();
  };

  get('source').onclick = () => {
    code.querySelector('pre').textContent = weave.toString() +
      "\n\nconst film = weave(document.querySelector('canvas'));\n" +
      "film.ready.then(() => film.resize().render(1.25));";
    code.showModal();
  };
  get('save').onclick = () => {
    const file = new Blob([Tessera.serialize(film.scene, true)], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'phase-loom.tessera';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };

  // Expand the logical stage on tall or wide screens without stretching the art.
  function fit() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    film.scene.width = Math.min(8192, Math.max(1200, 2 * Math.round(320 * w / h)));
    film.scene.height = Math.min(8192, Math.max(640, 2 * Math.round(600 * h / w)));
    const pixels = film.kind === 'software' ? 650000 : 2200000;
    const scale = Math.min(devicePixelRatio, Math.sqrt(pixels / (w * h)));
    film.resize(Math.round(w * scale), Math.round(h * scale));
    queue();
  }
  const observer = new ResizeObserver(fit);
  observer.observe(canvas);
  document.onvisibilitychange = () => { last = null; queue(); };
  window.onpagehide = e => {
    if (e.persisted) return;
    observer.disconnect();
    cancelAnimationFrame(frame);
    film.dispose();
  };
  for (const button of document.querySelectorAll('button')) button.disabled = false;
  fit();
  adjust();
  transport(playing);
}

start().catch(error => {
  const message = document.querySelector('[role=alert]');
  message.textContent = 'Could not load Tessera. Keep the example files together. ' + error.message;
  message.hidden = false;
});

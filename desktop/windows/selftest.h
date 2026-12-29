#pragma once

// No user-controlled text is substituted into these scripts. The test owns a
// new, empty profile, imports a File through Studio's existing drop handler,
// then drives the same save and export buttons used by a person.
namespace probe {
constexpr auto ready = LR"JS(
Boolean(window.__TesseraDesktop === 1 && window.Tessera?.studio && document.documentElement.dataset.ready === 'true'
        && document.querySelector('#top')?.offsetWidth > 420)
)JS";

constexpr auto open = LR"JS(
(() => {
  window.__testDownloads = 0;
  document.addEventListener('click', event => {
    if (event.target.closest('a[download]')) ++window.__testDownloads;
  }, true);
  const film = {
    name: 'Линия света 42', width: 320, height: 180, duration: 2, fps: 24,
    background: '#132638', projection: 'ortho',
    layers: [{name:'Signal', shape:'rect', color:'#ff6433', size:64,
      keys:[{field:'x',value:-88,time:0,ease:'linear'},
            {field:'x',value:88,time:1,ease:'linear'}]}]
  };
  const transfer = new DataTransfer();
  transfer.items.add(new File([JSON.stringify(film)], 'Линия света 42.tessera',
                              {type:'application/json'}));
  window.dispatchEvent(new DragEvent('drop', {
    dataTransfer:transfer, bubbles:true, cancelable:true
  }));
  return true;
})()
)JS";

constexpr auto pixels = LR"JS(
(() => {
  const studio = Tessera.studio;
  if (JSON.parse(studio.save()).name !== 'Линия света 42') return false;
  const read = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  read.canvas.width = 320;
  read.canvas.height = 180;
  studio.pause();
  for (const [t,x] of [[0,72],[1,248]]) {
    studio.seek(t);
    studio.render();
    read.drawImage(studio.canvas, 0, 0, 320, 180);
    const signal = read.getImageData(x,90,1,1).data;
    const space = read.getImageData(320-x,90,1,1).data;
    if (signal[0] < 210 || signal[1] > 145 || signal[2] > 90 || signal[3] < 250 ||
        space[0] > 50 || space[1] > 80 || space[2] < 30 || space[3] < 250) return false;
  }
  return studio.frame === 24;
})()
)JS";

constexpr auto save = LR"JS(
(() => {
  document.querySelector('[data-go="save"]').click();
  return true;
})()
)JS";

constexpr auto png = LR"JS(
(() => {
  document.querySelector('[data-go="export"]').click();
  const format = document.querySelector('#format');
  format.value = 'png';
  format.dispatchEvent(new Event('input',{bubbles:true}));
  return format.value === 'png';
})()
)JS";

constexpr auto submit = LR"JS(
(() => {
  const button = document.querySelector('#form button[type=submit]');
  if (!button || button.disabled) return false;
  button.click();
  return true;
})()
)JS";

constexpr auto confirm = LR"JS(
Boolean(window.Tessera?.studio?.unsaved === false)
)JS";

constexpr auto report = LR"JS(
({
 renderer: window.Tessera?.studio?.renderer,
 pending: window.Tessera?.studio?.unsaved,
 links: window.__testDownloads,
 dialog: document.querySelector('#dialog')?.open,
 error: document.querySelector('#dialog .error')?.textContent?.slice(0,200),
 status: document.querySelector('#status')?.textContent?.slice(0,160),
 progress: document.querySelector('#out-progress')?.value
})
)JS";
}

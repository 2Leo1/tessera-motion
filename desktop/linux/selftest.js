// The native host evaluates this body in the top-level page for --self-test.
// There is no JavaScript command channel back into the host.
const ensure = (ok, message) => { if (!ok) throw new Error(message); };
const waitFor = async (test, what) => {
  for (let k = 0; k < 150; ++k) {
    if (test()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for ' + what + '. ' +
    (document.querySelector('#dialog[open] .error')?.innerText ||
     document.querySelector('#bootError')?.innerText ||
     document.querySelector('#status')?.innerText || ''));
};
await waitFor(() => window.Tessera?.studio, 'the editor');
ensure(window.__TesseraDesktop === 1, 'Missing desktop initialization');
const studio = Tessera.studio;
studio.pause();
studio.seek(1.25);
studio.render();
const probe = document.createElement('canvas');
probe.width = 160;
probe.height = 90;
const ctx = probe.getContext('2d');
ctx.drawImage(studio.canvas, 0, 0, 160, 90);
const pixels = ctx.getImageData(0, 0, 160, 90).data;
let light = 0, dark = 0;
for (let i=0; i<pixels.length; i+=4) {
  if (pixels[i]+pixels[i+1]+pixels[i+2] > 300) ++light;
  if (pixels[i+1]<40) ++dark;
}
ensure(light > 12 && dark > 900, 'The gallery did not render');
ensure(!studio.unsaved, 'Unexpected dirty state');
const click = selector => document.querySelector(selector).click();
window.tesseraSaves = [];
// Read a real UTF-8 project through the WebKitFileChooserRequest.
await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
window.chooserReady=true;
const current = () => JSON.parse(studio.save());
await waitFor(() => current().name === 'Ночь 42', 'the file input');
studio.pause();
studio.seek(.5);
const size = document.querySelector('input[type=number][data-field=size]');
size.focus();
size.value='72';
for (const event of ['input','change']) size.dispatchEvent(new Event(event,{bubbles:true}));
size.blur();
await waitFor(() => studio.unsaved && current().layers[0].size === 72, 'a visible edit');
const snapshot = studio.save();
click('#top [data-go=save]');
await waitFor(() => window.tesseraSaves.length === 1, 'cancellation');
ensure(!window.tesseraSaves[0] && studio.unsaved, 'Cancel lost an edit');
click('#top [data-go=save]');
await waitFor(() => window.tesseraSaves.length === 2, 'saving the scene');
ensure(window.tesseraSaves[1] === 1 && !studio.unsaved, 'Save did not clear the dirty flag');
click('#top [data-go=export]');
const format = document.querySelector('#format');
format.value='png';
format.dispatchEvent(new Event('input',{bubbles:true}));
format.dispatchEvent(new Event('change',{bubbles:true}));
await waitFor(() => !document.querySelector('#form [type=submit]').disabled, 'PNG export');
click('#form [type=submit]');
await waitFor(() => window.tesseraSaves.length === 3, 'saving the image');
ensure(window.tesseraSaves[2]===1 && !studio.unsaved, 'PNG acknowledgement failed');
// A dropped project is also handled by Studio, using the browser File API.
const transfer = new DataTransfer();
transfer.items.add(new File([JSON.stringify({name:'Drop',width:320,height:180,
  layers:[{shape:'disc',size:52,color:'#ff5000'}]})], 'drop.tessera', {type:'application/json'}));
window.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,cancelable:true}));
await waitFor(() => current().name === 'Drop', 'drag and drop');
studio.pause();
return snapshot;

'use strict';
// A full, local Studio workflow. Only encoded silence is attached to the editor.
const assert=require('node:assert/strict');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const types=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
function quietWave() {
  const b=Buffer.alloc(44+44100*2);
  b.write('RIFF',0); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22);
  b.writeUInt32LE(44100,24); b.writeUInt32LE(88200,28); b.writeUInt16LE(2,32);
  b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(88200,40);
  return b;
}
async function run(name) {
  const browser=await types[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>{if (/^https?:/.test(req.url())) errors.push('Unexpected request');});
    await page.goto(pathToFileURL(source).href+'#still');
    await page.waitForFunction(()=>window.Tessera?.studio);
    await page.evaluate(()=>Tessera.studio.open({name:'Audio tests',duration:2,layers:[{id:'one',shape:'disc',size:150}]}));
    const serialize=()=>page.evaluate(()=>Tessera.studio.save());
    const click=key=>page.locator('[data-go="'+key+'"]:visible').first().click();
    const pick=async (key,file)=>{
      await click('audio');
      const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click(key)]);
      await chooser.setFiles(file);
    };
    await pick('importAudio',{name:'silence.wav',mimeType:'audio/wav',buffer:quietWave()});
    await page.locator('#fit-audio').waitFor();
    await page.locator('#form [type="submit"]').click();
    const payload=await serialize();
    assert.ok(!payload.includes('silence.wav') && !payload.includes('data:audio'));
    const parsed=JSON.parse(payload);
    assert.ok(Math.abs(parsed.duration-1)<.001);
    assert.equal(parsed.analyzer.length,240);
    assert.equal(parsed.layers[0].bindings[0].source,'low');
    await click('play');
    await page.waitForFunction(()=>Tessera.studio.time>.15);
    await click('audio');
    await click('mute');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>Tessera.studio.pause());
    const captions='1\n00:00:00,021 --> 00:00:00,302\nInk\n\n2\n00:00:00,650 --> 00:00:01,223\n<i>Foil</i>';
    await pick('captions',{name:'ink.srt',mimeType:'text/plain',buffer:Buffer.from(captions)});
    await page.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.length===3);
    const imported=await serialize();
    const doc=JSON.parse(imported);
    assert.equal(doc.layers[1].start,.021);
    assert.equal(doc.layers[2].end,1.223);
    assert.equal(doc.layers[2].text,'Foil');
    await pick('importAudio',{name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('abc')});
    await page.locator('#dialog [role="alert"]').waitFor();
    assert.equal(await serialize(),imported);
    await page.keyboard.press('Escape');
    await click('audio');
    await click('forget');
    assert.equal(JSON.parse(await serialize()).analyzer,undefined);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'Studio file picker, local audio, SRT, malformed input and detach');
  } finally {await browser.close();}
}
(async()=>{
  for (const name of process.argv.length>2?process.argv.slice(2):['chromium']) await run(name);
})().catch(err=>{console.error(err);process.exit(1);});

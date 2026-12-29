'use strict';
// Browser smoke. Only an all-zero PCM buffer is connected to AudioContext.
const fs=require('node:fs');
const os=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const types=require('playwright');
const wasm=fs.readFileSync(process.env.TESSERA_WASM||join(__dirname,'../build/engine.wasm')).toString('base64');

async function run(name,pagePath) {
  const browser=await types[name].launch({});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(pathToFileURL(pagePath).href);
    await page.evaluate(()=>{globalThis.Tessera={};});
    await page.addScriptTag({path:join(__dirname,'../studio/sound.js')});
    const result=await page.evaluate(async binary=>{
      const e=new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(binary),c=>c.charCodeAt(0))),{}).exports;
      e.__wasm_call_ctors?.();
      const host={e,f32:new Float32Array(e.memory.buffer),refresh(){this.f32=new Float32Array(e.memory.buffer);}};
      const rate=44100, raw=new ArrayBuffer(44+rate*2), dv=new DataView(raw);
      const mark=(at,v)=>{for(let i=0;i<v.length;i++)dv.setUint8(at+i,v.charCodeAt(i));};
      const u32=(at,v)=>dv.setUint32(at,v,true);
      const u16=(at,v)=>dv.setUint16(at,v,true);
      mark(0,'RIFF');u32(4,raw.byteLength-8);mark(8,'WAVEfmt ');u32(16,16);
      u16(20,1);u16(22,1);u32(24,rate);u32(28,rate*2);u16(32,2);u16(34,16);
      mark(36,'data');u32(40,rate*2);
      const file=new File([raw],'silence.wav',{type:'audio/wav'});
      const buffer=await Tessera.decodeSound(file);
      const quiet=await Tessera.analyze(host,buffer);
      if (quiet.bpm || quiet.cues.length || !quiet.analyzer.every(x=>x===0)) throw new Error('Silence must stay silent');
      const impulses=new AudioBuffer({sampleRate:rate,length:rate*3,numberOfChannels:2});
      for(let k=0;k<6;k++){
        const idx=k*22050+43;
        impulses.getChannelData(0)[idx]=0.5;
        impulses.getChannelData(1)[idx]=-0.5;
      }
      const hits=await Tessera.analyze(host,impulses);
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const sound=new Tessera.Soundtrack(buffer);
      document.querySelector('button').onclick=async()=>{
        try {
          await sound.play(0.125);
          const settle=async goal=>{
            const start=performance.now();
            while (sound.time()<goal && performance.now()-start<2000) await sleep(20);
          };
          await settle(.24);
          const at=sound.pause();
          await sleep(45);
          const stable=at===sound.time()&&!sound.playing;
          await sound.seek(.98);
          await sound.play();
          await settle(1.09);
          const tail=sound.time();
          await sound.seek(.5);
          await settle(.6);
          const moved=sound.time();
          await sound.play(.19,{loop:.24});
          const launched=[...sound.sources][0];
          await sleep(770);
          const phase=sound.time();
          const loops=launched.loop && launched.loopEnd===.24 && phase>=0 && phase<.24 && sound.last>0;
          await sound.play(.95,{loop:1.04});
          const queue=sound.sources.size;
          sound.dispose();
          window.report={at,stable,tail,moved,loops,queue,disposed:!sound.playing&&!sound.buffer};
        } catch(e) {window.report={error:e.name+' '+e.message};}
      };
      return {rate:buffer.sampleRate,duration:buffer.duration,bpm:hits.bpm,
        offsets:hits.cues.map((x,k)=>x*rate-k*22050)};
    },wasm);
    assert.equal(result.rate,48000);
    assert.ok(Math.abs(result.duration-1)<.001);
    assert.equal(result.bpm,120);
    assert.equal(result.offsets.length,6);
    assert.ok(result.offsets.every(x=>Math.abs(x-43)<1e-8));
    await page.click('button');
    await page.waitForFunction(()=>window.report!=null,null,{timeout:15000});
    const actual=await page.evaluate(()=>window.report);
    assert.ok(!actual.error,actual.error);
    assert.ok(actual.at>.2 && actual.stable && actual.tail>1 && actual.moved>.56);
    assert.ok(actual.loops && actual.queue===3 && actual.disposed);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'local decode, stereo analysis, pause, seek and both loop modes');
  } finally {await browser.close();}
}
(async()=>{
  const tmp=fs.mkdtempSync(join(os.tmpdir(),'tessera-sound-'));
  try {
    const entry=join(tmp,'index.html');
    fs.writeFileSync(entry,'<!doctype html><meta charset="utf-8"><button>Play silent buffer</button>');
    for (const name of process.argv.length>2?process.argv.slice(2):['chromium']) await run(name,entry);
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exit(1);});

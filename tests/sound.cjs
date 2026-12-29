'use strict';
// A direct Wasm check. No decoding, playback, network or audio fixture required.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const T=globalThis.Tessera={
  catalog:require('../catalog.json'),
  binary:fs.readFileSync(process.env.TESSERA_WASM||join(__dirname,'../build/engine.wasm'))
};
require('../studio/scene.js');
require('../studio/motion.js');
require('../studio/sound.js');

const empty=T.project({layers:[{id:'bound',bindings:[
  {field:'x',source:'level',amount:100},{field:'y',source:'cue',amount:10}
]}]});
const motion=new T.Motion(empty);
const pcm=(sampleRate,...planes)=>({
  length:planes[0].length,sampleRate,numberOfChannels:planes.length,
  getChannelData(channel){return planes[channel];}
});
function noise(kind,amplitude=1) {
  let seed=5,low=0,mid=0;
  const data=new Float32Array(48000*3);
  for (let i=0;i<data.length;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const raw=amplitude*(seed/2147483648-1);
    low+=(raw-low)*0.01;
    mid+=(raw-mid)*0.15;
    data[i]=kind==='low'?low:kind==='mid'?mid-low:kind==='high'?raw-mid:raw;
  }
  return data;
}
async function signalCases() {
  const quiet=pcm(48000,new Float32Array(44101));
  const result=await T.analyze(motion,quiet);
  assert.equal(result.analyzer.length,Math.ceil(44101*60/48000)*4);
  assert.ok(result.analyzer.every(n=>n===0));
  assert.deepEqual(result.cues,[]);
  assert.equal(result.bpm,0);
  for (const [k,band] of ['low','mid','high'].entries()) {
    const {analyzer,bpm}=await T.analyze(motion,pcm(48000,noise(band)));
    const sums=[0,0,0];
    for (let i=0;i<analyzer.length;i+=4) for (let j=0;j<3;j++) sums[j]+=analyzer[i+j];
    assert.equal(sums.indexOf(Math.max(...sums)),k,band);
    assert.equal(bpm,0);
  }
  for (const rate of [3000,8192,22050,44100,48000,96000,192000,48000.5]) {
    const a=new Float32Array(Math.round(rate*4)-11);
    const peaks=[];
    for (let i=0;i<8;i++) {
      const n=Math.round(i*rate*0.5)+17;
      peaks.push(n/rate);
      a[n]=1;
    }
    const input=pcm(rate,a,a.map(x=>-x));
    const {analyzer,cues,bpm}=await T.analyze(motion,input);
    assert.deepEqual(cues,peaks,'sample offsets at '+rate);
    assert.ok(Math.abs(bpm-120)<0.05);
    assert.equal(analyzer.length,Math.ceil(input.length*60/rate)*4);
    assert.ok(analyzer.every(v=>Number.isFinite(v) && v>=0 && v<=1));
    assert.deepEqual((await T.analyze(motion,pcm(rate,a))).analyzer,analyzer,'antiphase survives');
    const doc=T.project({...empty,analyzer,cues,bpm});
    assert.deepEqual(T.project(T.serialize(doc)),doc);
    motion.set(doc);
    assert.equal(motion.at('bound',peaks[0]-1e-10)[T.P.y],0);
    assert.equal(motion.at('bound',peaks[0])[T.P.y],10);
    assert.ok(motion.at('bound',peaks[0])[T.P.x]>30);
  }
  const noisy=noise('white',0.5);
  for (let j=0;j<6;j++) noisy[24000*j+71]=1;
  const detected=await T.analyze(motion,pcm(48000,noisy));
  assert.equal(detected.cues.length,6);
  assert.equal(detected.bpm,120);
  const broken=pcm(48000,new Float32Array([NaN,Infinity,-Infinity]));
  assert.deepEqual((await T.analyze(motion,broken)).analyzer,[0,0,0,0]);
  await assert.rejects(T.analyze(motion,pcm(1200,new Float32Array(8))),TypeError);
  await assert.rejects(T.analyze(motion,{sampleRate:48000,length:48000*3601,numberOfChannels:1}),RangeError);
}

async function cooperative() {
  // A virtual 5-minute input streams one bounded chunk at a time.
  const input={sampleRate:48000,length:48000*300-97,numberOfChannels:2,
    copyFromChannel(dst,channel,start) {
      assert.ok(dst.length<=48001);
      dst.fill(0);
      for (let j=17;j<dst.length;j+=24000) dst[j]=channel===0?1:-1;
    }
  };
  const cancel=new AbortController();
  await assert.rejects(T.analyze(motion,input,{signal:cancel.signal,progress(){cancel.abort();}}),{name:'AbortError'});
  const progress=[];
  let ran=false;
  const timer=setTimeout(()=>{ran=true;},0);
  const start=performance.now();
  const data=await T.analyze(motion,input,{progress:value=>{
    progress.push(value);
    if (value===0) {
      motion.set(empty,7*1024*1024); // grow memory with live analyzer scratch
      assert.equal(motion.sample('bound',0).count,1);
    }
  }});
  clearTimeout(timer);
  assert.ok(ran,'the host must be able to repaint during analysis');
  assert.equal(progress[0],0);
  assert.equal(progress.at(-1),1);
  assert.ok(progress.every((v,i)=>!i || v>=progress[i-1]));
  assert.equal(data.cues.length,600);
  assert.equal(data.bpm,120);
  assert.equal(data.cues[599],(599*24000+17)/48000);
  assert.equal(data.analyzer.length,72000);
  assert.equal(motion.sample('bound',0).count,1);
  console.log('PASS 5 min virtual stereo, 600 exact onsets, '+Math.round(performance.now()-start)+' ms');
}

function subtitles(){
  const srt='\uFEFF2\r\n00:01:00,412 --> 00:01:01,023\r\nА &amp; B\r\nстрока\r\n\r\n'+
    '1\r\n00:00:00,001 --> 00:00:02,984\r\n<i>Ink</i> &#9733;\r\n\r\n';
  assert.deepEqual(T.captions(srt),[
    {start:0.001,end:2.984,text:'Ink ★'},
    {start:60.412,end:61.023,text:'А & B\nстрока'}
  ]);
  const vtt='WEBVTT\n\nNOTE\n00:00.001 --> 00:00.010\nhide\n\n'+
    'id\n01:03.333334 --> 01:04.222 align:start position:50%\n<v Ada><c.blue>Hi</c> <01:03.6>&lt;3</v>\n\n'+
    '01:03.5 --> 01:10.0\nOverlap\n\n00:78.123 --> 01:10.001\nskip';
  assert.deepEqual(T.captions(vtt),[
    {start:63.333334,end:64.222,text:'Hi <3'},
    {start:63.5,end:70,text:'Overlap'}
  ]);
  assert.deepEqual(T.captions('missing\n\n00:10.01 --> 00:08.34\ninvalid'),[]);
}

async function transport(){
  // Model output latency without using any loudspeaker.
  class Clock {
    state='running'; currentTime=15; outputLatency=.23; baseLatency=.01;
    created=[];
    getOutputTimestamp(){return {contextTime:this.currentTime-.24,performanceTime:performance.now()-.24*1000};}
    createBufferSource() {
      const node={connect(){},disconnect(){},stop(){this.stopped=true;},start(...args){this.call=args;}};
      this.created.push(node);
      return node;
    }
    async close(){this.state='closed';}
  }
  globalThis.AudioContext=Clock;
  const sound=new T.Soundtrack(pcm(48000,new Float32Array(48000)));
  await sound.play(0.1);
  const ctx=sound.context;
  ctx.currentTime+=.18;
  assert.equal(sound.time(),.1);
  ctx.currentTime+=.3;
  assert.ok(Math.abs(sound.time()-.34)<.001);
  const frozen=sound.pause();
  ctx.currentTime+=1;
  assert.equal(sound.time(),frozen);
  await sound.seek(.5);
  assert.equal(sound.time(),.5);
  await sound.play(.25,{loop:.75});
  assert.equal(ctx.created.at(-1).loop,true);
  assert.equal(ctx.created.at(-1).loopEnd,.75);
  ctx.currentTime+=.24+.8;
  assert.ok(Math.abs(sound.time()-.3)<.001);
  await sound.seek(.15);
  assert.equal(ctx.created.at(-1).loopEnd,.75);
  await sound.play(.25,{loop:2});
  const scheduled=ctx.created.slice(-3);
  assert.deepEqual(scheduled.map(src=>src.call),[
    [ctx.currentTime,.25],[ctx.currentTime+1.75,0],[ctx.currentTime+3.75,0]
  ]);
  scheduled[1].onended();
  assert.ok(Math.abs(ctx.created.at(-1).call[0]-(ctx.currentTime+5.75))<1e-8);
  await sound.play(.75,{end:.95});
  assert.ok(Math.abs(ctx.created.at(-1).call[2]-.2)<1e-8);
  ctx.state='suspended';
  ctx.resume=()=>new Promise(()=>{});
  const pending=sound.play(.4);
  sound.pause();
  await pending;
  assert.equal(sound.playing,false);
  sound.dispose();
  await assert.rejects(sound.play());
  delete globalThis.AudioContext;
}
(async()=>{
  subtitles();
  await signalCases();
  await cooperative();
  await transport();
  motion.dispose();
  console.log('PASS Blood envelopes, filtered noise, stereo, cancellation, cue precision, clock and captions');
})().catch(err=>{console.error(err);process.exit(1);});

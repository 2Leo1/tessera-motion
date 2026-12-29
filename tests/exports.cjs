'use strict';
// node tests/exports.cjs [chromium webkit firefox] [--runtime] [--long]
// Requires Playwright browsers and ffmpeg/ffprobe on PATH. The test only
// renders original graphics, silence and two one-sample timing impulses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {join,resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {execFileSync} = require('node:child_process');
const playwright = require('playwright');

const folder = fs.mkdtempSync(join(os.tmpdir(),'tessera-exports-'));
const long = process.argv.includes('--long');
const runtime = process.argv.includes('--runtime') &&
  resolve(process.env.TESSERA_JS || join(__dirname,'../build/tessera.js'));
const browsers = process.argv.slice(2).filter(s => !s.startsWith('--'));
if (!browsers.length) browsers.push('chromium');
const encodeScript = join(__dirname,'../studio/exports.js');
const html = join(folder,'index.html');
fs.writeFileSync(html,'<!doctype html><meta charset="utf-8"><canvas width="192" height="96"></canvas>');

function decode(file,...args) {
  return execFileSync(process.env.FFMPEG || 'ffmpeg',
    ['-v','error','-xerror','-i',file,...args,'-'],{maxBuffer:64*1024*1024});
}
function metadata(file) {
  const json = execFileSync(process.env.FFPROBE || 'ffprobe',[
    '-v','error','-show_entries','stream=codec_name,codec_type,width,height,sample_rate,channels:'+
      'format=duration:frame=media_type,pts_time','-of','json',file]);
  return JSON.parse(json.toString());
}
function checkSound(file, info) {
  const stream = info.streams.find(x => x.codec_type==='audio');
  assert.equal(stream.codec_name,file.endsWith('.mp4') ? 'aac' : 'opus');
  assert.equal(+stream.sample_rate,48000);
  assert.equal(stream.channels,2);
  const bytes = decode(file,'-map','0:a:0','-t','2.125','-f','f32le');
  const stereo = new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
  assert.equal(stereo.length,2*102000);
  for (let c=0; c<2; c++) {
    let peak = 0;
    for (let i=0; i<stereo.length/2; i++) {
      if (Math.abs(stereo[i*2+c])>Math.abs(stereo[peak*2+c])) peak=i;
    }
    assert.ok(Math.abs(peak - (24000+c*48000)) <= 2,'Audio offset '+peak);
  }
}
function crc32(data) {
  let x = -1;
  for (const n of data) {
    x ^= n;
    for (let i=0; i<8; i++) x = (x>>>1) ^ ((x&1) ? 0xedb88320 : 0);
  }
  return ~x>>>0;
}
function checkZip(data,count) {
  const end = data.length-22;
  assert.equal(data.readUInt32LE(end),0x06054b50);
  assert.equal(data.readUInt16LE(end+10),count);
  let p = data.readUInt32LE(end+16), next = 0;
  assert.equal(p+data.readUInt32LE(end+12),end);
  for (let i=0; i<count; i++) {
    assert.equal(data.readUInt32LE(p),0x02014b50);
    const n = data.readUInt16LE(p+28), bytes = data.readUInt32LE(p+24);
    const name = data.subarray(p+46,p+46+n).toString();
    assert.equal(name,'frame-'+String(i).padStart(6,'0')+'.png');
    const local = data.readUInt32LE(p+42);
    assert.equal(local,next);
    assert.equal(data.readUInt32LE(local),0x04034b50);
    assert.equal(data.readUInt16LE(local+8),0);
    assert.equal(data.readUInt32LE(local+18),bytes);
    assert.equal(data.subarray(local+30,local+30+n).toString(),name);
    const frame = data.subarray(local+30+n,local+30+n+bytes);
    assert.equal(frame.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(data.readUInt32LE(p+16),crc32(frame));
    assert.equal(data.readUInt32LE(local+14),data.readUInt32LE(p+16));
    p += 46+n; next = local+30+n+bytes;
  }
  assert.equal(p,end);
  assert.equal(next,data.readUInt32LE(end+16));
}
function checkArtifact(file, options) {
  const {format,count,source,audio} = options;
  if (format==='zip') return checkZip(fs.readFileSync(file),count);
  const info = metadata(file);
  const v = info.streams.find(x => x.codec_type==='video');
  const want = {png:['png'],gif:['gif'],mp4:['h264'],webm:['vp8','vp9']};
  assert.ok(want[format].includes(v.codec_name),file);
  assert.equal(v.width,192); assert.equal(v.height,96);
  if (format!=='png') {
    const frames = info.frames.filter(x => x.media_type==='video');
    const length = source==='paint' ? 2.125 : 0.25;
    const fps = source==='paint' ? 30 : 24;
    const tolerance = {mp4:0.000002,webm:0.000101,gif:0.010001}[format];
    assert.equal(frames.length,count,file);
    assert.ok(Math.abs(+info.format.duration-length)<tolerance,'Container duration '+file);
    frames.forEach((f,i) => {
      assert.ok(Math.abs(+f.pts_time-i/fps)<tolerance,'Frame time '+i+' '+file);
    });
  }
  const pixels = decode(file,'-map','0:v:0','-fps_mode','passthrough',
    '-pix_fmt','rgba','-f','rawvideo');
  const stride = 192*96*4;
  assert.equal(pixels.length,count*stride);
  const lossless = format==='png'||format==='gif';
  const rgb = (at,expect,epsilon=0) => {
    for (let c=0; c<3; c++) assert.ok(Math.abs(pixels[at+c]-expect[c])<=epsilon,
      file+' · expected '+expect+' got '+[...pixels.subarray(at,at+3)]);
  };
  if (source==='paint' || source==='gl') {
    for (let i=0; i<count; i++) {
      const row = i*stride;
      // Coverage for level clipping, a changing patch and plain alpha.
      rgb(row+4*(8*192+8), [29,35,48], lossless ? 0 : 7);
      rgb(row+4*(8*192+40), i%2?[238,30,44]:[34,89,231],lossless ? 0 : 15);
      if (lossless) assert.equal(pixels[row+stride-1],0);
    }
  } else {
    assert.ok(pixels.some((v,i)=>i%4!==3 && v>150),'Scene blank');
    if (count>1) assert.notDeepEqual(pixels.subarray(0,stride),pixels.subarray(stride,stride*2));
  }
  assert.equal(info.streams.some(x=>x.codec_type==='audio'),audio,file);
  if (audio) checkSound(file,info);
}

async function exercise({runtimeLoaded,long}) {
  const T = globalThis.Tessera;
  const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
  const ok = (condition,msg) => { if (!condition) throw new Error(msg); };
  const error = async (fn,name) => {
    try { await fn(); } catch (e) { if (e.name===name) return; throw e; }
    throw new Error('Expected '+name);
  };
  const base = {canvas,fps:30,duration:2.125,start:0.5};
  const audio = new AudioBuffer({sampleRate:44100,numberOfChannels:2,length:44100*3});
  audio.getChannelData(0)[44100] = 0.95;
  audio.getChannelData(1)[88200] = 0.95;
  const silent = await T.formats(base), sound = await T.formats({...base,audio});
  ok(!sound.gif.ok && !sound.png.ok && !sound.zip.ok,'Sound would have been silently lost');
  ok(!(await T.formats({width:17})).mp4.ok,'Odd H.264 dimensions accepted');
  ok(!(await T.formats({fps:60})).gif.ok,'GIF too fast');
  ok(!(await T.formats({fps:60,duration:1800})).zip.ok,'ZIP limit');
  await error(() => T.formats({fps:0}), 'RangeError');
  await error(() => T.formats({width:8192,height:8192}), 'RangeError');
  function paint(t,index) {
    ctx.fillStyle = '#1d2330'; ctx.fillRect(0,0,192,96);
    ctx.fillStyle = index%2 ? '#ee1e2c' : '#2259e7'; ctx.fillRect(32,0,32,28);
    if (index>4) {
      const g = ctx.createLinearGradient(0,25,192,75+index);
      g.addColorStop(0,'#2ba5d6'); g.addColorStop(0.5,'#ffb96c'); g.addColorStop(1,'#43a474');
      ctx.fillStyle = g; ctx.fillRect(0,32,192,64);
    }
    ctx.fillStyle = '#fff'; ctx.fillRect(index*2,36,16,24);
    ctx.clearRect(176,80,16,16);
  }
  const opts = {...base,render:paint,format:'zip'};
  await error(() => T.exportMovie({...opts,format:'invalid'}), 'NotSupportedError');
  await error(() => T.exportMovie({...opts,audio}), 'NotSupportedError');
  await error(() => T.exportMovie({...opts,maxBytes:1}), 'RangeError');
  const pre = new AbortController();
  pre.abort();
  await error(() => T.exportMovie({...opts,signal:pre.signal}), 'AbortError');
  const pending = new AbortController();
  await error(() => T.exportMovie({...opts,signal:pending.signal,render() {
    setTimeout(() => pending.abort(),5);
    return new Promise(() => {});
  }}), 'AbortError');
  await error(() => T.exportMovie({...opts,render() { throw new TypeError('Render failure'); }}),'TypeError');
  const exact = [];
  await T.exportMovie({...opts,start:1/60,fps:60,duration:0.1,
    render(t,i) { exact.push(t); paint(t,i); }});
  ok(exact.length===6 && exact[5]===6/60,'Frame-aligned start rounded before a hold key');
  const result = [];
  async function save(source,c,draw,format) {
    const paintTest = source==='paint';
    const cfg = {canvas:c,start:paintTest?0.5:0,duration:paintTest?2.125:0.25,fps:paintTest?30:24};
    const withAudio = paintTest && sound[format].audio;
    const plan = paintTest ? silent : await T.formats(cfg);
    if (!plan[format].ok) {
      result.push({format,source,skip:plan[format].reason});
      return;
    }
    const count = format==='png' ? 1 : Math.ceil(cfg.duration*cfg.fps);
    const mid = new AbortController();
    if (paintTest && format!=='png') await error(() => T.exportMovie({...cfg,format,
      signal:mid.signal,render:draw,progress(value) { if (value>0) mid.abort(); }}),'AbortError');
    const seen = [];
    let last = -1;
    const blob = await T.exportMovie({...cfg,format,audio:withAudio ? audio : null,
      async render(t,i) {
        ok(i===seen.length && t===(cfg.start*cfg.fps+i)/cfg.fps,'Render departed from the timeline');
        seen.push(t);
        draw(t,i);
      },
      progress(value) {
        ok(value>=0 && value<=1 && value>=last,'Progress went backwards');
        last = value;
      }});
    ok(blob instanceof Blob && blob.size && last===1 && seen.length===count,'Incomplete export');
    ok(blob.type===({webm:'video/webm',mp4:'video/mp4',png:'image/png',gif:'image/gif',
      zip:'application/zip'})[format],'MIME');
    if ((format==='mp4' || format==='webm') && paintTest) {
      const video = document.createElement('video');
      if (video.canPlayType(blob.type)) {
        const url = URL.createObjectURL(blob);
        video.muted=true; video.playsInline=true; video.preload='auto';
        try {
          await new Promise((resolve,reject) => {
            const timer = setTimeout(() => reject(new Error('Seek timed out')),10000);
            video.onerror = () => { clearTimeout(timer); reject(new Error('Decoder rejected '+format)); };
            video.onloadedmetadata = () => { video.currentTime = 2.035; };
            video.onseeked = () => { clearTimeout(timer); resolve(); };
            video.src = url;
          });
          ok(Math.abs(video.currentTime-2.035)<0.04 && Math.abs(video.duration-cfg.duration)<0.05,
            'Duration or seeking');
        } finally {
          video.onerror = video.onloadedmetadata = video.onseeked = null;
          video.removeAttribute('src'); video.load();
          URL.revokeObjectURL(url);
        }
      }
    }
    const b64 = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    await window.storeArtifact(source,format,b64);
    result.push({source,format,count,audio:withAudio});
  }
  for (const fmt of ['png','zip','gif','mp4','webm']) await save('paint',canvas,paint,fmt);

  // The host may use a WebGL context whose drawing buffer expires at the
  // next presentation. Each export captures immediately after render().
  const gpu = Object.assign(document.createElement('canvas'),{width:192,height:96});
  document.body.append(gpu);
  const gl = gpu.getContext('webgl2',{preserveDrawingBuffer:false});
  if (gl) {
    gl.enable(gl.SCISSOR_TEST);
    const rect = (x,y,w,h,r,g,b,a) => {
      gl.scissor(x,y,w,h);
      gl.clearColor(r/255,g/255,b/255,a);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };
    const draw = (_,i) => {
      rect(0,0,192,96,29,35,48,1);
      if (i%2) rect(32,68,32,28,238,30,44,1);
      else rect(32,68,32,28,34,89,231,1);
      rect(176,0,16,16,0,0,0,0);
    };
    for (const fmt of ['png','zip','gif','mp4','webm']) await save('gl',gpu,draw,fmt);
  }
  if (runtimeLoaded) {
    for (const software of [false,true]) {
      const c = document.createElement('canvas');
      const engine = new T.Engine(c,{width:192,height:96,fps:24,duration:0.25,layers:[
        {shape:'disc',layout:'trefoil',count:60,radius:36,size:4,motion:'wave',links:'loop'},
        {shape:'cube',layout:'ring',motion:'orbit',count:5,size:8,radius:30},
        {shape:'knot',size:32,material:'satin',motion:'tumble',color:'#67edd1'}
      ]},{software,preserve:false});
      try {
        await engine.ready; engine.resize();
        for (const fmt of ['png','zip','gif','mp4','webm']) {
          const label = software ? 'software' : 'engine';
          await save(label,c,t => engine.render(t),fmt);
        }
      } finally { engine.dispose(); }
    }
  }
  if (long) {
    // A real 3:33 timeline. The end impulse and last 90 decoded frames catch
    // cumulative timestamp errors and invalid container indexes cheaply.
    const duration = 213, fps = 60;
    const audio = new AudioBuffer({sampleRate:48000,numberOfChannels:1,length:48000*duration});
    audio.getChannelData(0)[48123] = 0.95;
    audio.getChannelData(0)[48000*212+19999] = 0.95;
    const config = {canvas,duration,fps,audio};
    const support = await T.formats(config);
    for (const format of ['mp4','webm']) {
      if (!support[format].audio) {
        result.push({format,source:'long',skip:support[format].reason});
        continue;
      }
      const blob = await T.exportMovie({...config,format,render(t,i) {
        ctx.fillStyle = '#0b0c10'; ctx.fillRect(0,0,192,96);
        ctx.fillStyle = '#f6d8ff'; ctx.fillRect(i%176,48,16,24);
        ctx.fillStyle = i%2 ? '#ff3030' : '#70caff'; ctx.fillRect(0,0,16,16);
      }});
      const b64 = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      await window.storeArtifact('long',format,b64);
      result.push({format,source:'long',count:duration*fps,audio:true});
    }
  }
  return {result,gl:!!gl};
}
function checkLong(file,count) {
  const output = execFileSync(process.env.FFPROBE || 'ffprobe',[
    '-v','error','-select_streams','v','-show_entries','packet=pts_time','-of','csv=p=0',file]);
  const pts = output.toString().trim().split(/\s+/).map(Number).sort((a,b) => a-b);
  assert.equal(pts.length,count);
  pts.forEach((value,i) => {
    assert.ok(Math.abs(value-i/60)<=0.000051,'Accumulated timestamp error at frame '+i);
  });
  const samples = decode(file,'-map','0:a:0','-t','213','-f','f32le');
  const signal = new Float32Array(samples.buffer,samples.byteOffset,samples.length/4);
  assert.equal(signal.length,48000*213);
  for (const position of [48123,48000*212+19999]) {
    let peak = position-12000;
    for (let i=peak+1; i<position+12000; i++) if (Math.abs(signal[i])>Math.abs(signal[peak])) peak=i;
    assert.ok(Math.abs(peak-position)<=2,'Late audio pulse drifted by '+(peak-position));
  }
  const last = execFileSync(process.env.FFMPEG || 'ffmpeg',[
    '-v','error','-xerror','-ss','211.5','-i',file,'-map','0:v:0','-vf','crop=4:4:2:2',
    '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-']);
  assert.equal(last.length,90*48);
  for (let i=0; i<90; i++) assert.equal(last[i*48]>last[i*48+2],i%2===1,'Seek frame '+i);
}
async function run(name) {
  const browser = await playwright[name].launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror',e => errors.push(e.message));
    await page.goto(pathToFileURL(html).href);
    if (runtime) await page.addScriptTag({path:runtime});
    else await page.evaluate(() => { globalThis.Tessera = {}; });
    await page.addScriptTag({path:encodeScript});
    const path = (src,fmt) => join(folder,name+'-'+src+'.'+fmt);
    await page.exposeFunction('storeArtifact',(src,fmt,data) => {
      assert.match(src,/^(paint|gl|engine|software|long)$/);
      assert.match(fmt,/^(gif|mp4|webm|png|zip)$/);
      fs.writeFileSync(path(src,fmt),Buffer.from(data,'base64'));
    });
    const {result,gl} = await page.evaluate(exercise,{runtimeLoaded:!!runtime,long});
    if (!gl) console.log('SKIP '+name+' WebGL2 context unavailable');
    for (const record of result) {
      const {source,format,skip} = record;
      if (skip) { console.log('SKIP '+name+' '+source+' '+format+' '+skip); continue; }
      if (source==='long') checkLong(path(source,format),record.count);
      else checkArtifact(path(source,format),record);
    }
    assert.deepEqual(errors,[]);
    const files = result.filter(x => !x.skip).length;
    const audio = [...new Set(result.filter(x => x.audio).map(x => x.format))];
    console.log('PASS '+name+' · '+files+' files, frame timing, colors, alpha, seeking, cancellation, limits'+
      (audio.length ? ', A/V sync in '+audio.join(', ') : ''));
  } finally { await browser.close(); }
}
(async () => {
  try {
    for (const name of browsers) await run(name);
  } finally { fs.rmSync(folder,{recursive:true,force:true}); }
})().catch(err => { console.error(err); process.exitCode = 1; });

'use strict';
// Local performance probes for the same bundle, projects and CLI we ship.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {performance} = require('node:perf_hooks');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');

const root = path.resolve(__dirname, '..');
const workloads = ['01-solar-silk', '02-china-blue', '07-pollen-press', '08-folio'];
const targets = ['sample', 'webgl2', 'software', 'native'];
const browsers = ['webkit', 'chromium', 'firefox'];

function options(args) {
  const options = {
    build: path.join(root,'build'), only: targets, width: 640, height: 360,
    browsers: [process.platform === 'darwin' ? 'webkit' : 'chromium'],
    quick: false, json: false, requireGL: false,
  };
  function choose(value,list) {
    const picked = [...new Set(value.split(','))];
    if (picked.some(x => !list.includes(x))) throw new Error('Expected one or more of ' + list.join(', '));
    return picked;
  }
  for (let i=0; i<args.length; i++) {
    const arg = args[i];
    const value = () => {
      if (!args[++i] || args[i].startsWith('--')) throw new Error('Missing value for ' + arg);
      return args[i];
    };
    if (arg === '--quick') options.quick = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--require-gl') options.requireGL = true;
    else if (arg === '--only') options.only = choose(value(),targets);
    else if (arg === '--browser') options.browsers = choose(value(),browsers);
    else if (arg === '--build') options.build = path.resolve(value());
    else if (arg === '--against') options.against = path.resolve(value());
    else if (arg === '--size') {
      const match = /^(\d{1,4})x(\d{1,4})$/i.exec(value());
      if (!match || +match[1] < 192 || +match[1] > 3840 || +match[1]*9 !== +match[2]*16) {
        throw new Error('Use a 16:9 size from 192x108 through 3840x2160, e.g. --size 960x540');
      }
      options.width = +match[1];
      options.height = +match[2];
    } else throw new Error('Unknown option ' + arg + '. See --help');
  }
  if (options.against && !options.only.includes('native')) throw new Error('--against needs native');
  if (options.requireGL && !options.only.includes('webgl2')) throw new Error('--require-gl needs webgl2');
  return {...options, runs: options.quick ? 5 : 25, warmups: options.quick ? 1 : 3,
    nativeFrames: options.quick ? 2 : 8};
}

function fingerprint(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function timing(first, warm, samples) {
  const order = samples.slice().sort((a,b)=>a-b);
  if (!order.length || [...order,first,...warm].some(t=>!Number.isFinite(t) || t<0)) {
    throw new Error('Invalid timer reading');
  }
  const median = v => (v[Math.floor((v.length-1)/2)] + v[Math.floor(v.length/2)]) * .5;
  return {firstMs:first, warmupMs:warm, warmMedianMs:median(warm.slice().sort((a,b)=>a-b)),
    medianMs:median(order), p95Ms:order[Math.ceil(order.length*.95)-1], samplesMs:samples};
}

function series(run,settings) {
  const first = run(0,1);
  const warm = Array.from({length:settings.warmups},(_,i)=>run(i,settings.warmups));
  const measured = Array.from({length:settings.runs},(_,i)=>run(i,settings.runs));
  return timing(first,warm,measured);
}

function sample(settings,record) {
  const T = globalThis.Tessera;
  // Each ray produces exactly one segment, even at a count of one.
  for (const [count,repeats] of [[1,4096],[2000,16],[10000,4],[65536,1]]) {
    const start = performance.now();
    const scene = T.project({duration:6,layers:[{id:'arc', count, layout:'ring',
      motion:'orbit', spread:.25, links:'rays', phase:.125, radius:300, size:3}]});
    const m = new T.Motion(scene);
    const setupMs = performance.now()-start;
    try {
      let sum = 0;
      const stats = series((i,n)=>{
        const t0 = performance.now();
        let shot;
        for (let j=0; j<repeats; j++) {
          shot = m.sample('arc', 6 * (i + j/repeats) / n);
          sum += shot.instances[3] + shot.links[5];
        }
        const ms = (performance.now()-t0)/repeats;
        if (shot.count!==count || shot.segments!==count || !Number.isFinite(sum)) {
          throw new Error('Unexpected motion output for count ' + count);
        }
        return ms;
      },settings);
      record({backend:'sample', host:'node', instances:count, segments:count, batch:repeats,
        setupMs, stats, checksum:sum, wasmBytes:m.e.memory.buffer.byteLength});
    } finally { m.dispose(); }
  }
}

function native(settings,projects,exe,baseline,record) {
  for (const project of projects) {
    const scale = settings.width/(project.source.width || 1920);
    const args = ['bench',project.file,'--frames',String(settings.nativeFrames),
      '--scale',String(scale),'--quality','auto','--samples','1'];
    const target = (host,path) => ({host,path,ms:[],warnings:new Set()});
    const pair = baseline ? [target('baseline',baseline),target('cli',exe)] : [target('cli',exe)];
    let crc;
    function observe(t) {
      const begin = performance.now();
      const p = spawnSync(t.path,args,{encoding:'utf8', windowsHide:true});
      if (t.firstProcessMs===undefined) t.firstProcessMs = performance.now()-begin;
      if (p.error) throw p.error;
      if (p.status!==0) throw new Error(p.stderr || 'Native bench failed on '+project.name);
      const m = /CPU\s+(\d+) x (\d+)\s+(\d+) frames\s+([\d.]+) ms\/frame\s+[\d.]+ fps\s+RGB CRC32 (\d+)/.exec(p.stdout);
      if (!m || +m[1]!==settings.width || +m[2]!==settings.height || +m[3]!==settings.nativeFrames) {
        throw new Error('Unexpected bench result '+p.stdout);
      }
      if (crc!==undefined && crc!==m[5]) throw new Error('Native checksum changed for '+project.name);
      crc=m[5];
      if (p.stderr.trim()) t.warnings.add(p.stderr.trim());
      t.ms.push(Number(m[4]));
    }
    // Alternate which binary goes first to reduce bias from changing load.
    for (let i=0;i<1+settings.warmups+settings.runs;i++) {
      for (const t of i%2 ? pair.slice().reverse() : pair) observe(t);
    }
    for (const t of pair) {
      const n = settings.warmups+1;
      const stats = timing(t.ms[0],t.ms.slice(1,n),t.ms.slice(n));
      record({backend:'native',host:t.host,project:project.name,batch:settings.nativeFrames,
        firstProcessMs:t.firstProcessMs,stats,rgbCrc32:crc,warnings:[...t.warnings]});
    }
  }
}

// This function runs in the page. Timing stays inside the browser, excluding
// Playwright IPC. Both paths wait for a pixel from the actual output canvas.
async function draw({source,backend,width,height,runs,warmups}) {
  const T = globalThis.Tessera;
  const canvas = document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const before=performance.now();
  const engine=new T.Engine(canvas,source,{software:backend==='software',preserve:true});
  try {
    await engine.ready;
    const setupMs=performance.now()-before;
    if (engine.kind!==backend) return {skipped:'WebGL 2 unavailable. Engine selected '+engine.kind};
    const gl=engine.backend.gl;
    const ctx=engine.backend.ctx;
    const info={};
    if (gl) {
      const debug=gl.getExtension('WEBGL_debug_renderer_info');
      info.vendor=gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR);
      info.renderer=gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
      info.version=gl.getParameter(gl.VERSION);
      info.softwareIndicated=/SwiftShader|llvmpipe|softpipe|software rasterizer|lavapipe|Microsoft Basic Render/i.test(info.renderer);
      if (gl.drawingBufferWidth!==width || gl.drawingBufferHeight!==height) throw new Error('WebGL buffer size mismatch');
    }
    const warnings=new Set();
    const pixel=new Uint8Array(4);
    const duration=engine.scene.duration;
    const quality={quality:'auto',aa:false,trails:true};
    function check() {
      if (gl && (gl.isContextLost() || gl.getError()!==gl.NO_ERROR)) throw new Error('WebGL draw or readback failed');
    }
    function timed(time) {
      const t=performance.now();
      const result=engine.render(time,quality);
      if (gl) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
        gl.finish();
        gl.readPixels(width>>1,height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      } else {
        ctx.getImageData(width>>1,height>>1,1,1);
      }
      const elapsed=performance.now()-t;
      check();
      for (const w of result.warnings || []) warnings.add(w);
      return elapsed;
    }
    const first=timed(0);
    const block=n=>Array.from({length:n},(_,i)=>timed(duration*(i+.5)/n));
    const warm=block(warmups);
    const frames=block(runs);
    // Inspect complete images separately, after the timing window.
    function capture(time) {
      engine.render(time,quality);
      if (!gl) return ctx.getImageData(0,0,width,height).data;
      const data=new Uint8Array(width*height*4);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
      check();
      return data;
    }
    const a=capture(.175*duration), b=capture(.575*duration);
    let changedPixels=0;
    for (let i=0;i<a.length;i+=4) {
      if (a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2]) changedPixels++;
    }
    if (!changedPixels) throw new Error('The rendered frames are identical');
    return {setupMs,first,warm,frames,changedPixels,info,warnings:[...warnings]};
  } finally { engine.dispose(); }
}

async function browserRuns(settings,projects,bundle,report,record) {
  let pw;
  try { pw=require('playwright'); }
  catch { throw new Error('Install Playwright and its browser for rendering, or use --only sample,native'); }
  report.playwright=require('playwright/package.json').version;
  for (const name of settings.browsers) {
    const browser=await pw[name].launch({headless:true});
    try {
      const errors=[];
      const context=await browser.newContext({offline:true,serviceWorkers:'block'});
      const page=await context.newPage();
      page.on('pageerror',e=>errors.push(e.message));
      await page.setContent('<!doctype html><meta charset="utf-8">');
      await page.addScriptTag({path:bundle});
      // Privacy settings can quantize performance.now to a whole millisecond.
      // Report the observed step instead of inventing decimal precision.
      const clockStepMs=await page.evaluate(()=>{
        const begin=performance.now();
        let last=begin, step=Infinity;
        for (let i=0; i<200000 && last-begin<5; i++) {
          const t=performance.now();
          if (t>last) step=Math.min(step,t-last);
          last=t;
        }
        return Number.isFinite(step)?Number(step.toPrecision(3)):null;
      });
      const env={name,version:browser.version(),clockStepMs};
      report.browsers.push(env);
      for (const backend of ['webgl2','software']) {
        if (!settings.only.includes(backend)) continue;
        for (const {name:project,source} of projects) {
          const result=await page.evaluate(draw,{source,backend,width:settings.width,height:settings.height,
            runs:settings.runs,warmups:settings.warmups});
          if (errors.length) throw new Error(errors.join('\n'));
          if (result.skipped) {
            report.skipped.push({host:name,backend,reason:result.skipped});
            break;
          }
          if (backend==='webgl2') env.gl=result.info;
          const {setupMs,first,warm,frames,changedPixels,warnings}=result;
          record({host:name,backend,project,batch:1,setupMs,stats:timing(first,warm,frames),changedPixels,warnings});
        }
      }
    } finally { await browser.close(); }
  }
}

function display(report) {
  const {system,settings}=report;
  console.log(system.platform,system.arch,system.cpu,'· Node',system.node);
  console.log(settings.width+'×'+settings.height,'·',settings.runs,'observations ·',
    settings.warmups,settings.warmups===1?'warm-up batch':'warm-up batches','· ms per call or frame');
  for (const {name,version,gl,clockStepMs} of report.browsers) {
    const device = gl?' · '+gl.renderer+(gl.softwareIndicated?' (software indicated)':''):'';
    console.log(name,version+(clockStepMs?' · clock step '+clockStepMs+' ms':'')+device);
  }
  if (report.browsers.some(b=>b.gl)) console.log('WebGL includes finish + readback. Hardware acceleration depends on the environment.');
  const columns=[10,9,20,6,9,9,9,9,9];
  const format=a=>a.map((v,i)=>i<3?String(v).padEnd(columns[i]):String(v).padStart(columns[i])).join(' ');
  console.log(format(['Host','Backend','Workload','Batch','Setup','First','Warm','Median','p95']));
  for (const r of report.rows) {
    const s=r.stats;
    const step=report.browsers.find(b=>b.name===r.host)?.clockStepMs;
    const ms=v=>{
      if (!step) return v.toFixed(v<.01 ? 5 : 3);
      if (v===0) return '<'+step;
      return v.toFixed(Math.min(4,Math.max(0,Math.ceil(-Math.log10(step)))));
    };
    console.log(format([r.host,r.backend,r.project||r.instances+' + '+r.segments,r.batch,
      r.setupMs===undefined?'—':ms(r.setupMs),ms(s.firstMs),ms(s.warmMedianMs),ms(s.medianMs),ms(s.p95Ms)]));
  }
  if (report.rows.some(r=>r.batch>1)) console.log('Batch > 1 uses the mean per call in each batch.');
  if (settings.only.includes('native')) console.log('Each native batch warms one frame, then times the initial frames. Browser frames span the project.');
  if (settings.paired) console.log('Native pairs alternate order. The baseline uses --against, cli uses --build.');
  if (settings.quick) console.log('Quick mode is a smoke test. With five observations p95 is the maximum.');
  const warnings=new Set(report.rows.flatMap(r=>r.warnings || []));
  for (const w of warnings) console.log('Note ·',w==='gpuFX'?'The software backend omits per-layer glow.':w);
  for (const s of report.skipped) console.log('Skipped ·',s.host,s.backend,s.reason);
}

async function main() {
  const argv=process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('node tools/bench.cjs [--quick] [--size 640x360] [--browser webkit,chromium,firefox]\n'+
      '  [--only sample,webgl2,software,native] [--require-gl] [--json] [--build path] [--against baseline-build]\n'+
      'Use comma-separated subsets. Default browser is WebKit on macOS and Chromium elsewhere.');
    return;
  }
  const {build,against,...settings}=options(argv);
  settings.paired=!!against;
  const report={schemaVersion:1,system:{platform:os.platform(),release:os.release(),arch:os.arch(),
    cpu:os.cpus()[0]?.model||'unknown',logicalCpus:os.cpus().length,node:process.version},
    settings,browsers:[],sha256:{benchmark:fingerprint(fs.readFileSync(__filename))},rows:[],skipped:[]};
  const record=row=>report.rows.push(row);
  const bundle=path.join(build,'tessera.js');
  const executable=process.platform==='win32'?'tessera.exe':'tessera';
  const exe=path.join(build,executable);
  const web=settings.only.some(x=>x==='webgl2'||x==='software');
  const projects=web||settings.only.includes('native')?workloads.map(name=>{
    const file=path.join(root,'examples',name+'.tessera');
    const data=fs.readFileSync(file);
    report.sha256[name]=fingerprint(data);
    return {name,file,source:JSON.parse(data)};
  }):[];
  if (web || settings.only.includes('sample')) {
    report.sha256.bundle=fingerprint(fs.readFileSync(bundle));
    require(bundle);
    report.sha256.wasm=fingerprint(Buffer.from(globalThis.Tessera.binary,'base64'));
  }
  if (settings.only.includes('sample')) sample(settings,record);
  if (web) await browserRuns(settings,projects,bundle,report,record);
  if (settings.only.includes('native')) {
    report.sha256.native=fingerprint(fs.readFileSync(exe));
    const baseline=against && path.join(against,executable);
    if (baseline) report.sha256.baseline=fingerprint(fs.readFileSync(baseline));
    native(settings,projects,exe,baseline,record);
  }
  if (settings.json) console.log(JSON.stringify(report,null,2));
  else display(report);
  if (!report.rows.length || (settings.requireGL && report.skipped.length)) process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});

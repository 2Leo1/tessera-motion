// Offline, constant-rate capture. The caller owns the canvas and the timeline.
// Only codec I/O and container assembly live here. Nothing records wall time.
(function (T) {
  'use strict';

  const US = 1e6, RATE = 48000, MiB = 1048576;
  const types = {mp4:'video/mp4', webm:'video/webm', png:'image/png',
    zip:'application/zip', gif:'image/gif'};
  const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
  const size = part => part.size ?? part.byteLength;
  const bytes = (...values) => Uint8Array.of(...values);
  const u16 = n => bytes(n >>> 8,n);
  const u24 = n => bytes(n >>> 16,n >>> 8,n);
  const u32 = n => bytes(n >>> 24,n >>> 16,n >>> 8,n);
  const le16 = n => bytes(n,n >>> 8);
  const le32 = n => bytes(n,n >>> 8,n >>> 16,n >>> 24);
  const ascii = s => new TextEncoder().encode(s);
  function join(parts) {
    const out = new Uint8Array(parts.reduce((s,p) => s + p.byteLength,0));
    let offset = 0;
    for (const p of parts) {
      out.set(p,offset);
      offset += p.byteLength;
    }
    return out;
  }
  function unsupported(msg) { return new DOMException(msg,'NotSupportedError'); }
  function stopped() { return new DOMException('Export cancelled','AbortError'); }
  function timeout(msg) { return new DOMException(msg,'TimeoutError'); }
  function wait(promise, signal, ms = 0) {
    if (signal?.aborted) return Promise.reject(stopped());
    if (!signal && !ms) return promise;
    return new Promise((resolve,reject) => {
      let timer;
      function abort() { finish(reject,stopped()); }
      function finish(fn,value) {
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        fn(value);
      }
      signal?.addEventListener('abort',abort,{once:true});
      if (ms) timer = setTimeout(() => finish(reject,timeout('Encoder did not respond')),ms);
      Promise.resolve(promise).then(x => finish(resolve,x),e => finish(reject,e));
    });
  }

  // At most a few frames are in flight. Limit both retained payload and final
  // container size. Large completed pages are Blobs so the browser can page them.
  class Job {
    constructor(opts, plan) {
      Object.assign(this,plan);
      // A subrange starting on the frame grid must hit precisely the same
      // f64 timestamps as a full render, including at a hold-key boundary.
      const offset = this.start*this.fps, nearest = Math.round(offset);
      this.startFrame = Math.abs(offset-nearest) <= 4*Number.EPSILON*Math.max(1,offset)
        ? nearest : null;
      this.canvas = opts.canvas;
      this.render = opts.render;
      this.signal = opts.signal;
      this.progress = opts.progress;
      this.used = this.lastYield = 0;
      this.failure = null;
    }
    check() {
      if (this.signal?.aborted) throw stopped();
      if (this.failure) throw this.failure;
    }
    budget(n) {
      if (n > this.maxBytes) throw new RangeError('Export exceeds ' +
        Math.ceil(this.maxBytes/MiB) + ' MiB. Shorten the range or reduce resolution.');
    }
    add(n) {
      this.used += n;
      this.budget(this.used);
    }
    note(value) {
      this.progress?.(value);
      this.check();
    }
    async yield() {
      if (performance.now() - this.lastYield >= 14) {
        await new Promise(resolve => setTimeout(resolve,0));
        this.lastYield = performance.now();
      }
      this.check();
    }
    async draw(i) {
      this.check();
      const t = this.startFrame === null ? this.start+i/this.fps : (this.startFrame+i)/this.fps;
      const p = this.render(t,i);
      if (p?.then) await wait(p,this.signal);
      this.check();
      if (this.canvas.width !== this.width || this.canvas.height !== this.height)
        throw new RangeError('Canvas resized during export');
    }
    at(i) { return i === this.count ? this.durationUS : Math.round(i * US / this.fps); }
  }

  function options(opts) {
    const {canvas,fps=60,duration=1,start=0,audio=null,maxBytes=1024*MiB,bitrate,quality=0.85} = opts;
    const width = canvas?.width ?? opts.width ?? 1920;
    const height = canvas?.height ?? opts.height ?? 1080;
    if (![width,height].every(x => Number.isInteger(x) && x >= 1 && x <= 8192) || width*height > 33554432)
      throw new RangeError('Canvas must fit 8192 × 8192 and 32 megapixels');
    if (!Number.isFinite(fps) || fps < 1 || fps > 240) throw new RangeError('Use 1–240 fps');
    if (!Number.isFinite(duration) || duration < 0.000001 || duration > 3600 ||
        !Number.isFinite(start) || start < 0 || !Number.isSafeInteger(Math.round((start+duration)*fps))) throw new RangeError('Invalid export time range');
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 0x7fffffff)
      throw new RangeError('Invalid output byte limit');
    if (!Number.isFinite(quality) || quality < 0 || quality > 1)
      throw new RangeError('Quality must be 0–1');
    const durationUS = Math.round(duration*US);
    const bits = bitrate ?? clamp(Math.round(width * height * fps * (0.045 + 0.19*quality*quality)),
                                  1200000,150000000);
    if (!Number.isInteger(bits) || bits < 1000 || bits > 1000000000) throw new RangeError('Invalid bitrate');
    let count = Math.max(1,Math.ceil(duration * fps - 1e-9));
    if (count > 1 && Math.round((count-1)*US/fps) >= durationUS) count--;
    return {width,height,fps,start,duration,durationUS,count,audio,maxBytes,bitrate:bits};
  }

  // The actual browser and OS can enable different codecs even for identical
  // user agents. Query the encoder with the exact resolution and target rate.
  async function supported(encoder, configs) {
    if (!encoder?.isConfigSupported) return null;
    for (const cfg of configs) {
      try {
        if ((await wait(encoder.isConfigSupported(cfg),null,5000)).supported) return cfg;
      } catch (e) { if (e.name === 'TimeoutError') return null; }
    }
    return null;
  }
  function videoConfigs(format,o) {
    const {width,height,fps,bitrate} = o;
    const common = {width,height,framerate:fps,bitrate,latencyMode:'quality',alpha:'discard'};
    if (format === 'webm') {
      const rate = width*height*fps;
      const level = rate <= 36864000 ? '31' : rate <= 83558400 ? '40' :
        rate <= 160432128 ? '41' : rate <= 311951360 ? '50' : rate <= 588251136 ? '51' : '62';
      // Prefer VP8 for deterministic frame delivery. Some VP9 encoders skip
      // frames under bitrate pressure, even with latencyMode set to quality.
      return ['vp8','vp09.00.' + level + '.08'].map(codec => ({...common,codec}));
    }
    const blocks = Math.ceil(width/16)*Math.ceil(height/16);
    const level = [
      ['1f',3600,108000,17500000], ['28',8192,245760,25000000],
      ['2a',8704,522240,62500000], ['33',36864,983040,300000000],
      ['34',36864,2073600,300000000], ['3c',139264,4177920,300000000],
      ['3e',139264,16711680,1000000000]
    ].find(([,frames,rate,bits]) => blocks <= frames && blocks*fps <= rate && bitrate <= bits);
    if (!level) return [];
    return ['6400','4d00','4200'].map(profile => ({...common,
      codec:'avc1.' + profile + level[0],avc:{format:'avc'}}));
  }
  async function plan(format, o) {
    const fail = reason => ({ok:false,audio:false,reason,codec:''});
    if (format === 'gif' || format === 'zip' || format === 'png') {
      if (o.audio) return fail('This format has no audio track');
      if (format === 'gif' && o.fps > 50) return fail('Use 50 fps or less for GIF');
      if (format === 'gif' && o.width*o.height > 4096*4096)
        return fail('Use at most 16 megapixels for GIF');
      if (format === 'zip' && o.count > 65535) return fail('Use up to 65,535 frames per ZIP file');
      return {ok:true,audio:false,reason:'',codec:format === 'gif' ? 'GIF89a' : 'PNG'};
    }
    if (!globalThis.VideoFrame || !globalThis.VideoEncoder) return fail('WebCodecs video encoder unavailable');
    if (format === 'mp4' && (o.width%2 || o.height%2)) return fail('H.264 requires even dimensions');
    const video = await supported(globalThis.VideoEncoder,videoConfigs(format,o));
    if (!video) return fail((format==='mp4' ? 'H.264' : 'VP9 / VP8')+' unavailable for these dimensions and frame rate');
    let sound = null;
    if (o.audio) {
      if (!globalThis.AudioEncoder || !globalThis.AudioData ||
          (format==='mp4' && !globalThis.AudioDecoder)) return fail('WebCodecs audio encoder unavailable');
      const channels = o.audio.numberOfChannels;
      if (!(channels===1 || channels===2) || !Number.isFinite(o.audio.sampleRate) ||
          o.audio.sampleRate < 8000 || o.audio.sampleRate > 192000 ||
          typeof o.audio.getChannelData !== 'function') return fail('Use a mono or stereo AudioBuffer');
      const key = format==='mp4' ? {codec:'mp4a.40.2',aac:{format:'aac'}} :
        {codec:'opus',opus:{format:'opus',frameDuration:20000}};
      sound = await supported(globalThis.AudioEncoder,[channels===1 ? 96000 : 192000,128000]
        .map(bitrate => ({...key,numberOfChannels:channels,sampleRate:RATE,bitrate})));
      if (!sound) return fail((format==='mp4' ? 'AAC' : 'Opus')+' encoder unavailable');
    }
    const label = format==='mp4' ? 'H.264' : video.codec === 'vp8' ? 'VP8' : 'VP9';
    return {ok:true,audio:!!sound,reason:'',codec:label+(sound ? (format==='mp4' ? ' + AAC' : ' + Opus') : ''),
      video,sound};
  }
  async function formats(opts = {}) {
    const o = options(opts);
    const rows = await Promise.all(Object.keys(types).map(async format => {
      const {ok,audio,reason,codec} = await plan(format,o);
      return [format,{ok,audio,reason,codec}];
    }));
    return Object.fromEntries(rows);
  }

  // PNG data is already compressed. A ZIP with stored entries lets editors open
  // a sequence without extra recovery steps or a loss of alpha precision.
  async function snapshot(job) {
    const canvas = job.canvas;
    const capture = canvas.convertToBlob ? canvas.convertToBlob({type:types.png}) :
      new Promise(resolve => canvas.toBlob(resolve,types.png));
    const blob = await wait(capture,job.signal,60000);
    if (!blob?.size || blob.type !== types.png) throw unsupported('PNG encoding failed');
    job.add(blob.size);
    return blob;
  }
  async function sequence(job, single) {
    if (single) {
      await job.draw(0);
      return snapshot(job);
    }
    const parts = [], directory = [];
    const table = new Uint32Array(256);
    for (let n=0; n<256; n++) {
      let x = n;
      for (let i=0; i<8; i++) x = (x>>>1) ^ ((x&1) ? 0xedb88320 : 0);
      table[n] = x;
    }
    let offset = 0, centralBytes = 0;
    for (let i=0; i<job.count; i++) {
      await job.draw(i);
      const blob = await snapshot(job);
      const raw = new Uint8Array(await wait(blob.arrayBuffer(),job.signal));
      let crc = ~0;
      for (let n=0; n<raw.length; n++) crc = (crc>>>8) ^ table[(crc^raw[n])&255];
      const name = ascii('frame-' + String(i).padStart(6,'0') + '.png');
      // DOS timestamp 1980-01-01. Same frames yield the same archive metadata.
      const fields = join([le16(20),le16(0),le16(0),le16(0),le16(33),
        le32(~crc),le32(blob.size),le32(blob.size),le16(name.length),le16(0)]);
      const local = join([le32(0x04034b50),fields,name]);
      const central = join([le32(0x02014b50),le16(20),fields,new Uint8Array(10),le32(offset),name]);
      parts.push(local,blob);
      directory.push(central);
      offset += local.length + blob.size;
      centralBytes += central.length;
      job.add(local.length+central.length);
      job.note(0.99*(i+1)/job.count);
      await job.yield();
    }
    job.add(22);
    const end = join([le32(0x06054b50),le32(0),le16(job.count),le16(job.count),
      le32(centralBytes),le32(offset),le16(0)]);
    return new Blob([...parts,join(directory),end],{type:types.zip});
  }

  // First try an exact palette. For photographs and gradients build a 5-bit
  // RGB histogram with summed-volume tables. Splitting the box with the
  // largest squared error keeps flat artwork crisp while preserving gradients.
  class Quantizer {
    constructor(pixels) {
      this.index = new Uint8Array(pixels);
      this.palette = new Uint8Array(256*3);
      this.labels = new Uint8Array(33**3);
      this.tables = Array.from({length:5},() => new Float64Array(33**3));
    }
    exact(rgba) {
      const lookup = new Map();
      for (let i=0,j=0; i<rgba.length; i+=4,j++) {
        if (rgba[i+3] < 128) { this.index[j] = 0; continue; }
        const rgb = (rgba[i]<<16) | (rgba[i+1]<<8) | rgba[i+2];
        let k = lookup.get(rgb);
        if (!k) {
          if (lookup.size === 255) return 0;
          k = lookup.size+1;
          lookup.set(rgb,k);
          this.palette[3*k] = rgba[i];
          this.palette[3*k+1] = rgba[i+1];
          this.palette[3*k+2] = rgba[i+2];
        }
        this.index[j] = k;
      }
      return 1+lookup.size;
    }
    table(rgba) {
      const [w,r,g,b,s] = this.tables;
      for (const t of this.tables) t.fill(0);
      for (let i=0; i<rgba.length; i+=4) if (rgba[i+3]>=128) {
        const x = rgba[i], y = rgba[i+1], z = rgba[i+2];
        const k = 1123 + (x>>>3)*1089 + (y>>>3)*33 + (z>>>3);
        w[k]++; r[k]+=x; g[k]+=y; b[k]+=z; s[k]+=x*x+y*y+z*z;
      }
      for (const t of this.tables) {
        for (let x=1089; x<=32*1089; x+=1089) {
          for (let y=33; y<=32*33; y+=33) {
            let line = 0;
            for (let k=x+y+1; k<=x+y+32; k++) {
              line += t[k];
              t[k] = line + t[k-33] + t[k-1089] - t[k-1122];
            }
          }
        }
      }
    }
    measure(c) {
      const [a,b,d,e,f,g] = c;
      const lo = a*1089, hi = b*1089, bot = d*33, top = e*33;
      const corner = t => t[hi+top+g] - t[lo+top+g] - t[hi+bot+g] + t[lo+bot+g]
                        - t[hi+top+f] + t[lo+top+f] + t[hi+bot+f] - t[lo+bot+f];
      const w = corner(this.tables[0]);
      const x = corner(this.tables[1]), y = corner(this.tables[2]), z = corner(this.tables[3]);
      const error = w ? corner(this.tables[4])-(x*x+y*y+z*z)/w : 0;
      return {c,w,x,y,z,error};
    }
    split(box) {
      const c = box.c.slice();
      let low, high, score = Infinity;
      for (let axis=0; axis<6; axis+=2) {
        const a = c[axis], b = c[axis+1];
        for (let m=a+1; m<b; m++) {
          c[axis+1] = m;
          const first = this.measure(c);
          if (!first.w || first.w === box.w) continue;
          c[axis] = m;
          c[axis+1] = b;
          const second = this.measure(c);
          c[axis] = a;
          const err = first.error + second.error;
          if (err < score) {
            score = err;
            low = first; high = second;
            low.c = box.c.slice(); low.c[axis+1] = m;
            high.c = box.c.slice(); high.c[axis] = m;
          }
        }
        c[axis] = a;
        c[axis+1] = b;
      }
      return low && [low,high];
    }
    quantize(rgba) {
      this.palette.fill(0);
      const exact = this.exact(rgba);
      if (exact) return exact;
      this.table(rgba);
      const boxes = [this.measure([0,32,0,32,0,32])];
      while (boxes.length < 255) {
        let n = 0;
        for (let i=1; i<boxes.length; i++) if (boxes[i].error > boxes[n].error) n=i;
        if (boxes[n].error <= 0) break;
        const halves = this.split(boxes[n]);
        if (!halves) { boxes[n].error = 0; continue; }
        boxes[n] = halves[0];
        boxes.push(halves[1]);
      }
      for (let k=1; k<=boxes.length; k++) {
        const {c,w,x,y,z} = boxes[k-1];
        this.palette[k*3] = Math.round(x/w);
        this.palette[k*3+1] = Math.round(y/w);
        this.palette[k*3+2] = Math.round(z/w);
        for (let a=c[0]+1; a<=c[1]; a++) for (let b=c[2]+1; b<=c[3]; b++) {
          const base = a*1089 + b*33;
          this.labels.fill(k,base+c[4]+1,base+c[5]+1);
        }
      }
      for (let i=0,j=0; i<rgba.length; i+=4,j++) {
        this.index[j] = rgba[i+3] < 128 ? 0 :
          this.labels[1123+(rgba[i]>>>3)*1089+(rgba[i+1]>>>3)*33+(rgba[i+2]>>>3)];
      }
      return boxes.length+1;
    }
  }

  class LZW {
    constructor(pixels) {
      this.dict = new Uint32Array(1<<20);
      this.epoch = 0;
      this.buffer = new Uint8Array(Math.ceil(pixels*2.15)+32);
    }
    encode(indices, minBits) {
      const clear = 1<<minBits, end = clear+1;
      const dict = this.dict, out = this.buffer;
      let pos = 2, sub = 1, n = 0, bits = 0, next, width, epoch;
      out[0] = minBits;
      const put = byte => {
        out[pos++] = byte;
        if (pos-sub === 256) { out[sub] = 255; sub=pos++; }
      };
      const write = code => {
        bits |= code<<n;
        n += width;
        while (n>=8) { put(bits&255); bits >>>= 8; n-=8; }
      };
      const reset = () => {
        if (++this.epoch === 1<<20) { this.epoch=1; dict.fill(0); }
        epoch = this.epoch;
        width = minBits+1;
        next = end+1;
      };
      reset();
      write(clear);
      let prev = indices[0];
      for (let i=1; i<indices.length; i++) {
        const sym = indices[i], key = (prev<<8)|sym, code = dict[key];
        if ((code>>>12) === epoch) { prev = code&4095; continue; }
        write(prev);
        if (next === 4096) { write(clear); reset(); }
        else {
          if (next === 1<<width) width++;
          dict[key] = (epoch<<12) | next++;
        }
        prev = sym;
      }
      write(prev);
      if (next === 1<<width && width<12) width++;
      write(end);
      if (n) put(bits&255);
      out[sub] = pos-sub-1;
      if (pos>sub+1) out[pos++] = 0;
      return out.subarray(0,pos);
    }
  }

  async function gif(job) {
    const {width:w,height:h,count,canvas} = job;
    const aux = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w,h) :
      Object.assign(document.createElement('canvas'),{width:w,height:h});
    const ctx = aux.getContext('2d',{willReadFrequently:true});
    if (!ctx) throw unsupported('Cannot read GIF pixels');
    ctx.globalCompositeOperation = 'copy';
    const quant = new Quantizer(w*h), lzw = new LZW(w*h);
    const header = join([ascii('GIF89a'),le16(w),le16(h),bytes(0x70,0,0,0x21,0xff,11),
      ascii('NETSCAPE2.0'),bytes(3,1,0,0,0)]);
    const parts = [header];
    job.add(header.length+1);
    // Keep centisecond rounding error out of later frames.
    const total = Math.max(2*count,Math.round(job.duration*100));
    let clock = 0;
    for (let i=0; i<count; i++) {
      await job.draw(i);
      ctx.drawImage(canvas,0,0);
      const rgba = ctx.getImageData(0,0,w,h).data;
      const colors = quant.quantize(rgba);
      const bits = Math.max(1,Math.ceil(Math.log2(colors)));
      const next = i===count-1 ? total :
        clamp(Math.round((i+1)*100/job.fps),clock+2,total-2*(count-i-1));
      const tag = join([bytes(0x21,0xf9,4,9),le16(next-clock),bytes(0,0,0x2c),le32(0),
        le16(w),le16(h),bytes(0x80 | (bits-1))]);
      const palette = quant.palette.subarray(0,3<<bits);
      const data = lzw.encode(quant.index,Math.max(2,bits));
      job.add(tag.length+palette.length+data.length);
      parts.push(new Blob([tag,palette,data]));
      clock = next;
      job.note(0.99*(i+1)/count);
      await job.yield();
    }
    parts.push(bytes(0x3b));
    return new Blob(parts,{type:types.gif});
  }

  // Protect the graphics driver from unbounded frame queues. The dequeue
  // event is optional in older implementations, so keep a timeout fallback.
  async function capacity(encoder, job, limit) {
    const until = performance.now() + 60000;
    while (encoder.encodeQueueSize >= limit) {
      job.check();
      if (performance.now() > until) throw timeout('Encoder queue stalled');
      await new Promise(resolve => {
        function done() {
          encoder.removeEventListener('dequeue',done);
          clearTimeout(timer);
          resolve();
        }
        const timer = setTimeout(done,15);
        encoder.addEventListener('dequeue',done,{once:true});
      });
    }
    job.check();
  }
  function release(encoder) {
    if (encoder && encoder.state !== 'closed') encoder.close();
  }
  function submitAudio(encoder, data, channels, start) {
    const frame = new AudioData({format:'f32-planar',sampleRate:RATE,numberOfChannels:channels,
      numberOfFrames:data.length/channels,timestamp:Math.round(start*US/RATE),data});
    try { encoder.encode(frame); } finally { frame.close(); }
  }
  function view(source) {
    return ArrayBuffer.isView(source) ?
      new Uint8Array(source.buffer,source.byteOffset,source.byteLength) : new Uint8Array(source);
  }
  function dataOf(chunk, job) {
    job.add(chunk.byteLength);
    const out = new Uint8Array(chunk.byteLength);
    chunk.copyTo(out);
    return out;
  }

  // WebCodecs can timestamp the first AAC packet at zero even when its native
  // encoder first emits priming samples. Measure that pipeline once with an
  // isolated impulse. None of the probe samples enter the user's media.
  const delays = new Map();
  async function aacDelay(config, job) {
    const key = JSON.stringify(config);
    if (delays.has(key)) return delays.get(key);
    const channels = config.numberOfChannels;
    let peak = 0, index = -1, cursor = 0;
    const error = e => { job.failure ??= e; };
    const decoder = new AudioDecoder({error,output(frame) {
      try {
        const a = new Float32Array(frame.numberOfFrames);
        frame.copyTo(a,{planeIndex:0,format:'f32-planar'});
        for (let i=0; i<a.length; i++) {
          const value = Math.abs(a[i]);
          if (value > peak) { peak=value; index=cursor+i; }
        }
        cursor += a.length;
      } catch (e) { error(e); } finally { frame.close(); }
    }});
    let encoder;
    try {
      encoder = new AudioEncoder({error,output(chunk,meta) {
        try {
          if (meta.decoderConfig) decoder.configure(meta.decoderConfig);
          decoder.decode(chunk);
        } catch (e) { error(e); }
      }});
      encoder.configure(config);
      const pulse = 1536;
      for (let i=0; i<5; i++) {
        const data = new Float32Array(1024*channels);
        if (i===1) for (let c=0; c<channels; c++) data[1024*c+512] = 0.95;
        submitAudio(encoder,data,channels,i*1024);
      }
      await wait(encoder.flush(),job.signal,15000);
      job.check();
      await wait(decoder.flush(),job.signal,15000);
      job.check();
      const delay = index-pulse;
      if (peak < 0.05 || delay < 0 || delay > 8192) throw unsupported('AAC timing check failed');
      delays.set(key,delay);
      return delay;
    } finally { release(encoder); release(decoder); }
  }

  // Offline fractional-delay resampling. A short windowed-sinc table keeps the
  // audio path bounded even for long files, without constructing a second clip.
  function readAudio(job) {
    const {audio,start,durationUS} = job;
    const channels = audio.numberOfChannels;
    const src = Array.from({length:channels},(_,i) => audio.getChannelData(i));
    const total = Math.round(durationUS*RATE/US);
    const origin = start*audio.sampleRate;
    const ratio = audio.sampleRate/RATE;
    const nearest = Math.round(origin);
    if (ratio===1 && Math.abs(origin-nearest)<1e-6) {
      return (offset,n) => {
        const out = new Float32Array(channels*n);
        const limit = Math.min(nearest+total,nearest+offset+n);
        for (let c=0; c<channels; c++) out.set(src[c].subarray(nearest+offset,limit),n*c);
        return out;
      };
    }
    const half = Math.ceil(12*Math.max(1,ratio)), width = half*2, phases = 512;
    const table = new Float32Array(width*(phases+1));
    const cutoff = Math.min(1,1/ratio);
    for (let p=0; p<=phases; p++) {
      let sum = 0;
      for (let k=0; k<width; k++) {
        const x = k-half+1-p/phases;
        const u = Math.PI*x*cutoff;
        const v = (u===0 ? 1 : Math.sin(u)/u)*(0.5+0.5*Math.cos(Math.PI*x/half));
        sum += v;
        table[p*width+k] = v;
      }
      for (let k=0; k<width; k++) table[p*width+k] /= sum;
    }
    return (offset,n) => {
      const out = new Float32Array(channels*n);
      for (let i=0; i<n && offset+i<total; i++) {
        const pos = origin+(offset+i)*ratio, sample = Math.floor(pos);
        if (sample >= src[0].length) break;
        const p = Math.round((pos-sample)*phases)*width;
        const base = sample-half+1;
        const lo = Math.max(0,-base), hi = Math.min(width,src[0].length-base);
        for (let c=0; c<channels; c++) {
          let y = 0;
          for (let k=lo; k<hi; k++) y += src[c][base+k] * table[p+k];
          out[c*n+i] = y;
        }
      }
      return out;
    };
  }
  async function audioTrack(job, config) {
    const aac = config.codec === 'mp4a.40.2';
    const samples = Math.max(1,Math.round(job.durationUS*RATE/US));
    const channels = config.numberOfChannels;
    const frames = aac ? 1024 : 960;
    const track = {config,channels,samples,frames,packets:[],desc:null,delay:0};
    if (aac) track.delay = await aacDelay(config,job);
    const read = readAudio(job);
    const error = e => { job.failure ??= e; };
    const encoder = new AudioEncoder({error,output(chunk,meta) {
      try {
        job.check();
        const bytes = meta.decoderConfig?.description;
        if (bytes && !track.desc) track.desc = view(bytes).slice();
        if (chunk.type !== 'key') throw unsupported('Unsupported audio packet type');
        track.packets.push(dataOf(chunk,job));
      } catch (e) { error(e); }
    }});
    try {
      encoder.configure(config);
      // A final packet of silence makes room for the delayed tail. The muxer
      // trims both ends to exactly the selected range.
      const end = samples + (aac ? track.delay : 960);
      for (let pos=0; pos<end; pos+=frames) {
        await capacity(encoder,job,16);
        submitAudio(encoder,read(pos,frames),channels,pos);
        if (pos%(32*frames)===0) {
          job.note(0.1*pos/end);
          await job.yield();
        }
      }
      await wait(encoder.flush(),job.signal,60000);
      job.check();
    } finally { release(encoder); }
    if (!aac) {
      if (!track.desc || track.desc.length < 19 || track.desc[0] !== 79)
        throw unsupported('Missing OpusHead');
      track.delay = track.desc[10] | track.desc[11]<<8;
    }
    if (!track.desc?.length) throw unsupported('Missing audio configuration');
    const expected = Math.ceil((track.delay+samples)/frames);
    if (track.packets.length < expected) throw unsupported('Encoder cut the audio short');
    track.packets.length = expected;
    job.note(0.1);
    return track;
  }

  // RFC 6386 VP8 decoders may force studio-range BT.601 even if container
  // metadata says full-range. Supply matching I420 planes at the codec edge.
  function vp8Frame(job) {
    const {width:w,height:h} = job;
    const surface = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w,h) :
      Object.assign(document.createElement('canvas'),{width:w,height:h});
    const ctx = surface.getContext('2d',{alpha:false,willReadFrequently:true});
    if (!ctx) throw unsupported('Cannot read WebM pixels');
    ctx.globalCompositeOperation = 'copy';
    const width = (w+1) & ~1, height = (h+1) & ~1;
    const uv = width*height/4;
    const yuv = new Uint8Array(width*height+2*uv);
    const colorSpace = {matrix:'bt470bg',transfer:'iec61966-2-1',primaries:'bt709',fullRange:false};
    return options => {
      ctx.drawImage(job.canvas,0,0);
      const data = ctx.getImageData(0,0,w,h).data;
      let u=width*height, v=u+uv;
      for (let y=0; y<h; y+=2) {
        const row = y*w, next = Math.min(row+w,(h-1)*w);
        for (let x=0; x<w; x+=2) {
          const i = row+x, j = next+x, step = x+1<w ? 1 : 0;
          const a=i*4, b=(i+step)*4, c=j*4, d=(j+step)*4;
          const ra=data[a],ga=data[a+1],ba=data[a+2],rb=data[b],gb=data[b+1],bb=data[b+2];
          const rc=data[c],gc=data[c+1],bc=data[c+2],rd=data[d],gd=data[d+1],bd=data[d+2];
          const k = y*width+x;
          yuv[k]         = (66*ra+129*ga+25*ba+4224)>>8;
          yuv[k+1]       = (66*rb+129*gb+25*bb+4224)>>8;
          yuv[k+width]   = (66*rc+129*gc+25*bc+4224)>>8;
          yuv[k+width+1] = (66*rd+129*gd+25*bd+4224)>>8;
          const r=ra+rb+rc+rd, g=ga+gb+gc+gd, bsum=ba+bb+bc+bd;
          yuv[u++] = (-38*r-74*g+112*bsum+131584)>>10;
          yuv[v++] = (112*r-94*g-18*bsum+131584)>>10;
        }
      }
      return new VideoFrame(yuv,{...options,format:'I420',codedWidth:width,codedHeight:height,colorSpace,
        visibleRect:{x:0,y:0,width:w,height:h},displayWidth:w,displayHeight:h});
    };
  }

  async function movie(job, format, encoding) {
    const {video,sound} = encoding;
    const audio = sound ? await audioTrack(job,sound) : null;
    const track = {config:video,description:null,color:null};
    const mux = format === 'mp4' ? new MP4(job,track,audio) : new WebM(job,track,audio);
    const error = e => { job.failure ??= e; };
    const capture = video.codec === 'vp8' ? vp8Frame(job) : options => new VideoFrame(job.canvas,options);
    const seen = new Uint8Array(job.count);
    let received = 0;
    const encoder = new VideoEncoder({error,output(chunk,meta) {
      try {
        job.check();
        const index = Math.round(chunk.timestamp*job.fps/US);
        if (index<0 || index>=job.count || seen[index] || Math.abs(chunk.timestamp-job.at(index))>2)
          throw unsupported('Encoder changed video timestamps');
        seen[index] = 1;
        const cfg = meta.decoderConfig;
        if (cfg?.description) {
          const next = view(cfg.description);
          const desc = track.description;
          if (!desc) track.description = next.slice();
          else if (desc.length!==next.length || desc.some((b,i) => b!==next[i]))
            throw unsupported('Encoder changed stream configuration');
        }
        track.color ??= cfg?.colorSpace;
        const key = chunk.type === 'key';
        if (received===0 && (!key || index!==0)) throw unsupported('No initial keyframe');
        mux.push(index,key,dataOf(chunk,job));
        received++;
      } catch (e) { error(e); }
    }});
    const interval = Math.max(1,Math.round(job.fps*2));
    const limit = clamp(Math.floor(8*MiB/(job.width*job.height)),2,8);
    try {
      encoder.configure(video);
      for (let i=0; i<job.count; i++) {
        await capacity(encoder,job,limit);
        await job.draw(i);
        const frame = capture({alpha:'discard',timestamp:job.at(i),
          duration:job.at(i+1)-job.at(i)});
        try { encoder.encode(frame,{keyFrame:i%interval===0}); }
        finally { frame.close(); }
        job.note((audio ? 0.1 : 0)+(audio ? 0.88 : 0.98)*(i+1)/job.count);
        await job.yield();
      }
      await wait(encoder.flush(),job.signal,60000);
      job.check();
    } finally { release(encoder); }
    if (received !== job.count) throw unsupported('Encoder dropped frames ('+received+'/'+job.count+')');
    job.note(0.99);
    return mux.finish();
  }

  // ISO BMFF. Interleave half-second chunks, write moov before mdat, keep
  // timestamps in microseconds, and honor encoder presentation order.
  const matrix = join([u32(65536),u32(0),u32(0),u32(0),u32(65536),u32(0),u32(0),u32(0),u32(0x40000000)]);
  const full = (name,version,flags,...parts) => box(name,bytes(version),u24(flags),...parts);
  function box(name,...parts) {
    const n = parts.reduce((sum,p) => sum+p.length,8);
    return join([u32(n),ascii(name),...parts]);
  }
  function words(arr) {
    const buf = new Uint8Array(arr.length*4);
    const v = new DataView(buf.buffer);
    for (let i=0; i<arr.length; i++) v.setUint32(i*4,arr[i]);
    return buf;
  }
  function runs(kind,count,read) {
    const list = [];
    let last = NaN;
    for (let i=0; i<count; i++) {
      const current = read(i);
      if (current === last) list[list.length-2]++;
      else { list.push(1,current); last=current; }
    }
    return full(kind,kind==='ctts' ? 1 : 0,0,u32(list.length/2),words(list));
  }
  function descriptor(tag,...parts) {
    const data = join(parts);
    if (data.length >= 128) throw unsupported('Unexpected AAC descriptor length');
    return join([bytes(tag,data.length),data]);
  }
  function soundEntry(track) {
    const specific = descriptor(5,track.desc);
    const config = descriptor(4,bytes(0x40,0x15),u24(0),u32(track.config.bitrate),
      u32(track.config.bitrate),specific);
    const stream = descriptor(3,u16(2),bytes(0),config,descriptor(6,bytes(2)));
    return box('mp4a',new Uint8Array(6),u16(1),new Uint8Array(8),u16(track.channels),u16(16),
      u32(0),u32(RATE*65536),full('esds',0,0,stream));
  }
  function colorIds(color) {
    const {primaries,transfer,matrix,fullRange} = color;
    const p = {bt709:1,bt470bg:5,smpte170m:6,bt2020:9,smpte432:12}[primaries] ?? 2;
    const t = {bt709:1,smpte170m:6,linear:8,'iec61966-2-1':13,'pq':16,'hlg':18}[transfer] ?? 2;
    const m = {rgb:0,bt709:1,bt470bg:5,smpte170m:6,'bt2020-ncl':9}[matrix] ?? 2;
    return {p,t,m,fullRange};
  }
  function videoEntry(track) {
    if (!track.description || track.description[0] !== 1) throw unsupported('Missing AVC configuration');
    const {width,height} = track.config, name = new Uint8Array(32);
    name[0] = 7; name.set(ascii('Tessera'),1);
    const extra = [];
    if (track.color?.matrix) {
      const {p,t,m,fullRange} = colorIds(track.color);
      if (m !== 0) extra.push(box('colr',ascii('nclx'),u16(p),u16(t),u16(m),bytes(fullRange?128:0)));
    }
    return box('avc1',new Uint8Array(6),u16(1),new Uint8Array(16),u16(width),u16(height),
      u32(0x480000),u32(0x480000),u32(0),u16(1),name,u16(24),u16(0xffff),
      box('avcC',track.description),box('pasp',u32(1),u32(1)),...extra);
  }

  class MP4Track {
    constructor(job, config, sound) {
      this.job = job;
      this.config = config;
      this.sound = sound;
      this.parts = []; this.pages = []; this.sizes = []; this.keys = [];
      this.order = null;
      this.pending = 0;
      this.start = 0;
    }
    push(index,key,packet) {
      const n = this.sizes.length;
      const time = this.sound ? n*this.config.frames*US/RATE : this.job.at(n);
      if (this.parts.length && (this.pending >= 2*MiB || time-this.start >= US/2)) this.flush();
      if (!this.parts.length) this.start = time;
      if (!this.sound) {
        if (key) this.keys.push(n+1);
        if (index!==n) {
          this.order ??= new Int32Array(this.job.count);
          this.order[n] = this.job.at(index) - this.job.at(n);
        }
      }
      this.sizes.push(packet.length);
      this.pending += packet.length;
      this.parts.push(packet);
    }
    flush() {
      if (!this.parts.length) return;
      this.pages.push({time:this.start,count:this.parts.length,data:new Blob(this.parts),offset:0});
      this.parts.length = this.pending = 0;
    }
    table(base) {
      const count = this.sizes.length;
      const entries = [];
      const offsets = [];
      for (let i=0; i<this.pages.length; i++) {
        const page = this.pages[i];
        if (!i || page.count!==this.pages[i-1].count) entries.push(i+1,page.count,1);
        offsets.push(base+page.offset);
      }
      const stsd = full('stsd',0,0,u32(1),this.sound? soundEntry(this.config) : videoEntry(this.config));
      const stts = this.sound ? full('stts',0,0,u32(1),u32(count),u32(this.config.frames)) :
        runs('stts',count,i => this.job.at(i+1)-this.job.at(i));
      const extra = [];
      if (this.order) extra.push(runs('ctts',count,i => this.order[i]));
      if (!this.sound) extra.push(full('stss',0,0,u32(this.keys.length),words(this.keys)));
      return box('stbl',stsd,stts,...extra,
        full('stsc',0,0,u32(entries.length/3),words(entries)),
        full('stsz',0,0,u32(0),u32(count),words(this.sizes)),
        full('stco',0,0,u32(offsets.length),words(offsets)));
    }
    build(base) {
      const {width,height,durationUS} = this.job, a = this.sound;
      const tkhd = full('tkhd',0,7,u32(0),u32(0),u32(a?2:1),u32(0),u32(durationUS),
        new Uint8Array(12),u16(a?256:0),u16(0),matrix,u32(a?0:width*65536),u32(a?0:height*65536));
      const edits = [];
      if (a) edits.push(box('edts',full('elst',0,0,u32(1),u32(durationUS),
        u32(this.config.delay),u16(1),u16(0))));
      const mdhd = full('mdhd',0,0,u32(0),u32(0),u32(a?RATE:US),
        u32(a?this.sizes.length*this.config.frames:durationUS),u16(0x55c4),u16(0));
      const handler = full('hdlr',0,0,u32(0),ascii(a?'soun':'vide'),new Uint8Array(12),
        ascii(a?'Tessera audio':'Tessera video'),bytes(0));
      const header = a ? full('smhd',0,0,u32(0)) : full('vmhd',0,1,new Uint8Array(8));
      const data = box('dinf',full('dref',0,0,u32(1),full('url ',0,1)));
      return box('trak',tkhd,...edits,box('mdia',mdhd,handler,box('minf',header,data,this.table(base))));
    }
  }

  class MP4 {
    constructor(job, track, audio) {
      this.job = job;
      this.video = new MP4Track(job,track,false);
      this.tracks = [this.video];
      if (audio) {
        const stream = new MP4Track(job,audio,true);
        for (let i=0; i<audio.packets.length; i++) stream.push(i,true,audio.packets[i]);
        stream.flush();
        audio.packets.length = 0;
        this.tracks.push(stream);
      }
    }
    push(index,key,packet) { this.video.push(index,key,packet); }
    finish() {
      this.video.flush();
      const ftyp = box('ftyp',ascii('isom'),u32(512),ascii('isomiso2avc1mp41'));
      const mvhd = full('mvhd',0,0,u32(0),u32(0),u32(US),u32(this.job.durationUS),
        u32(65536),u16(256),new Uint8Array(10),matrix,new Uint8Array(24),u32(this.tracks.length+1));
      const pages = this.tracks.flatMap(t => t.pages).sort((a,b) => a.time-b.time);
      let offset = 0;
      for (const page of pages) { page.offset=offset; offset+=page.data.size; }
      const moov = base => box('moov',mvhd,...this.tracks.map(t => t.build(base)));
      const base = ftyp.length+moov(0).length+8;
      this.job.budget(base+offset);
      return new Blob([ftyp,moov(base),u32(offset+8),ascii('mdat'),...pages.map(p => p.data)],
        {type:types.mp4});
    }
  }

  // WebM with complete segment length, seek table and video cues. A tick is
  // 100 µs. Every block time is derived from its absolute source position.
  const TICKS = 10000;
  const SCALE = 1e9/TICKS;
  function uint(x) {
    return x < 256 ? bytes(x) : x < 65536 ? u16(x) : x < 16777216 ? u24(x) : u32(x);
  }
  function real(x) {
    const data = new Uint8Array(8);
    new DataView(data.buffer).setFloat64(0,x);
    return data;
  }
  function vint(n) {
    let count = 1;
    while (n >= 2**(7*count)-1) count++;
    const out = new Uint8Array(count);
    for (let i=count-1; i>=0; i--) {
      out[i] = n%256;
      n = Math.floor(n/256);
    }
    out[0] |= 128 >>> (count-1);
    return out;
  }
  function tag(id,length) { return join([uint(id),vint(length)]); }
  function element(id,...parts) {
    const length = parts.reduce((s,p) => s+size(p),0);
    return join([tag(id,length),...parts]);
  }
  const intTag = (id,x) => element(id,uint(x));
  const strTag = (id,s) => element(id,ascii(s));
  function seekHead(info,tracks,cues) {
    const seek = (id,pos) => element(0x4dbb,intTag(0x53ab,id),element(0x53ac,u32(pos)));
    return element(0x114d9b74,seek(0x1549a966,info),seek(0x1654ae6b,tracks),seek(0x1c53bb6b,cues));
  }
  class WebM {
    constructor(job, video, audio) {
      this.job = job;
      this.video = video;
      this.audio = audio;
      this.packets = [];
      this.clusters = [];
      this.time = 0;
      this.audioIndex = this.videoIndex = 0;
      this.last = 0;
    }
    flush() {
      if (!this.packets.length) return;
      const body = new Blob([intTag(0xe7,this.time),...this.packets]);
      const data = new Blob([tag(0x1f43b675,body.size),body]);
      this.clusters.push({time:this.time,key:this.key,data});
      this.packets.length = 0;
    }
    block(track,ts,key,data,extra) {
      if (ts-this.time > 32767) this.flush();
      if (!this.packets.length) {
        this.time = ts;
        this.key = track===1 && key;
      }
      const head = join([bytes(0x80|track),u16(ts-this.time),bytes(key && !extra ? 128 : 0)]);
      const block = join([tag(extra ? 0xa1 : 0xa3,head.length+data.length),head]);
      if (extra) this.packets.push(tag(0xa0,block.length+data.length+extra.length),block,data,extra);
      else this.packets.push(block,data);
    }
    audioBefore(ts) {
      const a = this.audio;
      if (!a) return;
      while (this.audioIndex<a.packets.length) {
        const i = this.audioIndex;
        const t = Math.round(i*a.frames*TICKS/RATE);
        if (t >= ts) break;
        let extra;
        if (i===a.packets.length-1) {
          const discard = (i+1)*a.frames-a.delay-a.samples;
          if (discard>0) extra = join([intTag(0x9b,Math.max(1,Math.round((a.frames-discard)*TICKS/RATE))),
            element(0x75a2,u32(Math.round(discard*1e9/RATE)))]);
        }
        this.block(2,t,true,a.packets[i],extra);
        a.packets[i] = null;
        this.audioIndex++;
      }
    }
    push(index,key,packet) {
      if (this.videoIndex++ !== index) throw unsupported('Encoder skipped or reordered a WebM frame');
      const ts = Math.round(index*TICKS/this.job.fps);
      this.audioBefore(ts);
      if (key) this.flush();
      let extra;
      if (index===this.job.count-1) {
        const remaining = Math.max(1,Math.round(this.job.duration*TICKS)-ts);
        const ref = key ? bytes() : element(0xfb,u16(this.last-ts));
        extra = join([intTag(0x9b,remaining),ref]);
      }
      this.block(1,ts,key,packet,extra);
      this.last = ts;
    }
    tracks() {
      const {width,height,fps} = this.job;
      const codec = this.video.config.codec==='vp8' ? 'V_VP8' : 'V_VP9';
      // VP8 carries no reliable YUV range flag. Omitting Colour here
      // crushes near-black detail on full-range encoders.
      let color = bytes();
      if (this.video.color?.matrix) {
        const {p,t,m,fullRange} = colorIds(this.video.color);
        if (m !== 0) color = element(0x55b0,intTag(0x55b1,m),intTag(0x55b9,fullRange?2:1),
          intTag(0x55ba,t),intTag(0x55bb,p));
      }
      const video = element(0xae,intTag(0xd7,1),intTag(0x73c5,1),intTag(0x83,1),
        intTag(0x9c,0),intTag(0x23e383,Math.round(1e9*Math.min(1/fps,this.job.duration))),strTag(0x86,codec),
        element(0xe0,intTag(0xb0,width),intTag(0xba,height),color));
      const a = this.audio;
      const sound = a ? element(0xae,intTag(0xd7,2),intTag(0x73c5,2),intTag(0x83,2),
        intTag(0x9c,0),strTag(0x86,'A_OPUS'),element(0x63a2,a.desc),
        intTag(0x56aa,Math.round(a.delay*1e9/RATE)),intTag(0x56bb,80000000),
        element(0xe1,element(0xb5,real(RATE)),intTag(0x9f,a.channels))) : bytes();
      return element(0x1654ae6b,video,sound);
    }
    finish() {
      this.audioBefore(Infinity);
      this.flush();
      const head = element(0x1a45dfa3,intTag(0x4286,1),intTag(0x42f7,1),intTag(0x42f2,4),
        intTag(0x42f3,8),strTag(0x4282,'webm'),intTag(0x4287,4),intTag(0x4285,2));
      const info = element(0x1549a966,intTag(0x2ad7b1,SCALE),
        element(0x4489,real(this.job.duration*TICKS)),strTag(0x4d80,'Tessera'),strTag(0x5741,'Tessera'));
      const tracks = this.tracks();
      const start = seekHead(0,0,0).length;
      const cuesAt = start+info.length+tracks.length;
      const seeks = seekHead(start,start+info.length,cuesAt);
      const points = [];
      // A fixed-width CueClusterPosition makes this two-pass size independent
      // of the cluster's byte offset and permits placing all cues up front.
      let offset = 0;
      for (const {time,key,data} of this.clusters) {
        if (key) points.push({time,offset});
        offset += data.size;
      }
      const cues = base => {
        const body = join(points.map(p => element(0xbb,intTag(0xb3,p.time),
          element(0xb7,intTag(0xf7,1),element(0xf1,u32(base+p.offset))))));
        return element(0x1c53bb6b,body);
      };
      const first = cuesAt+cues(0).length;
      const segment = tag(0x18538067,first+offset);
      this.job.budget(head.length+segment.length+first+offset);
      return new Blob([head,segment,seeks,info,tracks,cues(first),...this.clusters.map(c => c.data)],
        {type:types.webm});
    }
  }

  async function exportMovie(opts = {}) {
    const {format,canvas,render,signal,progress} = opts;
    if (!Object.prototype.hasOwnProperty.call(types,format)) throw unsupported('Unknown format');
    if (!canvas || typeof render !== 'function') throw new TypeError('Expected canvas and render');
    if (progress != null && typeof progress !== 'function') throw new TypeError('Expected a progress callback');
    const config = options(opts);
    const job = new Job(opts,config);
    job.check();
    const encoding = await wait(plan(format,config),signal);
    if (!encoding.ok) throw unsupported(encoding.reason);
    job.note(0);
    let blob;
    try {
      if (format==='png' || format==='zip') blob = await sequence(job,format==='png');
      else if (format==='gif') blob = await gif(job);
      else blob = await movie(job,format,encoding);
    } catch (e) {
      job.check();
      throw e;
    }
    job.check();
    job.budget(blob.size);
    job.note(1);
    return blob;
  }
  Object.assign(T,{formats,exportMovie});
})(globalThis.Tessera);

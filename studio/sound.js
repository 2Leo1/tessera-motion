// Local audio and caption adapters. The PCM stays in the caller's AudioBuffer.
// All frequency, transient, normalization and tempo calculations run in Blood.
(function (T) {
  'use strict';
  function validBuffer(buffer) {
    const {length:n, sampleRate:rate, numberOfChannels:channels} = buffer;
    if (!Number.isInteger(n) || n<1 || !Number.isFinite(rate) || rate<3000 || rate>384000 ||
        !Number.isInteger(channels) || channels<1 || channels>32) {
      throw new TypeError('Expected a decoded AudioBuffer');
    }
    if (n>3600*rate) throw new RangeError('Audio exceeds the 3600 second timeline');
    return buffer;
  }
  async function decodeSound(file) {
    if (!(file instanceof Blob) || file.size===0) throw new TypeError('Expected a local audio file');
    const Offline=globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!Offline) throw new Error('Web Audio is unavailable');
    // Decoding does not open a playback device. 48 kHz gives exactly 800
    // audio samples per analysis frame and works with the video exporters.
    const decoder=new Offline(1,1,48000);
    return validBuffer(await decoder.decodeAudioData(await file.arrayBuffer()));
  }

  const nextTask = () => globalThis.scheduler?.yield?.() || new Promise(resolve=>setTimeout(resolve,0));
  async function analyze(motion,buffer,{signal,progress,sensitivity=0.5}={}) {
    const {length:n,sampleRate:rate,numberOfChannels:channels}=validBuffer(buffer);
    const e=motion.e;
    if (!e?.tm_sound_energy) throw new Error('Blood audio module unavailable');
    if (!Number.isFinite(sensitivity)) throw new TypeError('Expected a finite sensitivity');
    function check() {
      if (signal?.aborted || motion.e!==e) throw new DOMException('Analysis cancelled','AbortError');
    }
    check();
    const cells=Math.ceil(n*240/rate);
    const frames=Math.ceil(cells/4);
    const capacity=Math.floor(cells/16)+1;
    const batch=Math.min(240,Math.floor(48000*240/rate));
    let bytes=0;
    function area(size) {
      const start=bytes;
      bytes+=Math.ceil(size/16)*16;
      return start;
    }
    const atBins=area(6*cells*4);
    const atState=area(channels*4*4);
    const atPCM=area(4*(1+Math.ceil(batch*rate/240)));
    const atValues=area(frames*4*4);
    const atCues=area(capacity*8);
    const atWork=area(256*4);
    const base=e.blood_alloc(bytes,16)>>>0;
    if (!base) throw new RangeError('Cannot allocate audio analysis scratch');
    try {
      if (motion.f32.buffer!==e.memory.buffer) motion.refresh();
      // This block never holds a second full copy of the input. Recreate
      // typed views after yields because editing can grow the Wasm memory.
      new Uint8Array(e.memory.buffer,base,atPCM).fill(0);
      progress?.(0);
      let stamp=performance.now();
      for (let i=0;i<cells;i+=batch) {
        const count=Math.min(batch,cells-i);
        const first=Math.ceil(i*rate/240);
        const end=Math.min(n,Math.ceil((i+count)*rate/240));
        for (let channel=0;channel<channels;channel++) {
          check();
          const pcm=new Float32Array(e.memory.buffer,base+atPCM,end-first);
          if (buffer.copyFromChannel) buffer.copyFromChannel(pcm,channel,first);
          else pcm.set(buffer.getChannelData(channel).subarray(first,end));
          if (e.tm_sound_energy(rate,i,base+atPCM,pcm.length,base+atState+16*channel,4,
                                base+atBins+i*24,count*6)!==count) {
            throw new RangeError('Unexpected audio chunk boundaries');
          }
          if (performance.now()-stamp>=6) {
            progress?.(0.94*(i+count*(channel+1)/channels)/cells);
            await nextTask();
            stamp=performance.now();
          }
        }
      }
      progress?.(0.95);
      await nextTask();
      check();
      const hits=e.tm_sound_finish(rate,n,channels,sensitivity,base+atBins,cells*6,
        base+atValues,frames*4,base+atCues,capacity,base+atWork,256);
      if (hits<0 || hits>capacity) throw new RangeError('Unexpected analysis dimensions');
      const bpm=e.tm_sound_tempo(base+atCues,hits,base+atWork,256);
      const cues=Array.from(new Float64Array(e.memory.buffer,base+atCues,hits));
      const analyzer=new Array(frames*4);
      // Quantize only the envelope for small .tessera files. Keep markers f64.
      for (let i=0;i<analyzer.length;i+=65536) {
        const m=Math.min(65536,analyzer.length-i);
        const input=new Float32Array(e.memory.buffer,base+atValues+i*4,m);
        for (let j=0;j<m;j++) analyzer[i+j]=Math.round(input[j]*10000)/10000;
        if (performance.now()-stamp>=6 && i+m<analyzer.length) {
          progress?.(0.95+0.04*(i+m)/analyzer.length);
          await nextTask();
          check();
          stamp=performance.now();
        }
      }
      progress?.(1);
      return {analyzer,cues,bpm:Math.round(bpm*100)/100};
    } finally {
      e.blood_free(base,bytes);
    }
  }

  function clockValue(text) {
    const token=/^(?:(\d{1,6}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,9}))?$/.exec(text);
    if (!token || +token[2]>59 || +token[3]>59) return NaN;
    const seconds=Number(token[1]||0)*3600+(+token[2])*60+(+token[3]);
    return Number(seconds+'.'+(token[4]||'0'));
  }
  const names={amp:'&',lt:'<',gt:'>',nbsp:'\u00a0',lrm:'\u200e',rlm:'\u200f',quot:'"',apos:"'"};
  function captionText(raw) {
    return raw
      .replace(/<\/?(?:c|i|u|b|s|v|ruby|rt|lang|font)(?:[.\s][^<>\n]*)?>/gi,'')
      .replace(/<\d{1,6}:\d\d(?::\d\d)?[.,]\d{1,9}>/g,'')
      .replace(/&([a-z]{2,5}|#\d{1,7}|#x[\da-f]{1,6});/gi,(all,key)=>{
        if (key[0]!=='#') return names[key.toLowerCase()] ?? all;
        const code=key[1].toLowerCase()==='x' ? parseInt(key.slice(2),16) : Number(key.slice(1));
        return code>0 && code<=0x10ffff && !(code>=0xd800 && code<=0xdfff)
          ? String.fromCodePoint(code) : '\ufffd';
      }).trim();
  }
  function captions(text) {
    if (typeof text!=='string') throw new TypeError('Expected SRT or WebVTT text');
    const out=[];
    const blocks=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/\n[ \t]*\n/);
    for (const raw of blocks) {
      const block=raw.trim();
      if (!block || /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
      const lines=block.split('\n');
      let timing, at=0;
      for (;at<lines.length;at++) {
        timing=/^\s*(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/.exec(lines[at]);
        if (timing) break;
      }
      if (!timing) continue;
      const start=clockValue(timing[1]), end=clockValue(timing[2]);
      if (!(start>=0 && end>start && end<=1e9)) continue;
      const body=captionText(lines.slice(at+1).join('\n'));
      if (body) out.push({text:body,start,end});
    }
    return out.sort((a,b)=>a.start-b.start);
  }

  function position(n) {
    if (!Number.isFinite(n)) throw new TypeError('Expected seconds');
    return Math.max(0,n);
  }
  class Soundtrack {
    constructor(buffer) {
      this.buffer=validBuffer(buffer);
      this.duration=buffer.length/buffer.sampleRate;
      this.playing=false;
      this.offset=0;
      this.anchor=0;
      this.revision=0;
      this.context=null;
      this.sources=new Set();
      this.period=0;
      this.end=0;
    }
    time() {
      if (!this.playing) return this.offset;
      // Use the audio clock as master. Keep advancing on silence if the
      // transport is longer than the clip, including a seek beyond its end.
      const ctx=this.context;
      const rendered=ctx.currentTime;
      // The render head can lead the actual output by hundreds of ms
      // (notably on Bluetooth). Account for the device queue from frame zero.
      const latency=(ctx.outputLatency||0)+(ctx.baseLatency||0);
      let active=Math.max(0,rendered-latency);
      const stamp=ctx.getOutputTimestamp?.();
      if (stamp?.performanceTime>0 && stamp.contextTime>0 && ctx.state==='running') {
        const age=(performance.now()-stamp.performanceTime)/1000;
        const estimate=stamp.contextTime+Math.max(0,age);
        // Some devices return timestamps delayed by a second device queue.
        // Extrapolating those would cause the playhead to jump at startup.
        if (age<0.05 && estimate<=rendered+0.05 && (!latency || Math.abs(estimate-active)<0.035)) {
          active=Math.min(estimate,rendered);
        }
      }
      this.last=Math.max(this.last,active-this.anchor);
      const t=this.offset+this.last;
      return this.period ? t%this.period : t;
    }
    pause() {
      this.offset=this.time();
      this.playing=false;
      this.revision++;
      this.cancelResume?.();
      this.cancelResume=null;
      for (const source of this.sources) {
        source.onended=null;
        source.stop();
        source.disconnect();
      }
      this.sources.clear();
      return this.offset;
    }
    async play(time=this.time(),{loop=0,end=0}={}) {
      if (!this.buffer) throw new Error('Soundtrack disposed');
      const period=position(loop);
      const cutoff=position(end);
      const start=period ? position(time)%period : position(time);
      this.pause();
      this.period=period;
      this.end=cutoff;
      this.offset=start;
      const rev=this.revision;
      if (!this.context) {
        const Audio=globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Audio) throw new Error('Web Audio is unavailable');
        this.context=new Audio({latencyHint:'interactive'});
      }
      const ctx=this.context;
      if (ctx.state!=='running') {
        let timer;
        const cancelled=new Promise((resolve,reject)=>{
          this.cancelResume=resolve;
          timer=setTimeout(()=>reject(new DOMException('Start playback with a click','NotAllowedError')),3000);
        });
        try { await Promise.race([ctx.resume(),cancelled]); }
        finally {
          clearTimeout(timer);
          if (rev===this.revision) this.cancelResume=null;
        }
      }
      if (rev!==this.revision) return;
      this.anchor=ctx.currentTime;
      this.last=0;
      const builtIn=period>0 && period<=this.duration;
      const limit=period || cutoff || Infinity;
      const schedule=(when,from,repeat=false)=>{
        if (from>=this.duration || from>=limit) return;
        const source=ctx.createBufferSource();
        source.buffer=this.buffer;
        source.connect(ctx.destination);
        if (builtIn) {
          source.loop=true;
          source.loopEnd=period;
        }
        source.onended=()=>{
          source.disconnect();
          this.sources.delete(source);
          if (repeat && rev===this.revision) {
            let next=when+2*period;
            if (next<ctx.currentTime) next+=Math.ceil((ctx.currentTime-next)/(2*period))*2*period;
            schedule(next,0,true);
          }
        };
        if (!period && cutoff) source.start(when,from,limit-from);
        else source.start(when,from);
        this.sources.add(source);
      };
      schedule(this.anchor,start);
      if (period>this.duration) {
        // Preserve the silent remainder of a longer project without allocating
        // padded audio. Queue two cycles so a late callback cannot open a gap.
        const next=this.anchor+period-start;
        schedule(next,0,true);
        schedule(next+period,0,true);
      }
      this.playing=true;
    }
    async seek(time) {
      if (this.playing) return this.play(time,{loop:this.period,end:this.end});
      this.pause();
      this.offset=position(time);
    }
    dispose() {
      this.pause();
      this.context?.close().catch(()=>{});
      this.context=null;
      this.buffer=null;
    }
  }
  Object.assign(T,{decodeSound,analyze,captions,Soundtrack});
})(globalThis.Tessera);

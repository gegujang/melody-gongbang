const assert = require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
let mode='ok',workers=[],constructFail=false;
class MockWorker {
  constructor(){ if(constructFail)throw Error('Worker unavailable');this.handlers=new Map();workers.push(this); }
  addEventListener(t,fn){if(!this.handlers.has(t))this.handlers.set(t,new Set());this.handlers.get(t).add(fn);}
  removeEventListener(t,fn){this.handlers.get(t)?.delete(fn);}
  emit(t,e){for(const fn of [...(this.handlers.get(t)||[])])fn(e);}
  terminate(){this.closed=true;}
  postMessage(m){
    if(m.type==='probe'){
      if(mode==='hangProbe')return;
      return queueMicrotask(()=>this.emit('message',{data:{type:'probe',gpu:false}}));
    }
    if(m.type!=='separate')return;
    if(mode==='throw')throw Error('post failure');
    if(mode==='hang')return;
    queueMicrotask(()=>{
      if(mode==='workerError')return this.emit('error',{message:'test OOM',preventDefault(){}});
      const vL=Float32Array.from(m.L,x=>x*.4),vR=Float32Array.from(m.R,x=>x*.4);
      if(mode==='nan')vL[0]=NaN;
      this.emit('message',{data:{type:'done',vL:mode==='short'?vL.slice(1):vL,vR,ep:'wasm',secs:.01,chunks:1}});
    });
  }
}
const ctx={Worker:MockWorker,Float32Array,Number,Promise,Error,performance,console,setTimeout,clearTimeout,self:{crossOriginIsolated:false},navigator:{hardwareConcurrency:4}};
vm.runInNewContext(fs.readFileSync('sep.js','utf8')+'\nglobalThis.sep=Sep;',ctx);
const Sep=ctx.sep;
const left=Float32Array.of(.2,-.3,.9),right=Float32Array.of(-.5,.7,.1);
const buf={sampleRate:44100,length:3,numberOfChannels:2,getChannelData:i=>i?right:left};
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
  const out=await Sep.separate(buf);
  for(let i=0;i<3;i++){
    assert.ok(Math.abs(out.vocal[0][i]+out.acc[0][i]-left[i])<1e-7);
    assert.ok(Math.abs(out.vocal[1][i]+out.acc[1][i]-right[i])<1e-7);
  }
  assert.ok(workers.at(-1).closed);
  assert.equal([...workers.at(-1).handlers.values()].reduce((s,x)=>s+x.size,0),0);
  for(const [m,err] of [['nan',/잘못된 음원/],['short',/출력 길이/],['workerError',/메모리/],['throw',/post failure/]]){
    mode=m;await assert.rejects(Sep.separate(buf),err);assert.ok(workers.at(-1).closed);
  }
  mode='hang';const pending=Sep.separate(buf);const rejection=assert.rejects(pending,/취소/);
  await tick();await assert.rejects(Sep.separate(buf),/이미 AI/);Sep.cancel();await rejection;assert.ok(workers.at(-1).closed);
  mode='hangProbe';const beforeProbe=Sep.separate(buf);const early=assert.rejects(beforeProbe,/취소/);Sep.release();await early;
  mode='ok';const retry=await Sep.separate(buf);assert.equal(retry.sr,44100);
  constructFail=true;await assert.rejects(Sep.separate(buf),/Worker unavailable/);constructFail=false;
  await assert.rejects(Sep.separate({...buf,sampleRate:48000}),/44.1kHz/);
  await Sep.separate(buf);
  console.log('Separation worker lifecycle: residual sum, finite/length checks, worker fault, concurrent request, cancellation, retry passed (mock model)');
})().catch(e=>{console.error(e);process.exitCode=1;});

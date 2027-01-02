const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const src=fs.readFileSync('studio_tracks.js','utf8').replace('return {kind,multiModels','return {sixSeparate,kind,multiModels');
const worker=fs.readFileSync('stem-six-worker.js','utf8').replace(/await import\(ORT.*?;/,'mockOrt;').replace('let bytes=await getModel((s,f)=>progress(s,.35*f));','let bytes=new ArrayBuffer(1);');
let attempts=[],stopped=0,always=false;
class Worker{
 terminate(){stopped++}
 postMessage(data){
 const mockOrt={env:{wasm:{}},Tensor:class{},InferenceSession:{create:async(_,opts)=>{
 attempts.push([data.safe,mockOrt.env.wasm.numThreads,opts.graphOptimizationLevel]);
 if(!data.safe||always)throw Error('Aborted(). Build with -sASSERTIONS for more info.');
 return {run:async()=>({stems:{dims:[1,6,2,343980],data:new Float32Array(12*343980)}})};
 }}};
 const self={crossOriginIsolated:true,postMessage:m=>this.onmessage({data:m})};
 vm.runInNewContext(worker,{Blob,self,mockOrt,navigator:{hardwareConcurrency:8},Float32Array});
 self.onmessage({data});
 }}
const api=vm.runInNewContext(src+'\nStemMidi',{Blob,Worker,Float32Array,TextEncoder,Mix:{wavBlob:()=>new Blob()}});
const buf={length:100,duration:100/44100,sampleRate:44100,getChannelData:()=>new Float32Array(100)};
const run=()=>api.sixSeparate(buf,new AbortController().signal,()=>{});
(async()=>{
 assert.equal((await run()).length,6);
 assert.deepEqual(attempts,[[false,4,'all'],[true,1,'disabled']]);
 assert.equal(stopped,2);
 always=true;await assert.rejects(run(),/모델 초기화 실패.*호환 모드/);assert.equal(stopped,4);
 console.log('PASS');
})();
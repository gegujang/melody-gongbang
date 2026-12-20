'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const P=require('../pro.js');
const param=()=>({value:0,setTargetAtTime(v){this.value=v;}});
const sources=[],pans=[],filters=[],gains=[],compressors=[];
function node(extra){return {connect(){},disconnect(){},...extra};}
const ctx={
  currentTime:3,sampleRate:44100,
  createBuffer:(count,n)=>({getChannelData:()=>new Float32Array(n)}),
  createGain(){const x=node({gain:param()});gains.push(x);return x;},
  createConvolver:()=>node(),
  createBiquadFilter(){const x=node({frequency:param(),gain:param()});filters.push(x);return x;},
  createDynamicsCompressor(){const x=node({ratio:param(),threshold:param(),knee:param(),attack:param(),release:param()});compressors.push(x);return x;},
  createStereoPanner(){const x=node({pan:param()});pans.push(x);return x;},
  createBufferSource(){const x=node({start(t,pos){this.at=[t,pos]},stop(){this.stopped=true}});sources.push(x);return x;}
};
const rows=[{...P.defaults(),audio:{duration:30},low:3,pan:-60,send:23,compress:40},{...P.defaults(),audio:{duration:25},pan:15}];
const g=P.graph(ctx,rows,{},5,true);
assert.deepEqual(sources[0].at,[3.045,5]);assert.deepEqual(sources[0].at,sources[1].at);
assert.equal(filters[0].gain.value,3);assert.equal(pans[0].pan.value,-.6);
assert.equal(compressors[0].ratio.value,3);assert.equal(gains[2].gain.value,.23);
rows[0].solo=true;g.update();assert.equal(gains[3].gain.value,0);
rows[0].mute=true;g.update();assert.equal(gains[1].gain.value,0);
rows[0].solo=false;rows[1].level=0;g.update();assert.equal(gains[3].gain.value,1);
g.stop();assert(sources.every(x=>x.stopped));
const testPart=(name,channel,pitch)=>P.toScore({name,channel,notes:[{on:1,off:2,pitch,velocity:80}]},5);
assert.equal(testPart('Drums',9,36).drum[0].k,'kick');assert.equal(testPart('Piano',0,60).ev[0].inst,'piano');
const worker=vm.createContext({setTimeout,Blob,WorkerGlobalScope:class{}});
worker.self=new worker.WorkerGlobalScope();worker.importScripts=(...files)=>files.forEach(f=>vm.runInContext(fs.readFileSync(__dirname+'/../../'+f,'utf8'),worker));
vm.runInContext(fs.readFileSync(__dirname+'/../pro.js','utf8'),worker);
const x=Float32Array.from({length:44100},(_,i)=>.12*Math.sin(2*Math.PI*330*i/44100));
(async()=>{
 let result;
 worker.self.postMessage=r=>{result=r;};
 await worker.self.onmessage({data:{channels:[x,x],target:-16}});
 assert(result.blob,result.error);assert(Math.abs(result.lufs+16)<.5);assert(result.peak<=-1);
 const wav=Buffer.from(await result.blob.arrayBuffer());
 assert.equal(wav.readUInt32LE(24),44100);assert.equal(wav.length,44100*4+44);
 await worker.self.onmessage({data:{channels:[new Float32Array(44100),new Float32Array(44100)],target:-16}});
 assert(result.error);
 console.log('PASS: synchronized sources, pan, EQ, compression, send, mute/solo, live updates, scoring, worker WAV, peak and LUFS');
})().catch(e=>{console.error(e);process.exitCode=1});

'use strict';
// Real arrangement, instrument DSP, level processing and ZIP. Simulate Web Audio graph routing only.
const fs=require('fs'),assert=require('node:assert/strict'),vm=require('vm');
const P=require('../pro.js'),C=require('../cubase.js');
class AudioBuffer {
  constructor(o){Object.assign(this,o);this.duration=o.length/o.sampleRate;
    this.samples=Array.from({length:o.numberOfChannels},()=>new Float32Array(o.length));}
  getChannelData(i){return this.samples[i]}
  copyToChannel(data,i){this.samples[i].set(data)}
}
class OfflineAudioContext{
  constructor(c,n,s){this.sampleRate=s;this.length=n;this.inputs=[];this.destination={};}
  createBuffer(c,n,s){return new AudioBuffer({length:n,numberOfChannels:c,sampleRate:s})}
  createBufferSource(){const src={connect(){},start:()=>this.inputs.push(src.buffer)};return src}
  createGain(){return {connect(){},gain:{},pan:{},frequency:{},threshold:{},knee:{},attack:{},release:{},ratio:{}}}
  async startRendering(){
    const mix=this.createBuffer(2,this.length,this.sampleRate);
    for(const b of this.inputs)for(let c=0;c<2;c++){
      const dst=mix.samples[c],src=b.samples[c%b.numberOfChannels];
      for(let i=0;i<src.length;i++)dst[i]+=src[i]*.25;
    }
    return mix;
  }
}
for(const key of ['createStereoPanner','createBiquadFilter','createDynamicsCompressor','createConvolver'])OfflineAudioContext.prototype[key]=OfflineAudioContext.prototype.createGain;
Object.assign(global,{AudioBuffer,OfflineAudioContext,Production:require('../production.js')});
for(const [file,name] of [['synth','Synth'],['mix','Mix'],['studio_tracks','StudioTracks']])
  global[name]=vm.runInThisContext(fs.readFileSync(__dirname+'/../../'+file+'.js','utf8')+'\n'+name);
let seed=23;
const noise=()=>((seed=Math.imul(seed,16807)>>>0)/4294967296-.5);
const x=Float32Array.from({length:60000},noise);
for(const delay of [0,-610,441]){
  const y=Float32Array.from(x,(_,i)=>(x[i-delay]||0)+.1*noise());
  assert.equal(P.lag(x,y),delay);
}
assert.equal(P.lag(x,new Float32Array(x.length)),null);
assert.equal(P.lag(x,Float32Array.from(x,noise)),null);
const seconds=Number(process.env.SONG_SECONDS||20);
const vocal=new AudioBuffer({length:44100*seconds,numberOfChannels:1,sampleRate:44100});
for(let i=1764;i<vocal.length;i++)vocal.samples[0][i]=.18*Math.sin((i-1764)*.03);
global.DSP={sleep0:async()=>{},decodeFile:async()=>vocal};
const a={bpm:110,seconds,parts:[],changes:Array.from({length:seconds/2},(_,i)=>({on:i*2,off:i*2+2,q:'m',root:[9,2,4,9][i%4]}))};
const job={...a,title:'모의 시험',style:'band',target:-16,parts:C.arrange(a,'band'),midi:C.arrangementFiles(a,'band'),voice:{data:1},offset:441,mode:'builtin'};
async function encode(audio,target){
  let y=P.stereo(audio);assert.equal(y.length,2);
  if(target)y=await Mix.normalizeLimit(y,target,-1);
  assert(y.every(x=>x.every(Number.isFinite)));
  return {blob:Mix.wavBlob(y),lufs:target?Mix.lufs(y):0,peak:target?Mix.truePeakDb(y):0};
}
(async()=>{
  const ctl=new AbortController();
  await assert.rejects(P.complete(job,encode,()=>ctl.abort(),ctl.signal),/abort/i);
  const result=await P.complete(job,encode,()=>{},new AbortController().signal);
  assert.equal(result.stats.sync,'보컬 보정 -40 ms');
  assert.equal(result.tracks.length,7);
  assert.equal(result.tracks[0].audio.samples[0][1],vocal.samples[0][1765]);
  for(const r of result.tracks){assert.equal(r.audio.length,44100*seconds);assert(r.audio.samples[0].some(v=>Math.abs(v)>.0001),r.name);}
  assert(Math.abs(result.master.lufs+16)<1);assert(result.master.peak<0);
  if(process.env.TEST_ARCHIVE)fs.writeFileSync(process.env.TEST_ARCHIVE,Buffer.from(await result.archive.arrayBuffer()));
  console.log('PASS',seconds,result.master.lufs,result.master.peak,result.archive.size);
})().catch(e=>{console.error(e);process.exitCode=1});

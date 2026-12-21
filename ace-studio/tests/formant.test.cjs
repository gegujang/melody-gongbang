const {shiftFormants,renderVoiceMix}=require('../voice.js'),assert=require('node:assert/strict');
for(const rate of [44100,48000]){
 const a=new Float32Array(rate);
 for(let f=100;f<=4500;f+=100){
   const gain=.04*Math.exp(-.5*((f-2000)/280)**2)+(f===100?.1:0);
   for(let i=0;i<a.length;i++)a[i]+=gain*Math.sin(2*Math.PI*f*i/rate);
 }
 const amp=(x,f)=>{
   let re=0,im=0;for(let i=rate/10;i<rate*.9;i++){
     const w=0.5-0.5*Math.cos(2*Math.PI*(i-rate/10)/(rate*.8));re+=w*x[i]*Math.cos(2*Math.PI*i*f/rate);im+=w*x[i]*Math.sin(2*Math.PI*i*f/rate);
   }
   return Math.hypot(re,im);
 };
 const original=[a];
 assert.equal(shiftFormants(original,rate,0),original);
 assert.throws(()=>shiftFormants(original,rate,-4));
 for(const st of [-2,-.8,2]){
   const x=shiftFormants(original,rate,st)[0];
   assert.equal(x.length,a.length);assert(x.every(Number.isFinite));
   const band=Array.from({length:23},(_,i)=>900+100*i);
   const peak=band.sort((f,g)=>amp(x,g)-amp(x,f))[0];
   console.log(rate,st,peak);
   assert(Math.abs(peak-2000*2**(st/12))<130);
   assert(amp(x,100)>amp(x,100*2**(st/12))*20);
 }
 const husky=renderVoiceMix({vocal:[a],backing:[new Float32Array(rate)],rate,formant:-.8,tone:"husky",strength:80,compression:35,deess:20,params:[0,0,0],mastering:{autoBalance:true,target:-16}},()=>{});
 assert.equal(husky.duration,1);assert(husky.samplePeakDb<=-.999);
 const out=renderVoiceMix({vocal:[a],backing:[new Float32Array(rate)],rate,formant:-.5,tone:'warm',strength:70,compression:40,deess:30,params:[0,0,0],mastering:{autoBalance:true,target:-16}},()=>{});
 assert.equal(out.duration,1);assert(out.samplePeakDb<=-.999);
 assert(shiftFormants([new Float32Array(4097)],rate,-.5)[0].every(v=>v===0));
}
// A fresh worker has neither DOM nor module. Exercise the transfer callback there.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
class WorkerGlobalScope{}
const self=new WorkerGlobalScope(),messages=[];
self.postMessage=(data,transfer)=>messages.push({data,transfer});
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../voice.js'),'utf8'),{self,WorkerGlobalScope});
self.onmessage({data:{vocal:[new Float32Array(22050)],backing:[new Float32Array(22050)],rate:44100,formant:-.5,tone:'warm',strength:70,compression:40,deess:30,params:[0,0,0],mastering:{autoBalance:true,target:-16}}});
assert.equal(messages.at(-1).transfer.length,3);
assert.equal(messages.at(-1).data.result.duration,.5);
console.log('PASS: worker export of complete mix and two WAV stems');
for(const rate of [44100,48000]){
 const hiss=Float32Array.from({length:rate},(_,i)=>.12*Math.sin(i*2*Math.PI*4700/rate));
 const error=x=>x.reduce((sum,y,i)=>sum+(y-hiss[i])**2,0);
 const raw=error(shiftFormants([hiss],rate,-.8)[0]);
 const soft=error(shiftFormants([hiss],rate,-.8,true)[0]);
 assert(raw>0&&soft<.1*raw);
}

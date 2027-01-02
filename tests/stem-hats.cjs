const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
for(const p of ['dsp.js','studio_tracks.js'])vm.runInThisContext(fs.readFileSync(p,'utf8'));
(async()=>{
for(const gap of [.1,.125,.16,.2,1]){
 const times=gap===1?[.1]:Array.from({length:5},(_,i)=>.1+i*gap);
 const x=Float32Array.from({length:13230},(_,i)=>{
 const t=i/11025;
 return times.reduce((s,a)=>s+(t>=a?.5*Math.sin(2*Math.PI*3800*(t-a))*Math.exp(-(t-a)*(gap===1?3:55)):0),0);
 });
 const hits=(await StemMidi.pitchNotes(x,'drums',null,()=>{})).filter(n=>[42,49].includes(n.pitch));
 assert.equal(hits.length,times.length);
 hits.forEach((n,i)=>{
   assert.equal(n.pitch,gap===1?49:42);
   assert(Math.abs(n.on-times[i])<.002);
 });
 console.log(gap,'PASS');
}
})();
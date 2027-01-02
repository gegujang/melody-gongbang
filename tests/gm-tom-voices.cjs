const fs=require('node:fs'),assert=require('node:assert/strict');
const {GM_KIT,drumHit,drumFast}=Function(fs.readFileSync('synth.js','utf8').replace('return { INSTR, STYLES,','return { GM_KIT, drumHit, drumFast, INSTR, STYLES,')+'\nreturn Synth;')();
for(const sr of [22050,44100,48000]){
  let prev=0;
  for(const pitch of [41,43,45,47,48,50]){
    const k=GM_KIT[pitch], L=new Float32Array(sr/2);
    drumFast(L,L.slice(),sr,0,k,1.25,1,1);
    assert(L.every(v=>Number.isFinite(v)&&Math.abs(v)<1.5));
    let cycles=0;
    for(let i=Math.round(sr*.08);i<sr*.36;i++)if(L[i]<0&&L[i+1]>=0)cycles++;
    assert(cycles>prev);prev=cycles;
    let mono;
    drumHit({sampleRate:sr,createBuffer:(_,n)=>({getChannelData:()=>mono=new Float32Array(n)}),
      createBufferSource:()=>({connect(){},start(){}})},null,1,k,1.25);
    assert.deepEqual(mono,L);
  }
}

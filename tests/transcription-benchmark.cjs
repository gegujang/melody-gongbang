// Deterministic isolated diagnostic tones, not a song or a real-vocal benchmark.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx=vm.createContext({setTimeout,TextEncoder,TextDecoder});
vm.runInContext(fs.readFileSync('dsp.js','utf8')+'\nglobalThis.api=DSP;',ctx);
const DSP=ctx.api, sr=11025, hop=128;
const fixtures=[
  ['edge',1.2,[[0,.28,48],[.34,.65,52],[.78,1.2,55]]],
  ['quiet',2,[[.1,.48,57,.45],[.6,1,60,.04],[1.15,1.6,63,.45]]],
  ['vibrato',2,[[.1,.75,57,.5,.55],[.9,1.65,62,.5,.65]]],
  ['repeated',2,[[.1,.45,57],[.47,.8,57],[.83,1.15,57],[1.2,1.6,57]]],
  ['legato',2,[[.1,.4,57],[.4,.7,58],[.7,1,59],[1,1.3,60],[1.3,1.65,61]]],
  ['strong harmonics',2,[[.1,.45,45,.4,0,1],[.55,.95,52,.4,0,1],[1.05,1.6,57,.4,0,1]]],
  ['brief semitone',2,[[.1,.45,57],[.45,.53,58],[.53,.95,57],[1.1,1.2,62],[1.3,1.6,65]]],
  ['detuned',2,[[.1,.45,57,.5,0,0,.24],[.6,.94,60,.5,0,0,.24],[1.1,1.6,63,.5,0,0,.24]]]
];
function render(dur,seq){
  const x=new Float32Array(Math.round(sr*dur));
  for(const [a,b,p,amp=.5,vib=0,harm=0,detune=0] of seq){
    let phase=0;
    for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
      const t=i/sr-a,f=440*2**((p-69+detune+vib*Math.sin(2*Math.PI*5.3*t))/12);
      const env=Math.max(0,Math.min(1,t/.008,(b-i/sr)/.008));
      phase+=2*Math.PI*f/sr;
      x[i]=amp*env*(Math.sin(phase)*(harm?.22:1)+Math.sin(phase*2)*(harm?.9:.17)+Math.sin(phase*3)*(harm?.45:.05));
    }
  }
  return x;
}
// One-to-one ordered exact pitch and <=60ms onset/offset agreement.
function measure(ref,notes){
  let matches=0,next=0,maxOn=0,maxOff=0;
  for(const [a,b,p] of ref){
    const i=notes.findIndex((n,j)=>j>=next&&n.pitch===p&&Math.abs(n.on-a)<=.06&&Math.abs(n.off-b)<=.06);
    if(i<0)continue;
    next=i+1; matches++;maxOn=Math.max(maxOn,Math.abs(notes[i].on-a));maxOff=Math.max(maxOff,Math.abs(notes[i].off-b));
  }
  const precision=notes.length?matches/notes.length:0,recall=matches/ref.length;
  return {matches,precision,recall,f1:precision+recall?2*precision*recall/(precision+recall):0,maxOn,maxOff};
}
(async()=>{
  let expected=0,detected=0,matched=0;
  for(const [name,dur,seq] of fixtures){
    const x=render(dur,seq),P=await DSP.yinPitch(x,sr,hop,null,{centered:true,fmin:55});
    const {notes,tune}=DSP.segmentNotes(P,{preserve:true,gate:.045});
    const m=measure(seq,notes);
    expected+=seq.length;detected+=notes.length;matched+=m.matches;
    console.log(`${name}: ${m.matches}/${seq.length} exact timed notes, F1=${m.f1.toFixed(3)}, max errors=${Math.round(m.maxOn*1000)}/${Math.round(m.maxOff*1000)}ms`);
    assert.equal(m.recall,1,name+' recall');assert.equal(m.precision,1,name+' precision');
    assert.ok(notes.every((n,i)=>n.on>=0&&n.off<=dur&&n.off>n.on&&(!i||notes[i-1].off<=n.on)),name+' timing');
    if(name==='detuned')assert.ok(Math.abs(tune-.24)<.08,'stable detuning retained');
  }
  console.log(`Synthetic timing benchmark: ${matched}/${expected} matched, ${detected} detected. Not evidence of real vocal accuracy.`);
})().catch(e=>{console.error(e);process.exitCode=1});

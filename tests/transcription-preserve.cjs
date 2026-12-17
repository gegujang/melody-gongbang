const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({setTimeout, TextEncoder, TextDecoder});
vm.runInContext(fs.readFileSync('dsp.js','utf8')+'\n'+fs.readFileSync('score.js','utf8')+'\nglobalThis.api={DSP,Score};',ctx);
const {DSP,Score}=ctx.api;
const sr=11025, hop=128, fps=sr/hop;
function fixture(frames) {
  return {sr,hop,centered:true,duration:frames.length/fps,
    f0:Float32Array.from(frames, p=>p?440*2**((p-69)/12):0),
    conf:Float32Array.from(frames,p=>p?.98:0),
    rms:Float32Array.from(frames,p=>p?.2:0)};
}
const held = (p,n)=>Array(n).fill(p);
(async()=>{
  const contour=fixture([...held(0,10),...held(55,16),...held(56,6),...held(55,16),
    ...held(0,5),...held(55,14),...held(67,13),...held(0,8)]);
  const preserve=DSP.segmentNotes(contour,{preserve:true,gate:.045});
  assert.equal(preserve.notes.map(n=>n.pitch).join(','),'55,56,55,55,67');
  assert.ok(preserve.notes[3].on-preserve.notes[2].off>.045);
  assert.ok(preserve.notes[1].off-preserve.notes[1].on<.09);
  assert.ok(preserve.notes.every((n,i)=>n.off>n.on&&(!i||preserve.notes[i-1].off<=n.on)));
  const old=DSP.segmentNotes(contour,{gate:.1,smooth:.06,joinGap:.1,mergeGap:.1});
  assert.ok(old.notes.length<preserve.notes.length,'legacy mode loses short chromatic/rearticulated notes on this fixture');
  const silence=DSP.segmentNotes(fixture(held(0,80)),{preserve:true});
  assert.equal(silence.notes.length,0);

  // Actual synthesised waveform, no inference service/network. Each note has
  // a short attack/release; an intentional chromatic note and same-pitch rest.
  const seq=[[.17,.49,48],[.58,.92,49],[.98,1.14,51],[1.22,1.49,51],[1.54,1.82,63]];
  const x=new Float32Array(Math.round(1.85*sr));
  for(const [a,b,p] of seq) for(let i=Math.ceil(a*sr);i<Math.floor(b*sr);i++){
    const t=i/sr-a, f=440*2**((p-69)/12), env=Math.min(1,t/.01,(b-i/sr)/.01);
    x[i]=.5*env*(Math.sin(2*Math.PI*f*t)+.18*Math.sin(4*Math.PI*f*t));
  }
  const P=await DSP.yinPitch(x,sr,hop,null,{centered:true,fmin:55});
  assert.equal(P.f0.length,Math.ceil(x.length/hop));
  const r=DSP.segmentNotes(P,{preserve:true,gate:.045});
  console.log('waveform detected:',r.notes.map(n=>[+n.on.toFixed(3),+n.off.toFixed(3),n.pitch]));
  assert.equal(r.notes.map(n=>n.pitch).join(','),seq.map(s=>s[2]).join(','));
  r.notes.forEach((n,i)=>{
    assert.ok(Math.abs(n.on-seq[i][0])<.06,'onset within 60ms');
    assert.ok(Math.abs(n.off-seq[i][1])<.06,'offset within 60ms');
  });
  const song={bpm:73.4,meter:4,fifths:0,mode:'major',title:'Preservation'};
  const original=JSON.stringify(r.notes);
  const midi=Score.toPerformanceMIDI(song,r.notes);
  const parsed=Score.parseMIDI(midi);
  assert.equal(parsed.notes.map(n=>n.pitch).join(','),seq.map(s=>s[2]).join(','));
  parsed.notes.forEach((n,i)=>{
    assert.ok(Math.abs(n.q0*60/parsed.bpm-r.notes[i].on)<.001);
    assert.ok(Math.abs(n.q1*60/parsed.bpm-r.notes[i].off)<.001);
  });
  assert.equal(JSON.stringify(r.notes),original);
  const note1={u0:0,u1:4,pitch:60,lyric:'가',preserveAttack:true};
  const note2={u0:4,u1:8,pitch:60,preserveAttack:true};
  const note3={u0:8,u1:12,pitch:61,lyric:'나',preserveAttack:true};
  const score={...song,notes:[note1,note2,note3],chords:[]};
  assert.doesNotMatch(Score.toMusicXML(score),/<tie type=/);
  assert.match(Score.toMusicXML({...score,notes:[note1,{...note2,preserveAttack:false},note3]}),/<tie type=/);
  assert.ok(Math.abs(DSP.makeGrid([0.2]).pos(0.7)-1)<1e-9);
  console.log('Preserve DSP, waveform timing, raw MIDI round trip, repeated note engraving passed');
})().catch(e=>{console.error(e);process.exitCode=1});

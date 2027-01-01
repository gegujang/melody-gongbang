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


// Variable-tempo edge mapping, sparse beat grids, and evidence-free tempo.
{
  const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
  const input=[.4,.8,1.2,2,2.8], original=input.slice();
  const g=DSP.makeGrid(input);
  approx(g.pos(0),-1);approx(g.pos(3.6),5);approx(g.time(-1),0);approx(g.time(5),3.6);
  for(const p of [-2,-.5,0,.5,2.5,4,5,6.25])approx(g.pos(g.time(p)),p);
  assert.deepEqual(input,original);
  approx(DSP.makeGrid([]).time(2),1);
  approx(DSP.makeGrid([0,0,NaN,.5,1]).pos(.75),1.5);
  approx(DSP.makeGrid([.3]).pos(.8),1);
  for(const len of [0,1,10,100,400]){
    const t=DSP.tempoFine(new Float32Array(len),43.066);
    assert.equal(t.bpm,100);assert.equal(t.info.fallback,true);
  }
  const short=new Float32Array(30);short[5]=1;
  const t=DSP.tempoFine(short,43.066);assert.ok(Number.isFinite(t.bpm)&&t.bpm>=55&&t.bpm<=200);
  for(const bpm of [65,90,123]){
    const fps=43.066,x=new Float32Array(Math.round(fps*20));
    for(let p=0;p<x.length;p+=60*fps/bpm)x[Math.floor(p)]=5;
    const r=DSP.tempoFine(x,fps);
    assert.ok(Math.abs(r.bpm-bpm)<1,`${bpm}: ${r.bpm}`);assert.notEqual(r.info.fallback,true);
  }
  console.log('Variable-tempo mapping, sparse grid, silence and three tempo fixtures passed');
}


// Chord recognition and export: isolated voicings, not real-song accuracy.
(async()=>{
  const cases=[['C',0,'',[0,4,7]],['Am',9,'m',[0,3,7]],['G7',7,'7',[0,4,7,10]],
    ['Cmaj7',0,'maj7',[0,4,7,11]],['Dm7',2,'m7',[0,3,7,10]],['Bdim',11,'dim',[0,3,6]],
    ['Bm7b5',11,'m7b5',[0,3,6,10]],['Gsus4',7,'sus4',[0,5,7]],['Csus2',0,'sus2',[0,2,7]]];
  for(const [name,root,q,iv] of cases){
    const c=Array(12).fill(.02),b=Array(12).fill(.01);
    for(const n of iv)c[(root+n)%12]=1;c[root]=1.2;b[root]=1;
    const chroma=DSP.detectChords([c,c,c],[b,b,b],{tonic:0,mode:'major'});
    assert.ok(chroma.every(v=>v.name===name),name+' chroma');
    assert.equal(Score.chordIntervals(q).join(','),iv.join(','),name+' export intervals');
    const sr=22050,dur=3.3,x=new Float32Array(Math.round(sr*dur));
    const fBass=440*2**((43+((root+5)%12)-69)/12);
    const freqs=iv.map(n=>440*2**((60+root+n-69)/12));
    for(let i=0;i<x.length;i++){
      const t=i/sr;x[i]=.19*Math.sin(2*Math.PI*fBass*t);
      freqs.forEach((f,j)=>{x[i]+=(j===0?.13:.1)*Math.sin(2*Math.PI*f*t);});
    }
    const H=await DSP.analyzeHarmony(x,sr);
    assert.ok(H.chordsBeat.length>0&&H.chordsBeat.every(v=>v.name===name),name+' waveform: '+H.chordsBeat.map(v=>v.name).join(','));
  }
  const c=Array(12).fill(.02),b=Array(12).fill(.01);c[0]=1.2;c[4]=1;c[7]=1;c[11]=.2;b[0]=1;
  assert.equal(DSP.detectChords([c],[b],{tonic:0,mode:'major'})[0].name,'C','weak seventh is insufficient');
  const xml=Score.toMusicXML({title:'Chord export fixture',meter:4,bpm:120,fifths:0,mode:'major',notes:[],chords:cases.map((v,i)=>({u:i*16,root:v[1],q:v[2]}))});
  for(const kind of ['major-seventh','minor-seventh','diminished','half-diminished','suspended-fourth','suspended-second'])assert.ok(xml.includes('>'+kind+'</kind>'),kind+' XML');
  console.log('9 isolated chord voicings, weak-seventh protection, and extended MusicXML harmonies passed');
})().catch(e=>{console.error(e);process.exitCode=1});

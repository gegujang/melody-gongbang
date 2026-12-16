const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = {TextEncoder, TextDecoder, Uint8Array, console};
vm.runInNewContext(fs.readFileSync('score.js','utf8')+'\n'+fs.readFileSync('synth.js','utf8')+'\nglobalThis.score=Score; globalThis.synth=Synth;',ctx);
const {score, synth} = ctx;
const sc = { title:'test', mode:'minor', fifths:0, bpm:80, meter:6, beatType:8, lengthQ:7.5,
  measureStarts:[0,1.5,4.5], sections:[{q4:0,label:'Intro'},{q4:1.5,label:'Verse 1'},{q4:4.5,label:'Chorus'}],
  notes:[{q0:0,q1:.125,pitch:69,lyric:'가'},{q0:1.5,q1:4.5,pitch:72},{q0:4.5,q1:7.5,pitch:76}],
  chords:[{q4:0,root:9,q:'m'},{q4:1.5,root:9,q:'m'},{q4:4.5,root:9,q:'m'}] };
const before = JSON.stringify(sc);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7, `${a} != ${b}`);
assert.deepEqual(Array.from(score.arrangementBarStarts(sc)),sc.measureStarts);
assert.deepEqual(Array.from(score.chordsFromMelody({...sc,chords:[]}),c=>c.q4),sc.measureStarts);
for(const style of Object.keys(synth.STYLES)) {
  const A=synth.arrange(sc,{style,tempoPct:125,melodyGuide:true,melodyInst:'flute',adlib:false});
  near(A.bpm,100); near(A.countIn,1.8); assert.equal(A.clicks.length,6); near(A.clicks[5].t,1.5);
  const end=A.countIn+sc.lengthQ*A.spq;
  near(A.dur,end+2.5);
  assert.ok(A.ev.length>0);
  assert.ok(A.ev.every(e=>e.t>=A.countIn && e.t+e.d<=end+1e-7 && e.d>0 && e.p>=0 && e.p<=127 && e.v>=1 && e.v<=127));
  assert.ok(A.drum.every(d=>d.t>=A.countIn && d.t<end));
  const guide=A.ev.filter(e=>e.inst==='flute');
  assert.equal(guide.length,sc.notes.length);
  sc.notes.forEach((n,i)=>{near(guide[i].t,A.countIn+n.q0*A.spq);near(guide[i].d,(n.q1-n.q0)*A.spq);assert.equal(guide[i].p,n.pitch);});
  assert.deepEqual(Array.from(new Set(A.ev.filter(e=>e.inst!=='flute').map(e=>e.inst))).sort(),Array.from(synth.STYLES[style].inst).sort());
}
const folk=synth.arrange(sc,{style:'folkrock',countInBars:0});
const rock=synth.arrange(sc,{style:'rockballad',countInBars:0});
assert.ok(folk.ev.some(e=>e.inst==='guitar'));assert.ok(!folk.ev.some(e=>e.inst==='eguitar'));
assert.ok(rock.ev.some(e=>e.inst==='eguitar'));assert.ok(!rock.ev.some(e=>e.inst==='guitar'));
assert.ok(!rock.drum.some(d=>d.k==='snare' && d.t<4.5*rock.spq));
assert.ok(rock.drum.some(d=>d.k==='snare' && d.t>=4.5*rock.spq));
const solo=synth.arrange(sc,{style:'rockballad',inst:{guitar:true},drums:false,adlib:true,countInBars:0});
assert.ok(solo.ev.length>0 && solo.ev.every(e=>e.inst==='guitar'));assert.equal(solo.drum.length,0);
const silent=synth.arrange(sc,{style:'folkrock',inst:{},drums:false,adlib:true,countInBars:0});assert.equal(silent.ev.length,0);
assert.equal(JSON.stringify(sc),before);
assert.throws(()=>synth.arrange({...sc,bpm:0},{}));assert.throws(()=>synth.arrange({...sc,meter:0},{}));
assert.throws(()=>synth.arrange(sc,{melodyGuide:true,transpose:100}));
const midi=score.toArrangementMIDI(sc,rock,{});
assert.equal(Buffer.from(midi.subarray(0,4)).toString(),'MThd');
const reread=score.parseMIDI(midi);assert.equal(reread.meter,6);assert.equal(reread.beatType,8);near(reread.bpm,80);
assert.deepEqual(Array.from(reread.notes,n=>[n.q0,n.q1,n.pitch]),sc.notes.map(n=>[n.q0,n.q1,n.pitch]));
assert.equal(reread.notes[0].lyric,'가');
console.log('9 styles, 6/8 timing, pickup bars, sections, instrument selection, melody and MIDI round-trip passed');

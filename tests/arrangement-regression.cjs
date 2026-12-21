const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = {TextEncoder, TextDecoder, Uint8Array, console, DSP:{pcName:()=>"C"}};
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

// Chord qualities and phrase-aware accompaniment.
assert.deepEqual(Array.from(score.chordIntervals('m6')),[0,3,7,9]);
assert.deepEqual(Array.from(score.chordIntervals('sus2')),[0,2,7]);
assert.deepEqual(Array.from(score.chordIntervals('9')),[0,4,7,10,14]);
assert.equal(score.chordQuality('minor-sixth'),'m6');
assert.equal(score.chordQuality('dominant-ninth'),'9');
assert.equal(score.chordQuality('major','add9'),'add9');
const phrase={title:'Phrase',bpm:100,meter:4,beatType:4,mode:'minor',fifths:0,lengthQ:12,
  measureStarts:[0,4,8],sections:[{q4:0,label:'Verse'},{q4:8,label:'Outro'}],
  notes:[{q0:0,q1:6.8,pitch:60},{q0:8,q1:9,pitch:61}],
  chords:[{q4:0,root:0,q:'m'},{q4:4,root:0,q:'m'},{q4:8,root:5,q:'sus2'},{q4:9.5,root:7,q:'dim'}]};
const frozen=JSON.stringify(phrase);
const opt={style:'jazz',inst:{piano:true,bass:true},countInBars:0,drums:false};
const plain=synth.arrange(phrase,{...opt,adlib:false});
const filled=synth.arrange(phrase,{...opt,adlib:true});
assert.ok(filled.ev.length>plain.ev.length);
const adds=filled.ev.filter(e=>!plain.ev.some(x=>JSON.stringify(x)===JSON.stringify(e)));
assert.equal(adds.length,3);
assert.ok(adds.every(e=>e.t>=7*filled.spq&&e.t+e.d<=8*filled.spq+1e-7));
const busy={...phrase,notes:[{q0:0,q1:8,pitch:60},{q0:8,q1:9,pitch:61}]};
assert.equal(JSON.stringify(synth.arrange(busy,{...opt,adlib:true})),JSON.stringify(synth.arrange(busy,{...opt,adlib:false})));
const bass=plain.ev.filter(e=>e.inst==='bass');
assert.ok(bass.some(e=>Math.abs(e.t-plain.spq)<.01&&e.p%12===3),'minor jazz third');
assert.ok(bass.some(e=>Math.abs(e.t-9.5*plain.spq)<1e-8&&e.p%12===7),'syncopated ending chord');
const endVoices=plain.ev.filter(e=>e.t>=8*plain.spq&&e.inst==='piano');
assert.deepEqual(Array.from(new Set(endVoices.filter(e=>e.t<9.5*plain.spq).map(e=>e.p%12))).sort((a,b)=>a-b),[0,5,7]);
assert.deepEqual(Array.from(new Set(endVoices.filter(e=>e.t>=9.5*plain.spq).map(e=>e.p%12))).sort((a,b)=>a-b),[1,7,10]);
assert.ok(plain.ev.every(e=>e.t+e.d<=12*plain.spq+1e-7));
assert.equal(JSON.stringify(phrase),frozen);
console.log('Chord qualities, melody-rest fills, section boundary and exact ending chords passed');

// Verify the actual SMF chord track has C minor sixth, not a major triad.
const cm6=score.toMIDI({title:'Cm6',bpm:100,meter:4,fifths:0,mode:'minor',notes:[{u0:0,u1:4,pitch:60}],chords:[{u:0,root:0,q:'m6'}]});
const buf=Buffer.from(cm6);let pos=14;for(let i=0;i<2;i++)pos+=8+buf.readUInt32BE(pos+4);
const chordTrack=buf.subarray(pos+8,pos+8+buf.readUInt32BE(pos+4));
const actual=[];for(let i=0;i+2<chordTrack.length;i++)if(chordTrack[i]===0x91)actual.push(chordTrack[i+1]);
assert.deepEqual(actual,[48,51,55,57]);

const mockBuf={duration:3.5,sampleRate:44100};
assert.equal(synth.sustainLoop('strings',{builtin:true},mockBuf,1,1),null);
assert.equal(synth.sustainLoop('strings',{builtin:false},mockBuf,1,6),null);
const loop=synth.sustainLoop('strings',{builtin:true},mockBuf,1,6);
assert.ok(loop.start>0&&loop.end<mockBuf.duration*mockBuf.sampleRate&&loop.fade>0&&loop.end-loop.start>loop.fade*2);
assert.equal(synth.sustainLoop('guitar',{builtin:true},mockBuf,1,6),null);

const dynamics=synth.arrange({...sc,lengthQ:8,meter:4,beatType:4,measureStarts:[0,4],
 sections:[{q4:0,label:'Verse'},{q4:4,label:'Chorus'}],chords:[{q4:0,root:0,q:'maj'}]},
 {style:'rockballad',countInBars:0,inst:{piano:true,guitar:true}});
for(const name of ['piano','guitar']){
 const notes=dynamics.ev.filter(e=>e.inst===name);
 const verse=notes.filter(e=>e.t<4*dynamics.spq-0.01);
 assert(verse.length>0 && verse.length<notes.length/2);
}
const sync=synth.arrange({...sc,lengthQ:4,meter:4,beatType:4,measureStarts:[0],
 sections:[],chords:[{q4:0,root:0,q:''},{q4:1.5,root:7,q:''}]},
 {style:'rockballad',inst:{strings:true},countInBars:0});
const cut=1.5*sync.spq;
assert(sync.ev.some(n=>Math.abs(n.t-cut)<1e-7));
assert(sync.ev.every(n=>n.t>=cut-1e-7||n.t+n.d<=cut+1e-7));

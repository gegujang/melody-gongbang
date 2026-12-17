const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={TextEncoder,TextDecoder,Uint8Array};
vm.runInNewContext(['score.js','synth.js','studio_tracks.js'].map(p=>fs.readFileSync(p,'utf8')).join('\n')+'\nglobalThis.api={Score,Synth,StudioTracks}',ctx);
const {Score,Synth,StudioTracks:T}=ctx.api;
const score={title:'테스트',meter:4,beatType:4,bpm:90,mode:'minor',fifths:0,lengthQ:12,measureStarts:[0,4,8],
 sections:[{q4:0,label:'Intro'},{q4:4,label:'Verse'},{q4:8,label:'Interlude'}],notes:[{q0:4,q1:5,pitch:69,lyric:'가'}],
 chords:[{q4:0,root:9,q:'m'},{q4:4,root:9,q:'m'},{q4:8,root:9,q:'m'}]};
const options={style:'folkrock',inst:{guitar:true},vol:{guitar:.8},drums:false,transpose:0,tempoPct:100,melodyGuide:false,melodyInst:'flute',soloInst:'none',adlib:false,instrumentalSolo:true,countInBars:1,synthMode:'builtin'};
const original=JSON.stringify(score),A=Synth.arrange(score,options), before=JSON.stringify(A);
const solo=A.ev.filter(e=>e.inst==='eguitar');assert.ok(solo.length>0);assert.ok(solo.every(e=>{const q=(e.t-A.countIn)/A.spq;return q<4-1e-7||q>=8-1e-7;}));assert.equal(Synth.arrange(score,{...options,instrumentalSolo:false}).ev.some(e=>e.inst==='eguitar'),false);
const row=T.rows(A,'guitar')[0];
const B=T.change(A,score.lengthQ,'guitar',row.index,'update',{q:1.5,d:.5,p:72,v:101});
const updated=B.ev[row.index];assert.equal(updated.p,72);assert.equal(updated.v,101);assert.ok(Math.abs(updated.t-A.countIn-1.5*A.spq)<1e-8);assert.equal(JSON.stringify(A),before);
const C=T.change(B,score.lengthQ,'piano',null,'add',{q:2,d:.5,p:64,v:90});assert.equal(C.ev.length,A.ev.length+1);assert.ok(T.trackIds(C).includes('piano'));
const D=T.change(C,score.lengthQ,'drums',null,'add',{q:2.5,k:'snare',v:100});assert.equal(D.drum[0].k,'snare');
const E=T.change(D,score.lengthQ,'guitar',row.index,'delete');assert.equal(E.ev.length,C.ev.length-1);
assert.throws(()=>T.change(E,12,'guitar',null,'add',{q:11.9,d:1,p:64,v:90}));
assert.throws(()=>T.change(E,12,'guitar',null,'add',{q:0,d:1,p:128,v:90}));
assert.throws(()=>T.change(E,12,'piano',row.index,'delete'));
assert.equal(JSON.stringify(score),original);
const mixer={dryMode:true,masterLimiter:true,revDecay:1.8,revReturn:.3,dlyTime:.3,dlyFb:.35,dlyReturn:.25,masterLow:0,masterHigh:0,masterCompThresh:-14,tracks:[{id:'guitar',vol:.8,pan:-.2,mute:false,solo:true,low:1,mid:0,high:0,rev:.2,dly:.1}]};
const json=T.serialize({title:'테스트',lyrics:'가',score,arrangement:D,options,mixer});
const P=T.parse(json);assert.equal(P.lyrics,'가');assert.equal(P.score.notes[0].pitch,69);assert.deepEqual(JSON.parse(JSON.stringify(P.arrangement)),JSON.parse(JSON.stringify(D)));assert.equal(P.mixer.tracks[0].pan,-.2);assert.equal(P.options.instrumentalSolo,true);assert.equal(P.mixer.dryMode,true);
const bad=JSON.parse(json);bad.arrangement.ev[0].p=999;assert.throws(()=>T.parse(JSON.stringify(bad)));assert.throws(()=>T.parse('not json'));assert.throws(()=>T.parse(JSON.stringify({...bad,version:2})));
const midi=Score.parseMIDI(Score.toArrangementMIDI(P.score,P.arrangement,P.options));assert.equal(midi.notes[0].pitch,69);assert.equal(midi.notes[0].lyric,'가');
assert.ok(T.stem(D,'piano').ev.every(e=>e.inst==='piano'));assert.equal(T.stem(D,'drums').ev.length,0);
console.log('Intro/interlude solo, immutable note and drum edits, validation, project round-trip and MIDI preservation passed');

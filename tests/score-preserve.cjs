const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx={};
vm.runInNewContext(fs.readFileSync('score.js','utf8')+'\nglobalThis.api=Score;',ctx);
const grid={pos:t=>t};
const notes=[{on:0,off:.08,pitch:60},{on:.09,off:.2,pitch:61},{on:1,off:1.25,pitch:61},{on:1.5,off:1.75,pitch:61}];
const before=JSON.stringify(notes);
const q=ctx.api.quantize(notes,grid,4,false,true);
assert.equal(q.length,4);
assert.equal(q.map(n=>n.pitch).join(','),'60,61,61,61');
assert.ok(q.every((n,i)=>n.u1>n.u0&&(!i||q[i-1].u1<=n.u0)));
assert.equal(q[3].u0-q[2].u1,1);
assert.equal(JSON.stringify(notes),before);
assert.equal(ctx.api.quantize(notes,grid,4,false,false).length<4,true);
console.log('6 score preservation assertions passed');

const minor={mode:'minor',fifths:0,meter:4,lengthQ:8,notes:[{q0:0,q1:1,pitch:69},{q0:1,q1:2,pitch:72},{q0:2,q1:4,pitch:76}]};
const original=JSON.stringify(minor);
const harmony=ctx.api.chordsFromMelody(minor);
assert.equal(harmony[0].root,9);
assert.equal(harmony[0].q,'m');
assert.equal(harmony[1].root,9);
assert.equal(JSON.stringify(minor),original);
assert.equal(ctx.api.chordsFromMelody({...minor,meter:0}).length,0);
console.log('5 accompaniment assertions passed');


// Timed automatic lyrics: do not use instrumental notes merely to fill a word.
const lyricFixture = [{on:0,off:.5,pitch:60},{on:2,off:2.4,pitch:62},{on:2.5,off:3,pitch:64},{on:12,off:13,pitch:65}];
const words = [{text:'가나',t0:2,t1:3},{text:'오류',t0:7,t1:8},{text:'잘못',t0:NaN,t1:9}];
const syl = ctx.api.toSyllables(words);
assert.equal(syl.map(s=>s.s).join(''),'가나오류');
assert.equal(ctx.api.alignSyllables(lyricFixture,syl),2);
assert.equal(lyricFixture.map(n=>n.lyric||'-').join(''),'-가나-');
assert.equal(lyricFixture.map(n=>n.pitch).join(','),'60,62,64,65');
const held = [{on:0,off:3,pitch:60}];
const split = ctx.api.splitForSyllables(held,[{t0:2},{t0:1},{t0:1},{t0:NaN}]);
assert.equal(split.map(n=>`${n.on}:${n.off}`).join(','),'0:1,1:2,2:3');
const typed = [{on:0,off:1,pitch:60}];
assert.equal(ctx.api.alignSyllables(typed,[{s:'가',t0:5,ui:4}],{skip:6,cap:2.5}),1);
assert.equal(typed[0].sylIdx,4);
console.log('7 Korean lyric timing and preservation assertions passed');


// Exercise the real buildSong and musicEnd functions without a DOM.
const appSource=fs.readFileSync('app.js','utf8');
const start=appSource.indexOf('  function musicEnd(x, sr) {');
const end=appSource.indexOf('  // 2.3단계: 구간 연습기호',start);
assert.ok(start>=0&&end>start);
const audioCtx={};
vm.runInNewContext(fs.readFileSync('dsp.js','utf8')+'\n'+fs.readFileSync('score.js','utf8')+'\n'+appSource.slice(start,end)+'\nglobalThis.api={musicEnd,buildSong};',audioCtx);
const {musicEnd,buildSong}=audioCtx.api;
const makeHarmony=(musicEnd,phase=0,meter=4)=>({beats:Array.from({length:17},(_,i)=>i*.5),phase,meter,musicEnd,fifths:0,key:{mode:'major'},chordsBeat:Array.from({length:17},()=>({root:0,q:'',name:'C'}))});
const vocal=[{on:2.5,off:3,pitch:60,lyric:'가'}];
const late=buildSong(makeHarmony(8.03),vocal,'tail',1,true,true);
assert.equal(late.song.nBars,5);
assert.equal(buildSong(makeHarmony(8),vocal,'boundary',1,true,true).song.nBars,4);
const pickup=buildSong(makeHarmony(8,2),vocal,'pickup',1,true,true);
assert.equal(pickup.b0,-2);assert.equal(pickup.song.notes[0].u0,28);assert.ok(pickup.song.chords[0].u<pickup.song.notes[0].u0);
const triple=buildSong(makeHarmony(0,0,3),[],'short triple',1,false,true);
assert.equal(triple.song.nBars,1);
const partial=new Float32Array(101);partial[100]=.5;
assert.equal(musicEnd(partial,1000),.101);assert.equal(musicEnd(new Float32Array(101),1000),0);
const tailSilence=new Float32Array(200);tailSilence.fill(.5,0,90);
assert.equal(musicEnd(tailSilence,1000),.1);
console.log('Full-length score: partial final measure, exact boundary, pickup and short triple passed');

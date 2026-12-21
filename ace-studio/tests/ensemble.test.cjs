'use strict';
const assert=require('node:assert/strict'),C=require('../cubase.js'),P=require('../piano.js');
const vocal=[{on:8,off:51,pitch:67},{on:66,off:118,pitch:60}];
const song={bpm:80,seconds:120,vocalSeparated:true,parts:[{}, {notes:vocal}],
  changes:Array.from({length:40},(_,i)=>({on:i*3,off:i*3+3,root:[7,2,4,0][i%4],q:i%4===2?'m':''}))};
const original=JSON.stringify(song),seen=new Set();
for(const style of ['band','cinema','unplugged']){
  const parts=C.arrange(song,style);
  assert.deepEqual(parts.map(p=>p.channel),[0,1,2,9,3,4]);
  assert.deepEqual(parts,C.arrange(song,style));
  for(const p of parts){
    const prev=new Map();
    for(const n of p.notes){
      assert(n.on>=0&&n.off<=120&&n.off>n.on);
      assert(n.on>=(prev.get(n.pitch)||0));prev.set(n.pitch,n.off);
      if(p.inst==='eguitar')assert(vocal.every(v=>n.off<=v.on||n.on>=v.off));
    }
  }
  const solo=parts.at(-1).notes;
  assert(solo.some(n=>n.on>51&&n.off<66));
  const files=C.arrangementFiles(song,style);assert.equal(files.length,8);
  const restored=P.read(files[0].data);
  assert.equal(restored.parts.length,6);assert.equal(restored.parts.at(-1).inst,'eguitar');
  seen.add(JSON.stringify(parts));
}
assert.equal(seen.size,3);assert.equal(JSON.stringify(song),original);
const continuous={...song,parts:[{}, {notes:[{on:0,off:120}]}]};
assert.equal(C.sections(continuous).solo,null);
assert(!C.arrange(continuous,'band').some(p=>p.inst==='eguitar'));
assert.deepEqual(C.arrange({...song,changes:[]},'band'),[]);
console.log('PASS: three arrangements, vocal gaps, timing, solo omission, MIDI export and repeatability');
const rock=C.arrange(song,'rock');
assert(rock[2].notes.some(n=>n.velocity===66&&Math.abs(n.on%3-2.625)<.01));
assert(rock[3].notes.some(n=>n.pitch===47)&&rock[3].notes.some(n=>n.pitch===45));

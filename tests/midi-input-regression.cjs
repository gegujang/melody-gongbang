const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={TextEncoder,TextDecoder,DataView,Uint8Array,ArrayBuffer};
vm.runInNewContext(fs.readFileSync('score.js','utf8')+'\nglobalThis.score=Score;',ctx);
const Score=ctx.score;
function file(events,division=480,format=0,ntr=1){
  const h=Buffer.alloc(22),b=Buffer.from(events);
  h.write('MThd');h.writeUInt32BE(6,4);h.writeUInt16BE(format,8);h.writeUInt16BE(ntr,10);h.writeUInt16BE(division,12);h.write('MTrk',14);h.writeUInt32BE(b.length,18);
  return Uint8Array.from(Buffer.concat([h,b]));
}
// Include arbitrary SysEx with multi-byte payload and running status channel event.
const sample=[0,0xff,0x51,3,7,0xa1,0x20,0,0xf0,3,0x7d,1,0xf7,0,0x90,60,90,0x83,0x60,60,0,0,0xff,0x2f,0];
const p=Score.parseMIDI(file(sample));assert.equal(p.notes.length,1);assert.equal(p.notes[0].pitch,60);assert.equal(p.notes[0].q1,1);assert.equal(p.bpm,120);
assert.throws(()=>Score.parseMIDI(Uint8Array.of(1,2,3)),/헤더/);
assert.throws(()=>Score.parseMIDI(file(sample,0)),/헤더/);
assert.throws(()=>Score.parseMIDI(file(sample,0xe728)),/헤더/);
assert.throws(()=>Score.parseMIDI(file(sample,480,2)),/헤더/);
assert.throws(()=>Score.parseMIDI(file([0x81,0x81,0x81,0x81,0x01])),/가변 길이/);
assert.throws(()=>Score.parseMIDI(file([0,60,90])),/러닝/);
assert.throws(()=>Score.parseMIDI(file([0,0xf0,5,1,2])),/SysEx/);
assert.throws(()=>Score.parseMIDI(file([0,0xff,0x51,3,0,0,0])),/템포 0/);
assert.throws(()=>Score.parseMIDI(file([0,0xff,0x03,20,1])),/메타/);
assert.throws(()=>Score.parseMIDI(file(sample).slice(0,-1)),/잘린 트랙/);
assert.throws(()=>Score.parseMIDI(file([0,0xf1,0])),/상태/);
console.log('MIDI parser: valid running status and SysEx, malformed/truncated/overflow headers and events rejected');

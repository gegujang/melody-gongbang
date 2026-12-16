const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = {Blob, TextEncoder, TextDecoder, Uint8Array};
vm.runInNewContext(['score.js','synth.js','mix.js'].map(p=>fs.readFileSync(p,'utf8')).join('\n')+'\nglobalThis.api={Score,Synth,Mix};',ctx);
const {Score,Synth,Mix}=ctx.api;
(async()=>{
  for(const [meter,beatType,bpm] of [[4,4,80],[3,4,93],[6,8,110]]) {
    const sc={meter,beatType,bpm,lengthQ:4,notes:[{q0:0,q1:1,pitch:60}],chords:[{q4:0,root:0,q:''}]};
    const A=Synth.arrange(sc,{style:'folkrock',tempoPct:115});
    const sampleRate=44100,start=Math.round(A.countIn*sampleRate), end=Math.ceil(A.dur*sampleRate);
    const L=new Float32Array(end),R=new Float32Array(end);
    // Test marker at the same point as score time zero; a later marker must retain its relative offset.
    L[start]=.5; R[start]=-.5; L[start+100]=.25;
    const audio={sampleRate,length:end,numberOfChannels:2,getChannelData:i=>i?R:L};
    const wav=await Mix.stemWavBlob(audio,A.countIn).arrayBuffer();
    const view=new DataView(wav);
    assert.equal(Buffer.from(wav).subarray(0,4).toString(),'RIFF');
    assert.equal(view.getUint32(24,true),sampleRate);
    assert.equal(view.getUint32(40,true),(end-start)*4);
    assert.ok(Math.abs(view.getInt16(44,true)-16384)<=2);
    assert.ok(Math.abs(view.getInt16(46,true)+16384)<=2);
    assert.ok(Math.abs(view.getInt16(44+100*4,true)-8192)<=2);
    assert.equal(L[start],.5);assert.equal(R[start],-.5);
    const midi=Score.parseMIDI(Score.toArrangementMIDI(sc,A));
    assert.equal(midi.notes[0].q0,0);
    assert.equal((await Mix.stemWavBlob(audio,0).arrayBuffer()).byteLength,44+end*4);
    assert.throws(()=>Mix.stemWavBlob(audio,-1));assert.throws(()=>Mix.stemWavBlob(audio,NaN));
    assert.throws(()=>Mix.stemWavBlob(audio,end/sampleRate));
  }
  console.log('WAV stems and MIDI share score start at 4/4, 3/4 and 6/8 with tempo scaling');
})().catch(e=>{console.error(e);process.exitCode=1;});

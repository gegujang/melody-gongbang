'use strict';
const a=require('node:assert/strict'),m=require('./voice.js');
const x=m.monoFromChannels([Float32Array.of(1,-1,.5),Float32Array.of(0,0,.5)]);
a.deepEqual([...x],[.5,-.5,.5]);
const q=m.encodeMonoWav(Float32Array.of(-1,0,1),44100),d=new DataView(q.buffer);
a.equal(q.buffer.byteLength,50);a.equal(d.getUint16(22,true),1);
a.equal(d.getUint32(24,true),44100);a.equal(d.getInt16(44,true),-32768);
a.equal(d.getInt16(48,true),32767);a.match(m.qualityMessage(q),/클리핑/);
a.throws(()=>m.encodeMonoWav([],44100));a.equal(m.durationLabel(123),'2분 03초');
console.log('PCM WAV, mono mix, validation, clipping test PASS');


const sr=8000,l=new Float32Array(sr*25).fill(.25),r=new Float32Array(sr*25).fill(-.5);
const clip=new DataView(m.encodeVoiceExcerpt([l,r],sr,3,20));
a.equal(clip.byteLength,44+sr*20*4);a.equal(clip.getUint16(22,true),2);
a.equal(clip.getInt16(44,true),8192);a.equal(clip.getInt16(46,true),-16384);
a.throws(()=>m.encodeVoiceExcerpt([l,r],sr,25,20),/시험 위치/);
a.throws(()=>m.encodeVoiceExcerpt([l,r],sr,0,21));
a.deepEqual(m.voiceInferenceSettings({indexRate:.9,pitch:0,f0Method:'rmvpe',embedderModel:'contentvec'}),{indexRate:.9,pitch:0,f0Method:'rmvpe',embedderModel:'contentvec'});
a.throws(()=>m.voiceInferenceSettings({indexRate:2,pitch:0,f0Method:'rmvpe',embedderModel:'contentvec'}));
console.log('20-second stereo preview and validated inference settings PASS');

const signal=m.voiceSignalStats([new Float32Array(8000).fill(.2),new Float32Array(8000).fill(-.2)],8000);
a.equal(signal.duration,1);a.ok(signal.rms>.19);a.equal(signal.clipRatio,0);
a.equal(m.voiceResultCheck(signal,signal).fatal,'');
a.match(m.voiceResultCheck(signal,m.voiceSignalStats([new Float32Array(8000)],8000)).fatal,/무음/);
a.match(m.voiceResultCheck({...signal,duration:20},signal).fatal,/길이/);
a.match(m.voiceResultCheck(signal,{...signal,clipRatio:.01}).label,/클리핑/);
a.throws(()=>m.voiceSignalStats([Float32Array.of(NaN)],8000));
console.log('local voice output signal checks PASS');

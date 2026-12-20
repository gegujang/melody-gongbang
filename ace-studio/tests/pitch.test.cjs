const assert=require('node:assert/strict');
const {lowerPCM,pcmWav}=require('../pitch.js');
const {shiftKey,payload}=require('../studio.js');
assert.equal(shiftKey('G Major',-3),'E Major');
assert.equal(shiftKey('C Minor',-5),'G Minor');
const req=payload({model:'acestep-v15-turbo',bpm:70,duration:220,prompt:'Korean rock ballad',voice:'husky',format:'wav',lyrics:'저녁'});
assert.match(req.prompt,/bass-baritone/);
for(const step of [-2,-3,-4,-5]){
  const x=new Float32Array(48000*4);
  for(let i=0;i<x.length;i+=2)x[i]=x[i+1]=.6*Math.sin(Math.PI*i*440/48000);
  const y=lowerPCM(x,step),w=pcmWav(y);
  let count=0;
  for(let i=48000;i<144000;i+=2){
    if(y[i]<0&&y[i+2]>=0)count++;
    assert.equal(y[i],y[i+1]);
  }
  assert(Math.abs(count-440*2**(step/12))<2);
  assert.equal(w.byteLength,44+2*x.length);
}
console.log('PASS: stereo pitch, duration, key, singer prompt');

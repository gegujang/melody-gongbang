const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('studio_tracks.js','utf8');
const {cleanMidi}=vm.runInNewContext(source+'\nStemMidi',{TextEncoder});
assert.match(source,/data-midi-style><option value="clean" selected>/);
const hit=(pitch,on,off,velocity=95)=>({pitch,on,off,velocity});
const chord=[hit(48,0,.6),hit(55,0,.6),hit(60,0,.6),hit(79,.15,.243,67),hit(60,.62,.71,65)];
const copy=JSON.stringify(chord);
const clean=cleanMidi(chord,'piano',104);
assert.equal(clean.length,3);
assert.equal(clean[2].off,.71);
assert.equal(JSON.stringify(chord),copy);
for(const kind of ['bass','vocals']){
  const n=cleanMidi([hit(48,0,.25),hit(49,.25,.29),hit(48,.29,.7)],kind,80);
  assert.equal(n.length,1);assert.equal(n[0].off,.7);
}
for(const kind of ['drums','piano','guitar','vocals','bass']){
  const fast=[0,.083,.166,.333,.5,.833].map(t=>hit(60,t,t+.06));
  assert.equal(JSON.stringify(cleanMidi(fast,kind,120)),JSON.stringify(fast));
}
assert.equal(cleanMidi([hit(36,0,.07),hit(36,.02,.09,52),hit(42,.02,.09)],'drums',80).length,2);
assert.equal(cleanMidi([hit(48,0,.5),hit(52,.2,.293,70)],'guitar',180).length,2);
// A quiet chord tone should survive regardless of voicing or input order.
for(const instrument of ['guitar','piano','strings']){
  for(const pitch of [48,67]){
    const pair=[hit(60,0,.5),hit(pitch,0,.093,68)];
    assert.equal(cleanMidi(pair,instrument,90).length,2);
    assert.equal(cleanMidi(pair.reverse(),instrument,90).length,2);
  }
  const held=hit(48,0,.9);
  const strum=[held,hit(60,.3,.393,68),hit(64,.34644,.52,95)];
  assert.equal(cleanMidi(strum,instrument,90).length,3);
  assert.equal(cleanMidi([held,hit(60,.3,.393,68)],instrument,90).length,1);
  const repeated=[hit(60,0,.19,102),hit(64,0,.19,100),hit(60,.21,.303,67),hit(64,.21,.303,69)];
  assert.equal(cleanMidi(repeated,instrument,90).length,4);
}
// A brief cluster of upper partials inside a sustained note can mimic a chord.
for(const instrument of ['piano','guitar']){
  const root=hit(48,0,1,108);
  const cluster=[hit(67,.3,.393,70),hit(72,.3,.393,68)];
  assert.equal(cleanMidi([root,...cluster],instrument,90).length,1);
  assert.equal(cleanMidi([root,...cluster,hit(64,.3,.6,90)],instrument,90).length,4);
  assert.equal(cleanMidi([root,hit(67,.3,.393,90),cluster[1]],instrument,90).length,3);
  assert.equal(cleanMidi([root,hit(67,.3,.393,70),hit(71,.3,.393,68)],instrument,90).length,3);
  assert.equal(cleanMidi([root,hit(67,.05,.25,95),...cluster],instrument,90).length,4);
  assert.equal(cleanMidi([root,...cluster],instrument,180).length,3);
}
console.log('cleanup PASS');

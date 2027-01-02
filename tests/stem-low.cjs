const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
for(const p of ['dsp.js','studio_tracks.js'])vm.runInThisContext(fs.readFileSync(p,'utf8'));
async function test(kind,signal,expected){
 const x=Float32Array.from({length:11025},(_,i)=>i<1103?0:signal(i/11025-.1));
 const notes=await StemMidi.pitchNotes(x,kind,null,()=>{});
 assert.deepEqual(notes.map(n=>n.pitch).sort(),expected);
}
(async()=>{
 const sine=cycles=>Math.sin(2*Math.PI*cycles);
 for(const [f,p] of [[30.87,23],[36.71,26],[41.2,28],[55,33],[82.4,40]])
   await test('bass',t=>.2*sine(t*f)+.45*sine(2*t*f),[p]);
 for(const f of [90,100,110,120,130,140,150,160,180]){
   const kick=t=>sine(55*t+(f-55)*(1-Math.exp(-40*t))/40)*Math.exp(-16*t);
   await test('drums',t=>.7*kick(t),[36]);
   await test('drums',t=>.6*kick(t)+.35*sine(170*t)*Math.exp(-8*t),[36,45]);
 }
 await test('drums',t=>.7*sine(100*t)*Math.exp(-16*t),[36]);
 await test('drums',t=>.7*sine(170*t)*Math.exp(-16*t),[45]);
 console.log('25 PASS');
})();

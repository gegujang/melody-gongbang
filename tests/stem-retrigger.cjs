const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
for(const p of ['dsp.js','score.js','studio_tracks.js'])vm.runInThisContext(fs.readFileSync(p,'utf8'));
(async()=>{
for(const instrument of ['guitar','piano'])for(const repeated of [false,true]){
 const x=Float32Array.from({length:11025},(_,i)=>{
   const t=i/11025,age=repeated?t%.5:t;
   return .5*Math.sin(2*Math.PI*440*t)*Math.exp(-7*age)*Math.min(1,age*250);
 });
 const notes=StemMidi.cleanMidi(await StemMidi.pitchNotes(x,instrument,null,()=>{}),instrument,120);
 const song=Score.parseMIDI(Score.toStemMIDI([{label:'Keys',kind:instrument,notes}],120,1));
 console.log(song.notes);
 assert.equal(song.notes.length,repeated?2:1);
 if(repeated)assert(Math.abs(song.notes[1].q0-1)<.08);
}
})();
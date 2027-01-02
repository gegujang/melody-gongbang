const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const {tidyTiming,midiChanges}=vm.runInNewContext(fs.readFileSync('studio_tracks.js','utf8')+'\nStemMidi',{TextEncoder});
const hit=(on,off,pitch=60)=>({on,off,pitch});
for(const bpm of [65,104,120,129.5,300]){
 const step=15/bpm,beat=4*step;
 const src=[hit(beat+.003,2*beat-.003)];
 const [n]=tidyTiming(src,'bass',bpm,5);
 assert.equal(n.on,beat);assert.equal(n.off,2*beat);
 assert.equal(src[0].on,beat+.003);
 for(const k of ['drums','vocals'])assert.equal(tidyTiming(src,k,bpm,5),src);
}
for(const seq of [[hit(.505,.56)],[hit(.503,.746),hit(.519,.75,65)],[hit(1/3,.47)],[hit(.476,.74)],[hit(.503,.74),hit(.503,.56,68)]]){
 assert.deepEqual(structuredClone(tidyTiming(seq,'guitar',120,1)),seq);
}
assert.equal(tidyTiming([hit(.5,.995)],'piano',120,.995)[0].off,.995);
console.log('PASS');
const pair=[hit(.503,.997),hit(1,1.5)];
const changes=midiChanges([...pair,hit(.1,.12)],pair,tidyTiming(pair,'piano',120,2));
assert.deepEqual(structuredClone(changes),{rawCount:3,count:2,adjusted:1});
assert.equal(midiChanges(pair,pair,pair).adjusted,0);
assert.equal(midiChanges([],[],[]).adjusted,0);
console.log('Comparison PASS');

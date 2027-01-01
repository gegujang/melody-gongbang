// Run from repository root: node tests/stem-midi-timing.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const Score=vm.runInNewContext(fs.readFileSync('score.js','utf8')+'\nScore',{TextEncoder});
for(const bpm of [65,104,120,129.5,300]){
  const tempo=Math.round(60000000/bpm),tick=t=>Math.round(t*480000000/tempo);
  const hit=(on,off,pitch,velocity=80)=>({on,off,pitch,velocity});
  const notes=[hit(.5,.9,60),hit(.1,.7,60),hit(.10001,.4,60,110),hit(.1,.8,64),hit(.999999,1,62)];
  const stems=[{label:'Keys',kind:'piano',notes},{label:'Kick',kind:'drums',notes:[hit(.5,.55,36)]}];
  const b=Buffer.from(Score.toStemMIDI(stems,bpm,1));
  let i=14;
  const vlq=()=>{let n=0;do{n=n*128+(b[i]&127);}while(b[i++]&128);return n;};
  for(let track=0;track<3;track++){
    assert.equal(b.toString('ascii',i,i+4),'MTrk');
    const end=i+8+b.readUInt32BE(i+4);i+=8;
    let time=0;const events=[];
    while(i<end){
      time+=vlq();const op=b[i++];
      if(op===255){i++;const len=vlq();i+=len;}
      else if((op&240)===192)i++;
      else events.push([time,op,b[i++],b[i++]]);
    }
    assert.equal(time,tick(1));
    if(track===1){
      assert.deepEqual(events.filter(e=>e[2]===60),[[tick(.1),144,60,110],[tick(.5),128,60,0],[tick(.5),144,60,80],[tick(.9),128,60,0]]);
      assert.deepEqual(events.filter(e=>e[2]===64).map(e=>e[0]),[tick(.1),tick(.8)]);
      assert.deepEqual(events.slice(-2).map(e=>e[0]),[tick(1)-1,tick(1)]);
    }
    if(track===2)assert.deepEqual(events,[[tick(.5),153,36,80],[tick(.55),137,36,0]]);
  }
  assert.equal(i,b.length);
  console.log(bpm,'PASS');
}

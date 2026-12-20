'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const f of ['dsp','score'])vm.runInThisContext(fs.readFileSync(__dirname+'/../../'+f+'.js','utf8'));
global.CubaseExport=require('../cubase.js');
const P=require('../production.js');
global.AudioBuffer=class{
  constructor(o){Object.assign(this,o);this.duration=this.length/this.sampleRate;this.data=Array.from({length:o.numberOfChannels},()=>new Float32Array(o.length));}
  getChannelData(c){return this.data[c];}
};
(async()=>{
  const p={inst:'piano',name:'Melody',notes:Array.from({length:16},(_,i)=>({on:i,off:i+.7,pitch:[60,64,67,72][i%4],velocity:87}))};
  const s={title:'연습',seconds:16,bpm:60,parts:[p]};
  const score=P.score(s,0),xml=Score.toMusicXML(score);
  assert(xml.includes('score-partwise'));assert.equal(score.nBars,4);
  assert.deepEqual(P.backing(s,0,'band').parts[0],p);
  const edited=P.rewrite(s,0,2,3);
  assert.deepEqual(edited.slice(0,4),p.notes.slice(0,4));assert.deepEqual(edited.slice(-4),p.notes.slice(-4));
  assert.notDeepEqual(edited,p.notes);
  assert.deepEqual(edited.map(n=>n.on),p.notes.map(n=>n.on));
  assert.notDeepEqual(P.expression(p),p);
  const audio=new AudioBuffer({sampleRate:44100,length:88200,numberOfChannels:1});
  const x=audio.data[0];
  for(let i=0;i<x.length;i++)x[i]=.4*Math.sin(2*Math.PI*447*i/44100);
  const f=await DSP.yinPitch(x.filter((_,i)=>!(i%4)),11025,96,null,{centered:true,fmin:63,fmax:990});
  const out=P.tune(audio,f,70,1,0);
  const hz=out.data[0].reduce((n,v,i,a)=>n+Number(i&&v>=0&&a[i-1]<0),0)/2;
  console.log('corrected',hz);assert(Math.abs(hz-440)<2);assert.equal(out.length,x.length);
  assert(P.balance([{audio,name:'보컬'}],'rock')[0].compress>0);
  const signal=new Float32Array(44100);signal[11760]=1;
  const contour={f0:new Float32Array(100),conf:new Float32Array(100).fill(1),hop:1,sr:100};
  contour.f0.fill(220,27,50);
  assert.equal(P.alignPhrases([signal],contour,120),1);
  assert.equal(signal.indexOf(1),11760-882);
  const drums=new Float32Array(11025);drums.fill(.8,1000,1100);drums.fill(.7,4000,4100);
  assert.equal(P.drumNotes(drums,11025).length,2);
  console.log('PASS: score, MusicXML, backing, variation boundaries, tone correction, balance, drum attacks');
})().catch(e=>{console.error(e);process.exitCode=1;});

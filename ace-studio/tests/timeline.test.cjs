'use strict';
const assert=require('node:assert/strict'),T=require('../timeline.js'),P=require('../pro.js');
global.crypto??=require('node:crypto').webcrypto;
global.AudioBuffer=class {
  constructor(options){Object.assign(this,options);this.data=Array.from({length:this.numberOfChannels},()=>new Float32Array(this.length));}
  getChannelData(c){return this.data[c];}
  copyToChannel(data,c){this.data[c].set(data);}
};
function row(...channels){
  const audio=new AudioBuffer({sampleRate:44100,length:channels[0].length,numberOfChannels:channels.length});
  channels.forEach((data,i)=>audio.copyToChannel(data,i));
  return {audio,name:'보컬',...P.defaults()};
}
const read=(r,c=0)=>Array.from(r.audio.getChannelData(c));
(async()=>{
  const ed=T.editor(),s=row([1,2,3,4],[4,3,2,1]),d=row([7,8]);
  const original=s.audio;
  ed.apply(s,1,3,'copy');assert.equal(ed.undo,false);
  ed.apply(d,1,1,'paste');
  assert.deepEqual(read(d),[7,2,3,8]);assert.deepEqual(read(d,1),[7,3,2,8]);
  ed.apply(s,1,3,'cut');assert.deepEqual(read(s),[1,4]);
  ed.restore(false);assert.equal(s.audio,original);
  ed.restore(true);assert.deepEqual(read(s),[1,4]);
  ed.apply(s,5,5,'move');assert.deepEqual(read(s),[0,0,0,0,0,1,4]);
  assert.throws(()=>ed.apply(s,0,2,'cut'));
  assert.throws(()=>ed.apply(s,5,7,'cut'));
  assert.throws(()=>ed.apply(s,16000000,16000000,'move'));
  const file=await P.pack('test',[s,d],-16);
  const opened=(await P.unpack(file)).tracks;
  assert.deepEqual(opened,[s,d]);
  T.editor().apply(opened[0],0,0,'move');assert.deepEqual(read(opened[0]),[1,4]);
  ed.apply(s,1,1,'move');assert.deepEqual(read(s),[0,1,4]);
  const f=row([1,1,1,1,1]);
  ed.apply(f,0,3,'in');ed.apply(f,2,5,'out');assert.deepEqual(read(f),[0,.5,1,.5,0]);
  ed.restore(false);ed.apply(f,0,2,'cut');assert.equal(ed.redo,false);
  assert.deepEqual(read(f),[1,1,1]);
  const make=()=>({style:{},classList:{toggle(){}},children:[],add(){},append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},getContext(){return {fillRect(){}};},getBoundingClientRect(){return {left:0,width:100};},setPointerCapture(){}});
  const elements={};global.document={getElementById:id=>elements[id]??=make(),createElement:make};
  global.Option=class {};
  const el=id=>document.getElementById('tl-'+id);
  el('zoom').value='1';
  const track=row([1,2,3,4]);let updates=0;
  const ui=T.mount({get:()=>[track],locked:()=>false,stop(){},seek(){},change(){updates++;}});
  ui.reset();
  function drag(x,y){
    const lane=el('board').children.at(-1);
    const event={button:0,preventDefault(){},pointerId:1,clientX:x};
    lane.onpointerdown(event);event.clientX=y;lane.onpointermove(event);lane.onpointerup(event);
  }
  drag(75,25);el('cut').onclick();assert.deepEqual(read(track),[1,4]);
  el('undo').onclick();assert.deepEqual(read(track),[1,2,3,4]);
  el('move').checked=true;drag(10,60);assert.deepEqual(read(track),[0,0,1,2,3,4]);
  el('undo').onclick();el('redo').onclick();assert.equal(track.lead,2);
  assert.equal(updates,5);
  el('move').onchange();assert.equal(el('steps').hidden,false);
  const lane=el('board').children.at(-1),down={button:0,preventDefault(){},pointerId:7,clientX:65};
  lane.onpointerdown(down);lane.onpointerup({...down,clientX:0});
  assert.equal(track.lead,0);assert.deepEqual(read(track),[1,2,3,4]);
  el('earlier').onclick();assert.match(el('status').textContent,/0초/);
  el('later').onclick();assert.equal(track.lead,4410);
  el('earlier').onclick();assert.equal(track.lead,0);
  const next=el('board').children.at(-1);
  next.onpointerdown(down);next.onpointermove({...down,clientX:95});next.onpointercancel();
  assert.equal(track.lead,0);assert.equal(next.children[0].style.left,'0%');
  el('move').checked=false;el('move').onchange();assert.equal(el('steps').hidden,true);
  console.log('PASS: pointer selection and move, mono/stereo edits, fade endpoints, history, MGP round trip');
})().catch(e=>{console.error(e);process.exitCode=1;});

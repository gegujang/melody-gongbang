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
  let resize;
  global.ResizeObserver=class{constructor(cb){resize=cb;}observe(view){assert.equal(view,el('scroll'));}};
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
  const view=el('scroll'),board=el('board');
  const at=fraction=>ui.update(track.audio.length*fraction/44100);
  for(const zoom of [1,2,4,8]){
    view.clientWidth=500;view.scrollLeft=0;view.scrollWidth=zoom*500;
    el('zoom').value=String(zoom);at(0);el('zoom').onchange();
    for(let i=0;i<=1000;i++){
      at(i/1000);
      const x=Math.min(view.scrollWidth*i/1000,view.scrollWidth-2)-view.scrollLeft;
      assert(Math.abs(parseFloat(el('cursor').style.left)-view.scrollLeft-x)<.01);assert(x>=0&&x<=498,'cursor outside viewport at '+i+' zoom '+zoom);
    }
    assert.equal(view.scrollLeft,view.scrollWidth-500);
    at(.1);assert.equal(view.scrollLeft,Math.max(0,zoom*50-250));
    at(0);assert.equal(view.scrollLeft,0);
  }
  at(.5);assert.equal(view.scrollLeft,1750);
  view.clientWidth=250;view.scrollWidth=2000;resize();assert.equal(view.scrollLeft,875);
  const held=board.children.at(-1);
  held.onpointerdown(down);at(.85);assert.equal(view.scrollLeft,875);
  held.onpointercancel();at(.85);assert.equal(view.scrollLeft,1575);
  view.scrollLeft=1700;at(.5);assert.equal(view.scrollLeft,875);
  at(0);assert.equal(view.scrollLeft,0);
  console.log('PASS: playback follow at 1/2/4/8x, seek, rewind, resize and drag guard');
  console.log('PASS: pointer selection and move, mono/stereo edits, fade endpoints, history, MGP round trip');
})().catch(e=>{console.error(e);process.exitCode=1;});

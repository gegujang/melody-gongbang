'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto'),assert=require('node:assert/strict');
const root=__dirname,html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
const elements={},make=()=>({classList:{toggle(){}},style:{},files:[],children:[],hidden:true,value:'',add(){},replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},setAttribute(){},hasAttribute(){return false;},removeAttribute(){},pause(){},load(){},click(){this.onclick?.();},remove(){},scrollIntoView(){},getContext:()=>({fillRect(){},fillText(){},save(){},beginPath(){},rect(){},clip(){},restore(){}}),addEventListener(){},get valueAsNumber(){return Number(this.value);}});
const el=id=>{assert(ids.includes(id),'missing '+id);return elements[id]??=make();};
const document={documentElement:{dataset:{edition:'preview'}},getElementById:el,createElement:make,createElementNS:make,body:make(),addEventListener(){}};
const window={addEventListener(){}},memory={titles:new Map(),audio:new Map()};
const indexedDB={open(){
 const conn={close(){},transaction(){
 const tx={objectStore(k){const m=memory[k];return {getAll:()=>({result:[...m.values()]}),add:(v,id)=>m.set(id,v),put:(v,id)=>m.set(id,v),get:id=>{const r={result:m.get(id)};queueMicrotask(()=>r.onsuccess?.());return r;},delete:id=>m.delete(id)};}};
 queueMicrotask(()=>queueMicrotask(()=>tx.oncomplete()));return tx;}};
 const req={result:conn};queueMicrotask(()=>req.onsuccess());return req;
}};
class AudioBuffer{constructor(o){Object.assign(this,o);this.duration=this.length/44100;this.data=new Float32Array(this.length);}getChannelData(){return this.data;}copyToChannel(a){this.data.set(a);}}
const context=vm.createContext({window,document,location:{origin:'https://gegujang.github.io'},confirm:()=>true,
  indexedDB,crypto:crypto.webcrypto,TextEncoder,TextDecoder,URL,Blob,setTimeout,structuredClone,Option:class{},AudioBuffer,console});
for(const [,f] of html.matchAll(/<script src="([^"]+)"/g))vm.runInContext(fs.readFileSync(path.join(root,f.split('?')[0]),'utf8'),context);
const delay=()=>new Promise(r=>setTimeout(r,20));
(async()=>{
 assert(window.previewMixer);assert.equal(el('pro').hidden,false);assert(!window.reserveLocalMix);
 el('quick-midi').onclick();assert(el('pr-panel').open);
 assert.match(html,/id="tl-zoom"[^<]*.*value="4" selected/);el('tl-zoom').value='4';el('pro-target').value='-16';
 context.audio=new AudioBuffer({numberOfChannels:1,sampleRate:44100,length:4410});context.audio.data.fill(.1);
 vm.runInContext('DSP.decodeFile=async()=>audio;',context);
 el('pro-files').files=[{name:'Vocals',size:10}];await el('pro-files').onchange();
 const gains=[],param=()=>({value:0,setTargetAtTime(v){this.value=v;}});
 const node=extra=>({connect(){},disconnect(){},...extra});
 context.AudioContext=class{
   currentTime=0;sampleRate=44100;resume(){}
   createGain(){const g=node({gain:param()});gains.push(g);return g;}
   createAnalyser(){return node({getFloatTimeDomainData(){}});}
   createBuffer(){return audioStub;}
   createConvolver(){return node();}
   createBufferSource(){return node({start(){},stop(){}});}
   createBiquadFilter(){return node({frequency:param(),gain:param()});}
   createDynamicsCompressor(){return node({threshold:param(),ratio:param(),knee:param(),attack:param(),release:param()});}
   createStereoPanner(){return node({pan:param()});}
 };
 const audioStub={getChannelData:()=>new Float32Array(64000)};
 document.querySelectorAll=()=>[];context.requestAnimationFrame=()=>1;context.cancelAnimationFrame=()=>{};
 el('pro-monitor').value='75';await el('pro-play').onclick();
 assert.equal(gains[0].gain.value,.75);
 el('pro-monitor').value='0';el('pro-monitor').oninput();assert.equal(gains[0].gain.value,0);
 el('pro-monitor').value='53';el('pro-monitor').oninput();assert.equal(gains[0].gain.value,.53);
 el('tl-level').value='-12';el('tl-level').oninput();assert.equal(gains[2].gain.value,10**(-12/20));
 el('tl-track').onchange();assert.match(el('pro-play').textContent,/일시정지/);
 const fader=el('pro-strips').children[0].children[2].children[1];
 assert.equal(fader.value,-12);fader.value='-9';fader.oninput();assert.equal(el('tl-level').value,-9);
 el('pro-stop').onclick();el('tl-move').checked=true;el('tl-move').onchange();el('tl-later').onclick();
 assert.equal(el('tl-board').style.width,'400%');
 const view=el('tl-scroll');Object.assign(view,{clientWidth:200,scrollWidth:800,scrollLeft:0});
 const master=el('pro-preview');Object.assign(master,{src:'blob:test',currentTime:.1,paused:false});
 master.onplaying();assert.equal(view.scrollLeft,300);
 master.currentTime=.18;master.onseeked();assert.equal(view.scrollLeft,600);
 master.paused=true;master.onpause();el('pro-stop').onclick();assert.equal(view.scrollLeft,0);master.src='';
 el('project-name').value='곡 1';await el('keep').onclick();await delay();
 assert.equal(memory.audio.size,1);assert.equal(memory.titles.size,1);
 const data=await require('../ace-studio/pro.js').unpack.call(null,[...memory.audio.values()][0]);
 assert.equal(data.tracks[0].level,-9);assert.equal(data.tracks[0].lead,4410);assert.equal(data.tracks.length,1);assert.equal(data.tracks[0].name,'Vocals');
 const card=el('shelf').children.at(-1);
 await card.children[1].onclick();assert.match(el('pro-info').textContent,/보관한 믹스/);
 const shelf=el('shelf'),viewMix=el('mix-view'),query=el('mix-query');
 const press=text=>shelf.children[0].children.find(b=>b.textContent===text).onclick();
 const filter=value=>{viewMix.value=value;viewMix.onchange();};
 await press('☆ 즐겨찾기');filter('stars');assert.equal(shelf.children.length,1);
 context.prompt=()=>'우리가 부른 노래';await press('이름 변경');
 query.value='곡 1';query.oninput();assert.equal(shelf.children.length,0);
 query.value='노래';query.oninput();assert.equal(shelf.children.length,1);
 assert.equal(el('recent-name').textContent,'우리가 부른 노래');
 await press('휴지통으로');assert(el('recent-mix').hidden);assert.equal(shelf.children.length,0);assert.equal(memory.audio.size,1);
 filter('trash');await press('복원');assert(!el('recent-mix').hidden);await press('열기');
 el('pro-info').textContent='';await el('resume-mix').onclick();assert.match(el('pro-info').textContent,/보관한 믹스/);
 await press('휴지통으로');filter('trash');context.confirm=()=>false;await press('영구 삭제');assert.equal(memory.audio.size,1);
 context.confirm=()=>true;await press('영구 삭제');assert.equal(memory.audio.size,0);assert.equal(memory.titles.size,0);
 el('alias').value='아찌';
 for(const name of ['겨울','가을']){el('project-name').value=name;await el('keep').onclick();}
 el('mix-order').value='name';el('mix-order').onchange();assert.equal(shelf.children[0].children[0].textContent,'가을');
 await press('☆ 즐겨찾기');context.prompt=()=>'가을 발라드';await press('이름 변경');
 vm.runInContext(fs.readFileSync(path.join(root,'preview.js'),'utf8'),context);await delay();
 filter('stars');assert.equal(shelf.children.length,1);assert.equal(shelf.children[0].children[0].textContent,'가을 발라드');
 query.value='아찌';query.oninput();assert.equal(shelf.children.length,1);
 vm.runInContext('Production.download=(file,name)=>{window.saved={file,name}}',context);
 await press('파일 저장');assert.equal(window.saved.name,'가을 발라드.mgp');assert(window.saved.file.size>0);
 el('pro-session').hidden=true;
 await el('wave-demo').onclick();
 assert.equal(el('tl-zoom').value,'8',el('alert').textContent);
 assert.equal(el('tl-board').style.width,'800%');
 console.log('PASS web preview, local save, PC project decode, restore, deletion');
})().catch(e=>{console.error(e);process.exitCode=1;});
global.AudioBuffer=AudioBuffer;

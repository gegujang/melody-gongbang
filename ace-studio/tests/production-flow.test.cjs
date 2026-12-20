const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const elements={},make=()=>({classList:{toggle(){}},style:{},files:[],children:[],hidden:true,value:'',add(){},replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},setAttribute(){},hasAttribute(){return false;},removeAttribute(){},pause(){},load(){},click(){},remove(){},scrollIntoView(){},getContext:()=>({fillRect(){},fillText(){},save(){},beginPath(){},rect(){},clip(){},restore(){}}),addEventListener(){},get valueAsNumber(){return Number(this.value);}});
const el=id=>{assert(html.includes('id="'+id+'"'),'missing '+id);return elements[id]??=make();};
const document={getElementById:el,createElement:make,body:make(),addEventListener(){}};
let loaded;
const window={addEventListener(k,fn){if(k==='DOMContentLoaded')loaded=fn;}};
const context=vm.createContext({window,document,location:{origin:'http://127.0.0.1:8765'},confirm:()=>true,
  TextEncoder,TextDecoder,URL,Blob,setTimeout,structuredClone,Option:class{},AudioBuffer:class{},console});
for(const f of ['../dsp.js','../score.js','production.js','piano.js','timeline.js','pro.js','cubase.js']){
  vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context);
}
loaded();assert(el('pro').hidden);el('pc-full').onclick();assert(!el('pro').hidden);
el('tl-zoom').value='1';el('pr-grid').value='.25';el('pc-tempo').value=70;
el('pc-kind').value='melody';el('pc-source').value=0;el('pc-style').value='ballad';
const x=Float32Array.from({length:22050},(_,i)=>.2*Math.sin(2*Math.PI*(i<11025?440:220)*i/11025));
context.audio={duration:2,numberOfChannels:1,length:88200,sampleRate:44100,getChannelData:()=>new Float32Array(88200).fill(.1)};
context.x=x;vm.runInContext('DSP.decodeFile=async()=>audio;DSP.resampleMono=async()=>x;',context);
(async()=>{
  el('pro-files').files=[{name:'Vocals',size:10}];await el('pro-files').onchange();
  assert.match(el('pro-title').textContent,/1트랙/);
  await el('pc-read').onclick();
  assert.match(el('pc-status').textContent,/1파트/);
  assert.equal(el('pr-edit').hidden,false);
  await el('pc-balance').onclick();assert.match(el('pc-status').textContent,/맞췄/);
  await el('pc-back').onclick();assert.match(el('pc-status').textContent,/이전/);
  console.log('PASS: local mode, audio to notes, piano roll and reversible mix');
})().catch(e=>{console.error(e);process.exitCode=1;});

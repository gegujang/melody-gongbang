'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
global.crypto??=webcrypto;
const P=require('../pro.js');
class BufferMock{
  constructor(opts){Object.assign(this,opts);this.data=Array.from({length:this.numberOfChannels},()=>new Float32Array(this.length));}
  getChannelData(c){return this.data[c];}
  copyToChannel(a,c){this.data[c].set(a);}
}
global.AudioBuffer=BufferMock;
function track(i){
  const audio=new BufferMock({sampleRate:44100,numberOfChannels:1+i%2,length:44100+i});
  audio.data.forEach((a,c)=>{for(let j=0;j<a.length;j++)a[j]=Math.sin((i+c+1)*j/40);});
  return {...P.defaults(),audio,name:'보컬 '+i,level:i-6,pan:30,low:-4,high:2,mid:3,compress:40,send:20,mute:i===0,solo:i===1};
}
(async()=>{
  const rows=Array.from({length:8},(_,i)=>track(i));
  const file=await P.pack('한국어 테스트',rows,-14);
  assert.deepEqual(await P.unpack(file),{title:'한국어 테스트',target:-14,tracks:rows});
  const bytes=new Uint8Array(await file.arrayBuffer());
  for(const i of [0,7,74,bytes.length-1]){
    bytes[i]^=1;await assert.rejects(P.unpack(new Blob([bytes])));bytes[i]^=1;
  }
  await assert.rejects(P.unpack(file.slice(0,-1)));
  await assert.rejects(P.pack('test',[], -16));
  await assert.rejects(P.pack('test',[{...rows[0],level:9}],-16));
  await assert.rejects(P.pack('test',rows,-3));
  const elements={},make=()=>({hidden:true,files:[],children:[],append(...x){this.children.push(...x);},replaceChildren(){this.children=[];},setAttribute(){},hasAttribute(){return false;},removeAttribute(){},pause(){},load(){},click(){},remove(){}});
  const el=id=>elements[id]??=make();
  const document={getElementById:el,createElement:make,body:make(),addEventListener(){}};
  const window={addEventListener(){}};
  const context={window,document,location:{origin:'http://127.0.0.1:8765'},confirm:()=>true,AudioBuffer:BufferMock,crypto:global.crypto,TextDecoder,TextEncoder,Blob,URL,setTimeout(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../pro.js'),'utf8'),context);
  async function open(input){
    const field=el('pro-project-file');field.files=[input];field.onchange();
    for(let i=0;i<200&&el('pro-controls').disabled;i++)await new Promise(r=>setTimeout(r,5));
    assert.equal(el('pro-controls').disabled,false);
  }
  await open(file);
  assert.equal(el('pro-target').value,'-14');
  assert.equal(el('pro-strips').children.length,8);
  assert.match(el('pro-info').textContent,/복원/);
  const strip=el('pro-strips').children[0];
  await open(file.slice(0,-1));
  assert.match(el('pro-info').textContent,/손상/);
  assert.equal(el('pro-strips').children[0],strip);
  await el('pro-project-save').onclick();
  const link=document.body.children.at(-1);
  assert.equal(link.download,'한국어_테스트.mgp');
  assert.deepEqual((await P.unpack(await (await fetch(link.href)).blob())).tracks,rows);
  URL.revokeObjectURL(link.href);
  console.log('PASS: 8-track project, exact PCM, settings, damaged input, UI reopen and save');
})().catch(e=>{console.error(e);process.exitCode=1;});

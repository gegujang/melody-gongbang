const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const run=(path,ctx)=>vm.runInNewContext(fs.readFileSync(__dirname+'/../../'+path,'utf8'),ctx);
class Transfer{
  files=[];
  items={add:f=>this.files.push(f)};
}
const fields={};
const get=id=>fields[id]??={value:'',files:[],style:{},addEventListener(k,f){this[k]=f},dispatchEvent(e){this[e.type]?.({target:this})},add(){},replaceChildren(){}};
const rows=new Map();
const indexedDB={open(){
  const op={result:{close(){},transaction(){
    const tx={objectStore:()=>({
      getAll:()=>({result:[...rows.values()]}),add:s=>rows.set(s.id,s),get:id=>({result:rows.get(id)})
    })};queueMicrotask(()=>tx.oncomplete());return tx;
  }}};
  queueMicrotask(()=>op.onsuccess());return op;
}};
let screen,main,port;
const win={__cham:{ready:true},indexedDB,addEventListener:(k,fn)=>{if(k==='DOMContentLoaded')main=fn;}};
win.parent=win;
const ctx={window:win,indexedDB,document:{getElementById:get,createElement:()=>({}),querySelector:()=>({prepend(){}})},
  localStorage:{setItem(){},getItem(){}},App:{showTab:s=>screen=s},crypto,Option:class{},File,Blob,Event,DataTransfer:Transfer,confirm:()=>true};
(async()=>{
  run('library-link.js',ctx);main();await new Promise(resolve=>setImmediate(resolve));
  get('f1').files=[new File(['local music'],'테스트.wav',{type:'audio/wav'})];get('f1').dispatchEvent(new Event('change'));
  get('o1lyrtext').value='나의 가사';
  await get('shared-save').onclick();assert.equal(rows.size,1);
  const search=get('shared-search');
  search.value='없는 제목';search.oninput();assert.equal(get('shared-songs').value,'');
  for(const q of ['테스트','나의 가사']){search.value=q;search.oninput();assert.equal(get('shared-songs').value,[...rows.keys()][0]);}
  get('o1lyrtext').value='';
  await get('shared-use').onclick();
  assert.equal(screen,'t1');assert.equal(get('o1lyrtext').value,'나의 가사');
  assert.equal(await get('f3').files[0].text(),'local music');
  ctx.parent={postMessage:(msg,target)=>{assert.equal(target,'http://127.0.0.1:8765');assert.equal(msg,'mg-classic-ready')}};
  ctx.MessageChannel=class{constructor(){this.port1=port={postMessage:s=>assert.equal(s,'loaded')}}};
  run('packaging/classic-link.js',ctx);main();
  port.onmessage({data:{title:'다른 곡',filename:'다른 곡.wav',file:new Blob(['other']),lyrics:'후렴',tab:'t3'}});
  assert.equal(screen,'t3');assert.equal(get('o1title').value,'다른 곡');
  assert.equal(get('o3lyrtext').value,'후렴');
  for(const id of ['f1','f3'])assert.equal(await get(id).files[0].text(),'other');
  console.log('PASS: browser shelf round trip and isolated PC score/backing handoff');
})().catch(e=>{console.error(e);process.exitCode=1});

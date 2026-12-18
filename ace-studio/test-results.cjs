const assert=require('node:assert/strict');
const fs=require('fs'),vm=require('vm');
const js=fs.readFileSync(__dirname+'/studio.js','utf8');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const elements={}, blobs=new Map();
let blobSeq=0,job=0,lastDownload,clipboard;
class El{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.events={};this.dataset={};this.attrs={};this.value='';this.hidden=false;this.paused=true;this.className='';this.textContent='';this.classList={toggle:(k,b)=>{this[k]=b}};}
 addEventListener(k,fn){(this.events[k]??=[]).push(fn);}
 dispatch(k,e={}){for(const f of this.events[k]||[])f(e);}
 add(x){this.append(x)}
 append(...xs){for(const x of xs){this.children.push(x);x.parent=this;}}
 prepend(x){this.children.unshift(x);x.parent=this;}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];delete this[k];}
 pause(){this.paused=true;}
 load(){}
 click(){if(this.tagName==='a')lastDownload=blobs.get(this.href);this.dispatch('click',{target:this});}
}
for(const m of html.matchAll(/id="([^"]+)"/g))elements[m[1]]=new El();
const vals={model:'acestep-v15-turbo',bpm:'70',duration:'220',prompt:'first prompt',lyrics:'첫 가사 <b>그대로</b>',voice:'male',key:'G Major',format:'wav',language:'ko',title:'첫 곡',endpoint:'http://127.0.0.1:8765/api',token:''};
Object.entries(vals).forEach(([k,v])=>elements[k].value=v);elements.thinking.checked=false;
const body=new El('body');
const response=(obj)=>({ok:true,json:async()=>obj});
class FakeURL extends URL{static createObjectURL(b){const u='blob:fake/'+(++blobSeq);blobs.set(u,b);return u;}static revokeObjectURL(u){blobs.delete(u)}}
const context={document:{getElementById:k=>elements[k],querySelector:()=>new El('a'),createElement:t=>new El(t),body},window:{addEventListener(){}},location:{hostname:'127.0.0.1',port:'8765',origin:'http://127.0.0.1:8765'},Option:class{},URL:FakeURL,AbortController,Blob,navigator:{clipboard:{writeText:async t=>{clipboard=t}}},setTimeout:(fn,ms)=>{if(ms===2500)queueMicrotask(fn);return 1;},clearTimeout(){},fetch:async (url,opts)=>{
 const p=new URL(url).pathname;
 if(p.endsWith('/health'))return response({code:200,data:{models_initialized:true,loaded_model:'acestep-v15-turbo'}});
 if(p.endsWith('/v1/models'))return response({object:'list',data:[]});
 if(p.endsWith('/release_task'))return response({code:200,data:{task_id:'job'+(++job)}});
 if(p.endsWith('/query_result'))return response({code:200,data:[{task_id:JSON.parse(opts.body).task_id_list[0],status:1,result:[{file:'/v1/audio?path=abc',dit_model:'acestep-v15-turbo',metas:{bpm:70,keyscale:'G Major'}}]}]});
 if(p.endsWith('/v1/audio'))return {ok:true,blob:async()=>new Blob(['test'])};
 throw Error('unexpected request '+url);
}};
vm.runInNewContext(js,context);
(async()=>{
 await elements.connect.onclick();
 assert.equal(elements.generate.disabled,false);
 await elements.song.onsubmit({preventDefault(){}});
 assert.equal(elements.resultCount.textContent,'1곡');assert.equal(elements.detailLyrics.textContent,vals.lyrics);
 const old=elements.results.children[0];assert.equal(old.children[0].attrs['aria-pressed'],'true');
 elements.title.value='두번째 곡';elements.prompt.value='second prompt';elements.lyrics.value='두번째 가사';
 await elements.song.onsubmit({preventDefault(){}});
 assert.equal(elements.results.children.length,2);assert.equal(elements.detailLyrics.textContent,'두번째 가사');
 old.children[0].click();assert.equal(elements.detailLyrics.textContent,vals.lyrics);
 assert.match(elements.detailPrompt.textContent,/first prompt/);
 const current=elements.results.children[0];current.children[2].dispatch('play');
 assert.equal(elements.detailLyrics.textContent,'두번째 가사');
 elements.copyLyrics.click();await Promise.resolve();assert.equal(clipboard,'두번째 가사');
 elements.saveDetail.click();const meta=JSON.parse(await lastDownload.text());assert.equal(meta.request.lyrics,'두번째 가사');
 current.children[3].children[1].click();
 assert.equal(elements.resultCount.textContent,'1곡');assert.equal(elements.detailLyrics.textContent,vals.lyrics);
 assert.equal(elements.songDetail.hidden,false);old.children[3].children[1].click();assert.equal(elements.songDetail.hidden,true);assert.equal(elements.emptyResults.hidden,false);
 console.log('PASS: mock API/DOM two tracks, selection, playback event, snapshot, clipboard, JSON save and removal');
})().catch(e=>{console.error(e);process.exitCode=1});

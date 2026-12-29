const assert=require('node:assert/strict');
const fs=require('fs'),vm=require('vm');
const js=fs.readFileSync(__dirname+'/../studio.js','utf8');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const elements={}, blobs=new Map();
let interrupted=false;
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
const context={document:{getElementById:k=>elements[k],querySelector:()=>new El('a'),createElement:t=>new El(t),body},window:{addEventListener(){},confirm:()=>true},location:{hostname:'127.0.0.1',port:'8765',origin:'http://127.0.0.1:8765'},Option:class{},URL:FakeURL,AbortController,AbortSignal,Blob,File:require('node:buffer').File,navigator:{clipboard:{writeText:async t=>{clipboard=t}}},setTimeout:(fn,ms)=>{if(ms===2500)queueMicrotask(fn);return 1;},clearTimeout(){},fetch:async (url,opts)=>{
 if(url==='/lyrics'){
   const spec=JSON.parse(opts.body);assert.equal(spec.theme,'겨울 기차');assert(!('token' in spec));
   return response({lyrics:'[Chorus]\n그날의 겨울'});
 }
 const p=new URL(url).pathname;
 if(p.endsWith('/health'))return response({code:200,data:{models_initialized:true,loaded_model:'acestep-v15-turbo'}});
 if(p.endsWith('/v1/models'))return response({object:'list',data:[]});
 if(p.endsWith('/release_task'))return response({code:200,data:{task_id:'job'+(++job)}});
 if(p.endsWith('/query_result')&&!interrupted){interrupted=true;throw new TypeError('network');}
 if(p.endsWith('/query_result'))return response({code:200,data:[{task_id:JSON.parse(opts.body).task_id_list[0],status:1,result:[{file:'/v1/audio?path=abc',dit_model:'acestep-v15-turbo',metas:{bpm:70,keyscale:'G Major'}}]}]});
 if(p.endsWith('/v1/audio'))return {ok:true,blob:async()=>new Blob(['test'])};
 throw Error('unexpected request '+url);
}};
context.OfflineAudioContext=class{async decodeAudioData(){return {duration:1,numberOfChannels:1,getChannelData:()=>new Float32Array(48000)};}};
context.Worker=class{terminate(){}postMessage({steps}){assert.equal(steps,-3);this.onmessage({data:{wav:'lower',engine:'mock'}});}};
// Minimal asynchronous IndexedDB test double: transaction completes after request.
const database=new Map();
let failWrites=false;
const indexedDB={open(){
 const req={};
 queueMicrotask(()=>{req.result={
  objectStoreNames:{contains:()=>true},close(){},
  transaction(){
   const tx={};
   tx.objectStore=()=>({
    getAll(){return op(()=>Array.from(database.values()));},
    put(value){return op(()=>{if(failWrites)throw Error('quota');database.set(value.id,value);return value.id;});},
    delete(id){return op(()=>database.delete(id));}
   });
   function op(fn){const request={};queueMicrotask(()=>{try{request.result=fn();tx.oncomplete?.();}catch(e){tx.error=e;request.error=e;tx.onabort?.();}});return request;}
   return tx;
  }
 };req.onsuccess?.();});
 return req;
}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function resetElements(){
 for(const m of html.matchAll(/id="([^"]+)"/g))elements[m[1]]=new El();
 Object.entries(vals).forEach(([k,v])=>elements[k].value=v);elements.thinking.checked=false;
}
function boot(){resetElements();vm.runInNewContext(js,{...context,indexedDB});}
(async()=>{
 resetElements();vm.runInNewContext(js,{...context,indexedDB,fetch:async(url,opt)=>url==='/studio-state'?{ok:true,json:async()=>({mode:'starting',port:53123})}:context.fetch(url,opt)});await tick();assert.match(elements['pc-state'].textContent,/53123/);
 resetElements();vm.runInNewContext(js,{...context,indexedDB,location:{...context.location,search:'?engine=starting'}});
 await tick();assert.match(elements['engine-startup'].textContent,/준비 완료/);
 assert(elements.prepare.hidden);assert.equal(job,0);
 for(const mode of ['editor','conflict','failed']){
   resetElements();vm.runInNewContext(js,{...context,indexedDB,location:{...context.location,search:'?engine='+mode}});
   await tick();assert(elements['engine-startup'].textContent);assert(!elements.prepare.hidden);
 }
 boot();await tick();
 assert.equal(elements['engine-options'].open,false);
 assert.equal(elements.prepare.hidden,false);
 elements.genre.value='folk';elements.mood.value='warm';elements.genre.dispatch('change');
 assert.equal(elements.prompt.value,vals.prompt);
 assert.equal(elements['style-review'].hidden,false);
 elements['style-apply'].onclick();assert.match(elements.prompt.value,/fingerpicked.*comforting/);
 elements.voice.value='husky';elements.mood.value='autumn';elements.mood.dispatch('change');
 assert.match(elements.prompt.value,/autumn/);assert.equal(elements.voice.value,'husky');
 assert.equal(elements.bpm.value,'70');assert.equal(elements.lyrics.value,vals.lyrics);
 elements['style-undo'].onclick();assert.equal(elements.prompt.value,vals.prompt);
 elements.voice.value=vals.voice;
 console.log('PASS: genre, mood, custom draft restore and voice preservation');
 elements.theme.value='겨울 기차';elements.draft.onclick();
 assert.match(elements['draft-text'].value,/Verse 2/);assert.equal(elements.lyrics.value,vals.lyrics);
 await elements['ai-write'].onclick();assert.equal(elements.lyrics.value,vals.lyrics);
 elements['use-draft'].onclick();assert.match(elements.lyrics.value,/그날의 겨울/);
 elements['restore-lyrics'].onclick();assert.equal(elements.lyrics.value,vals.lyrics);
 console.log('PASS: offline and AI draft review, apply, undo');
 elements.example.onclick();assert.equal(elements.lyrics.value,vals.lyrics);
 elements.lyrics.value='';elements.song.dispatch('input');assert(elements.lyrics.required);
 elements.example.onclick();assert.match(elements.lyrics.value,/Verse/);
 elements.lyrics.value=vals.lyrics;
 elements.short.onclick();assert.equal(elements.duration.value,'30');
 elements.full.onclick();assert.equal(elements.duration.value,'220');
 await elements.prepare.onclick();assert.equal(elements.prepare.hidden,true);
 console.log('PASS: PC quick prepare, sample lyrics guard and duration shortcuts');
 assert.equal(elements.generate.disabled,false);
 await elements.song.onsubmit({preventDefault(){}});
 assert.equal(elements.resultCount.textContent,'1곡');assert.equal(database.size,1);
 const first=[...database.values()][0];assert.equal(first.request.lyrics,vals.lyrics);assert.equal(await first.blob.text(),'test');
 elements.title.value='두번째 곡';elements.prompt.value='second prompt';elements.lyrics.value='두번째 가사';
 await elements.song.onsubmit({preventDefault(){}});
 assert.equal(database.size,2);assert.equal(elements.resultCount.textContent,'2곡');
 boot();await tick(); // fresh JS context, same mock backing store, no API connection
 assert.equal(elements.resultCount.textContent,'2곡');assert.match(elements.libraryStatus.textContent,/2곡 저장됨/);
 const old=elements.results.children.find(a=>a.children[0].textContent.startsWith('첫 곡'));
 old.children[0].click();assert.equal(elements.detailLyrics.textContent,vals.lyrics);
 const newer=elements.results.children.find(a=>a.children[0].textContent.startsWith('두번째 곡'));
 newer.children[2].dispatch('play');assert.equal(elements.detailLyrics.textContent,'두번째 가사');
 elements['album-name'].value='겨울 앨범';await elements['save-album'].onclick();
 await newer.children[3].children[2].onclick();
 elements['stars-only'].checked=true;elements['stars-only'].dispatch('change');
 assert(old.hidden&&!newer.hidden);
 elements['search-song'].value='없는 가사';elements['search-song'].dispatch('input');assert(newer.hidden);
 elements['clear-search'].onclick();assert(!newer.hidden&&!old.hidden);
 elements['filter-album'].value='겨울 앨범';elements['filter-album'].dispatch('change');assert(old.hidden&&!newer.hidden);
 assert([...database.values()].some(t=>t.album==='겨울 앨범'&&t.favorite));
 elements['clear-search'].onclick();newer.children[0].click();
 failWrites=true;elements['album-name'].value='저장 실패';await elements['save-album'].onclick();failWrites=false;
 assert.equal(newer.children[5].textContent,'앨범 · 겨울 앨범');
 console.log('PASS: favorites, album, search, rollback on quota error');
 elements.saveDetail.click();const detail=JSON.parse(await lastDownload.text());assert.equal(detail.request.lyrics,'두번째 가사');
 newer.children[3].children[1].click();await tick();assert.equal(database.size,1);assert.equal(elements.resultCount.textContent,'1곡');
 boot();await tick();assert.equal(elements.resultCount.textContent,'1곡');assert.equal(elements.detailLyrics.textContent,vals.lyrics);
 await elements.connect.onclick();failWrites=true;
 await elements.song.onsubmit({preventDefault(){}});
 assert.equal(database.size,1);assert.equal(elements.resultCount.textContent,'2곡');assert.match(elements.libraryStatus.textContent,/1곡 미저장/);
 assert(interrupted);const before=job;elements['flow-enabled'].checked=true;
 elements['flow-frame'].contentWindow={reserveLocalMix(){throw Error('missing models');}};
 await elements.song.onsubmit({preventDefault(){}});assert.equal(job,before);
 let handed=false,released=false;
 elements['flow-frame'].contentWindow={reserveLocalMix(signal,progress){return {async process(file){assert.equal(file.type,'audio/wav');assert.equal(await file.text(),'test');handed=true;progress('완료');},release(){released=true;}};}};
 await elements.song.onsubmit({preventDefault(){}});assert(handed&&released,elements.progress.textContent);assert.equal(job,before+1);
 failWrites=false;const count=job;
 elements['existing-pitch'].value='-3';
 await elements.rekey.onclick();
 assert.equal(job,count);assert.match(elements.detailMeta.textContent,/E Major/);
 assert.equal(await [...database.values()].at(-1).blob.text(),'lower');
 elements['new-pitch'].value='-3';let heard;
 elements['flow-frame'].contentWindow={reserveLocalMix(){return {async process(file){heard=await file.text();},release(){}};}};
 await elements.song.onsubmit({preventDefault(){}});
 assert.equal(heard,'lower');assert.equal(job,count+1);
 assert.equal(await [...database.values()].at(-2).blob.text(),'test');
 console.log('PASS: rekey saved song without generation, save original and send lowered audio to separation');
 const dsp=vm.runInNewContext(fs.readFileSync(__dirname+'/../../dsp.js','utf8')+';DSP',{setTimeout});
 const pulse=Float32Array.from({length:22050*15},(_,i)=>i%11025<1000?Math.sin(i*.1):0);
 context.DSP={...dsp,decodeFile:async file=>({duration:file.name==='short.wav'?2:15,numberOfChannels:1}),resampleMono:async()=>pulse};
 boot();await tick();
 const importOne=async name=>{
   elements['import-file'].files=[new context.File(['synthetic'],name)];
   await elements['import-file'].onchange();
 };
 const jobs=job,initial=database.size;
 for(const name of ['short.wav','bad.txt']){await importOne(name);assert.equal(database.size,initial);}
 for(const format of ['MP3','wav','flac']){
   await importOne('그리움.'+format);
   const t=context.window.getDawSong();
   assert.equal(t.name,'그리움',elements['import-info'].textContent);
   assert.equal(t.request.audio_format,format.toLowerCase());
   assert(Math.abs(t.bpm-120)<4,t.bpm);
 }
 elements['song-bpm'].value='110';await elements['apply-tempo'].onclick();
 assert.equal(context.window.getDawSong().bpm,110);
 elements['search-song'].value='그리움';elements['search-song'].dispatch('input');
 assert.match(elements.resultCount.textContent,/^3 /);
 elements['show-saved'].onclick();assert.equal(elements['search-song'].value,'');
 const savedId=context.window.getDawSong().id;
 boot();await tick();assert.equal(database.get(savedId).bpm,110);
 assert.equal(job,jobs);assert.equal(database.size,initial+3);
 console.log('PASS: imported audio records, 120 BPM click track, search, tempo correction, reload and invalid inputs');
 console.log('PASS: studio preflight before submit and WAV handoff after original storage');
 console.log('PASS: saved audio/metadata, reload without engine, track selection, JSON, persistent delete, quota failure session fallback.');
 const events={},stored=new Map();
 context.window.addEventListener=(key,fn)=>{events[key]=fn;};
 context.window.scrollTo=()=>{};
 context.localStorage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};
 const fetch=context.fetch;
 context.fetch=(url,o)=>url==='/classic'?{ok:true,text:async()=>'<p>test</p>'}:fetch(url,o);
 El.prototype.toggleAttribute=function(k,v){if(v)this.attrs[k]='';else delete this.attrs[k];};
 El.prototype.scrollIntoView=()=>{};
 El.prototype.getAttribute=function(k){return this.attrs[k]};
 El.prototype.contains=()=>false;
 const hub=async()=>{
   boot();elements['song-library'].parentElement=new El();
   elements['classic-frame'].contentWindow={};
   events.DOMContentLoaded();await tick();
 };
 await hub();
 await elements["check-release"].onclick();assert.match(elements["release-note"].textContent,/확인하지 못했습니다/);assert(!elements["check-release"].disabled);
 assert.equal(elements.workspace.dataset.room,'home');
 assert(elements.workspace.hidden&&!elements['mg-home'].hidden);
 const clickEvent={preventDefault(){}};
 elements['tile-compose'].onclick(clickEvent);
 assert.equal(elements.workspace.dataset.room,'compose');assert(!elements.workspace.hidden);
 assert.equal(elements['studio-home'].href,'https://melodygongbang.com/');assert.equal(elements['studio-home'].target,'_blank');assert.equal(elements['studio-home'].rel,'noopener noreferrer');assert(elements['mg-home'].hidden);
 elements['tile-songs'].onclick(clickEvent);assert(!elements.workspace.hidden);
 assert.equal(elements.workspace.dataset.room,'home');
 const chosen=elements.results.children.find(x=>x.children[0].textContent.includes('첫 곡'));
 chosen.children[0].click();
 const t=context.window.getDawSong();
 assert.equal(t.request.lyrics,vals.lyrics);
 await hub();assert.equal(context.window.getDawSong().id,t.id);
 context.location.hash='#voice';await hub();assert.equal(elements.workspace.dataset.room,'voice');
 context.location.hash='#compose';await hub();assert.equal(elements.workspace.dataset.room,'compose');
 context.location.hash='';
 elements['open-band'].onclick();assert.equal(elements.workspace.dataset.room,'export');
 elements['pc-finish'].onclick();assert.equal(elements['daw-song'].textContent,t.name);
 await elements['open-score'].onclick();
 const sent=[],port={postMessage:m=>sent.push(m),close(){}};
 events.message({source:{},origin:'null',data:'mg-classic-ready',ports:[port]});
 assert.equal(sent.length,0);
 events.message({source:elements['classic-frame'].contentWindow,origin:'null',data:'mg-classic-ready',ports:[port]});
 assert.equal(sent[0].file,t.blob);assert.equal(sent[0].lyrics,t.request.lyrics);
 assert.deepEqual(Object.keys(sent[0]).sort(),['file','filename','lyrics','tab','title']);
 port.onmessage({data:'loaded'});
 await elements['classic-play'].onclick();assert.equal(sent.at(-1).tab,'t3');
 context.window.proMixer={pause(){},hasTracks:()=>false,master:()=>({title:t.name,source:t,blob:new Blob(['master'])})};
 let opened=false;
 elements['pro-song'].click=()=>{opened=true;};
 elements['pc-full'].onclick();assert(opened);
 const n=database.size;
 await elements['master-shelf'].onclick();assert.equal(database.size,n+1);
 assert.equal(await context.window.getDawSong().blob.text(),'master');

 let notifyStage,finishProcess;
 elements['voice-work'].contentWindow={reserveLocalMix(signal,notify){notifyStage=notify;return {process:async f=>{assert.equal(await f.text(),'master');return new Promise(resolve=>{finishProcess=resolve;});},release(){}}}};
 elements['open-voice'].onclick();
 assert(elements['voice-progress-panel'].hidden);
 const running=elements['voice-start'].onclick();
 assert(!elements['voice-progress-panel'].hidden);assert.equal(elements['voice-progress-bar'].value,0);
 await tick();
 notifyStage('2/5 · 보컬·반주 분리');assert.equal(elements['voice-progress-bar'].value,1);
 notifyStage('3/5 · 목소리 대체');assert.equal(elements['voice-progress-bar'].value,2);
 notifyStage('4/5 · 보컬 믹싱');assert.equal(elements['voice-progress-bar'].value,3);
 notifyStage('5/5 · 마스터링');assert.equal(elements['voice-progress-bar'].value,4);
 notifyStage('제작 완료');assert.equal(elements['voice-progress-bar'].value,4);
 finishProcess(new Blob(['vocals']));await running;
 assert.equal(elements['voice-progress-panel'].dataset.state,'done');
 assert.equal(elements['voice-progress-bar'].value,5);
 assert.equal(database.size,n+2);
 assert.equal(await context.window.getDawSong().blob.text(),'vocals');
 assert.equal(elements.workspace.dataset.room,'home');
 assert.equal(database.get(t.id).blob,t.blob);
 elements['open-voice'].onclick();
 elements['voice-work'].contentWindow={reserveLocalMix(signal,notify){return {process:async()=>{notify('2/5 · 보컬·반주 분리');return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled'))));},release(){}}}};
 const cancelling=elements['voice-start'].onclick();await tick();elements['voice-cancel'].onclick();await cancelling;
 assert.equal(elements['voice-progress-panel'].dataset.state,'cancelled');assert.equal(elements['voice-progress-bar'].value,1);
 assert.equal(database.size,n+2);
 elements['voice-work'].contentWindow={reserveLocalMix(){throw Error('missing model')}};
 await elements['voice-start'].onclick();assert.equal(elements['voice-progress-panel'].dataset.state,'error');assert.equal(elements['voice-progress-bar'].value,0);
 console.log('PASS: shared selection, workspace routes, score isolation, backing, master and vocal copies; stage progress, cancel and error');
})().catch(e=>{console.error(e);process.exitCode=1});

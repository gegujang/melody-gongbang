'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {route}=require('./home.js');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size);
const tiles=html.split('class="mg-grid">')[1].split('</div>')[0];
assert.deepEqual([...tiles.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['#compose','#score','#arrange','#voice','./preview/?v=2026122201','#player','#songs','./preview/?v=2026122201#install']);
assert(!route('#constructor').info&&!route('#__proto__').page);
class El{
 constructor(){this.events={};this.classes=new Set();this.textContent='';this.value='';this.style={};this.classList={toggle:(k,b)=>b?this.classes.add(k):this.classes.delete(k),add:k=>this.classes.add(k),remove:k=>this.classes.delete(k)}}
 addEventListener(k,fn){(this.events[k]??=[]).push(fn)}
 emit(k){for(const fn of this.events[k]||[])fn({target:this})}
 click(){this.clicked=true;this.emit('click')}
 setAttribute(){}append(){}before(){}after(){}querySelector(){return new El()}closest(){return this}focus(){this.focused=true}
 showModal(){this.open=true}close(){this.open=false;this.emit('close')}
}
const window=new El(),els=Object.fromEntries(ids.map(k=>[k,new El()]));
const get=k=>els[k],location={hash:''},body=new El();
const document={getElementById:get,body,head:new El(),addEventListener(){},createElement:()=>new El(),querySelector:()=>null,querySelectorAll:()=>[]};
els['shared-songs']=new El();let tab;
window.scrollTo=()=>{};
vm.runInNewContext(fs.readFileSync(__dirname+'/home.js','utf8'),{document,window,location,history:{replaceState:(a,b,x)=>location.hash=x},App:{showTab:id=>tab=id}});
const go=id=>{location.hash='#'+id;window.emit('hashchange')};
window.emit('DOMContentLoaded');
assert(body.classes.has('mg-front'));get('mg-open').onclick();assert(els.f1.clicked);
els.f1.files=[{name:'노래.wav'}];els.f1.emit('change');assert.equal(location.hash,'score');
for(const [name,id] of Object.entries({score:'t1',mix:'t2',player:'t3',arrange:'t4',library:'t1',workshop:'t1'})){
 go(name);assert.equal(tab,id);assert(get('mg-home').hidden);assert(body.classes.has('mg-work'));
}
assert(get('shared-songs').focused);
go('home');assert.equal(els.f1.files[0].name,'노래.wav');
const entries=['compose','voice','songs'];
for(const name of entries){
 go('help');assert(get('mg-guide').open);
 go(name);assert(!get('mg-guide').open);assert.equal(location.hash,'#'+name);
 assert(get('mg-welcome').hidden&&!get('mg-entry').hidden&&get('mg-entry-title').focused);
 for(const other of entries)assert.equal(get('mg-'+other).hidden,name!==other);
 assert.equal(get('mg-launch').hidden,name==='songs');assert(!get('mg-setup').open);
 assert.equal(get('mg-engine').hidden,name!=='compose');assert.equal(get('mg-training').hidden,name!=='voice');
 get('mg-setup').open=true;
}
go('home');assert(!get('mg-welcome').hidden&&get('mg-entry').hidden);
const entryHtml=html.split('id="mg-entry"')[1].split('</section>')[0];
assert(!entryHtml.includes('target="_blank"'));assert(!entryHtml.includes('127.0.0.1'));assert(entryHtml.includes('자동으로 열립니다'));
assert(entryHtml.includes('href="#library"')&&entryHtml.includes('#locker'));
go('help');assert(get('mg-guide').open);assert(!get('mg-start').hidden);
get('mg-guide').close();assert.equal(location.hash,'#home');
const intro=html.split('id="mg-start"')[1].split('</section>')[0];
assert.equal((intro.match(/<summary>/g)||[]).length,8);
assert.equal((intro.match(/<li>/g)||[]).length,24);
assert(intro.includes('#wave-demo'));
const targets=section=>[...section.matchAll(/href="([^"]+)"/g)].map(m=>m[1]).sort();
assert.deepEqual(targets(intro).filter(x=>!x.endsWith('#wave-demo')),targets(tiles));
go('compose');assert.equal(get('mg-entry-title').textContent,'AI 작곡');
go('help');go('score');assert(!get('mg-guide').open);assert.equal(tab,'t1');
assert.equal(els.f1.files[0].name,'노래.wav');
go('songs');go('library');assert.equal(tab,'t1');assert(!get('mg-guide').open);
console.log('PASS: eight tasks, local file picker, tab switching, guide close and saved state');
(async()=>{
 const links=['compose','voice','songs'].map(name=>Object.assign(new El(),{getAttribute:()=>'#'+name}));
 const w=new El(),loc={hash:'',assign(url){this.opened=url;}};
 let marker='MelodyGongbang/1',checks=0;
 vm.runInNewContext(fs.readFileSync(__dirname+'/home.js','utf8'),{document:{...document,querySelectorAll:q=>q.includes('mg-local-songs')?links:[]},window:w,location:loc,AbortController,setTimeout,clearTimeout,fetch:async(url,o)=>{
   checks++;assert.equal(o.credentials,'omit');assert.equal(url,'http://127.0.0.1:8765/studio-ready');
   if(!marker)throw Error('offline');return {ok:true,text:async()=>marker};
 }});
 assert.equal(checks,0);
 for(const link of links){
   link.events.click[0]({preventDefault(){}});await new Promise(r=>setImmediate(r));
   assert.equal(loc.opened,'http://127.0.0.1:8765/?engine=starting'+link.getAttribute());
 }
 for(marker of ['wrong service','']){
   loc.opened=null;links[0].events.click[0]({preventDefault(){}});await new Promise(r=>setImmediate(r));
   assert.equal(loc.opened,null);assert.match(get('mg-check').textContent,/연결되지/);
 }
 marker="MelodyGongbang/1";await get("mg-retry").onclick();assert.equal(loc.opened,"http://127.0.0.1:8765/?engine=starting#compose");
 console.log('PASS: explicit PC routing, offline fallback, unknown service');
})().catch(e=>{console.error(e);process.exitCode=1;});

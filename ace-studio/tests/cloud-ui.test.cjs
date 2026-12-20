const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../cloud.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../cloud.html'),'utf8');
async function test(local){
 const els={},calls=[];
 for(const [,id] of html.matchAll(/id="cloud-([^"]+)"/g))els[id]={value:'',checked:false,addEventListener(k,fn){this[k]=fn;}};
 const mock=async(path,options)=>{calls.push({path,options});return {ok:true,json:async()=>({id:'a1',status:options.method==='POST'?'starting':'succeeded'}),blob:async()=>new Blob(['ID3mock'],{type:'audio/mpeg'})}};
 let allowed=false;
 vm.runInNewContext(source,{location:{origin:local?'http://127.0.0.1:8765':'https://gegujang.github.io'},document:{getElementById:id=>els[id.slice(6)]},AbortSignal,URL,fetch:mock,confirm:()=>allowed,setTimeout:f=>f()});
 const submit=()=>els.form.submit({preventDefault(){}});
 assert(els.run.disabled);assert.equal(els.key.disabled,!local);
 els.key.value='mock-token';els.key.input();await submit();assert.equal(calls.length,0);
 els.consent.checked=true;els.consent.change();els.scale.value='G major';await submit();assert.equal(calls.length,0);
 allowed=true;await submit();
 if(!local){assert.equal(calls.length,0);return;}
 assert.equal(calls.length,3);assert.equal(calls.filter(x=>x.options.method==='POST').length,1);assert(els.run.disabled);assert(!els.consent.checked);assert(els.download.href.startsWith('blob:'));assert(!calls[0].options.body.includes('mock-token'));
 await submit();assert.equal(calls.length,3);
}
(async()=>{await test(true);await test(false);console.log('PASS cloud UI: public lock, cost consent and confirm, polling, download, no duplicate submission')})().catch(e=>{console.error(e);process.exitCode=1});

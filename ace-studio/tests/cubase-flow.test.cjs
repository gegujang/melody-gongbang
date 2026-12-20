const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const get=id=>elements[id]??={value:'',children:[],addEventListener(){},prepend(e){this.children.unshift(e)},add(e){this.children.push(e)},replaceChildren(...x){this.children=x},append(...x){this.children.push(...x)}};
const elements={},calls=[],urls=[];
const input={blob:new Blob(['song']),name:'작은 곡',bpm:70,request:{audio_format:'wav'}};
const labels=['Vocals','Drums','Bass','Other'];
const api={
 'separation-models':{models:[{id:'demo',name:'Model',stems:labels,downloaded:true}]},
 separate:{jobId:'test'},
 'jobs/test':{job:{status:'done',result:{stems:labels.map(label=>({label,file:label+'.wav'}))}}},
 'jobs/test/artifacts':{artifacts:labels.map((label,i)=>({name:label+'.wav',url:'/v1/jobs/test/artifacts/'+i}))}
};
const ctx={document:{getElementById:get,createElement:()=>({append(){}})},window:{getDawSong:()=>input},location:{origin:'http://127.0.0.1:8765'},TextEncoder,Blob,AbortController,AbortSignal,FormData,Option:class{},URL:{createObjectURL:x=>{urls.push(x);return 'blob:test'},revokeObjectURL(){}},setTimeout:fn=>queueMicrotask(fn),fetch:async(path,opts)=>{
 assert(path.startsWith('/voice-api/'));calls.push(path);
 assert.equal(opts.headers.Authorization,'Bearer demo');
 return {ok:true,json:async()=>api[path.slice(11)],blob:async()=>new Blob([new Uint8Array(80)])};
}};
vm.createContext(ctx);
for(const f of ['../../dsp.js','../../studio_tracks.js','../cubase.js'])vm.runInContext(fs.readFileSync(__dirname+'/'+f,'utf8'),ctx);
vm.runInContext('DSP.decodeFile=async()=>({duration:5,length:55125});DSP.resampleMono=async()=>Float32Array.from({length:55125},(_,i)=>.5*Math.sin(i*.12));DSP.centerVocal=DSP.resampleMono;',ctx);
(async()=>{
 await get('daw-run').onclick();
 assert.equal(calls.length,0);assert.equal(urls.length,4,get('daw-status').textContent);
 get('daw-band').value='rock';
 get('daw-key').value='demo';
 await get('daw-connect').onclick();
 await get('daw-run').onclick();assert.equal(calls.length,1);
 get('daw-consent').checked=true;await get('daw-run').onclick();
 assert.equal(calls.length,8,get('daw-status').textContent);
 assert.equal(urls.length,18,get('daw-status').textContent);
 assert(Buffer.from(await urls[4].arrayBuffer()).includes('Arrangement.mid'));
 assert(!Buffer.from(await urls[4].arrayBuffer()).includes('Bearer demo'));
 ctx.ProAudio={lag:()=>0};
 let attempt=0;
 ctx.window.proMixer={offer(){},async finish(job){
   assert.equal(job.voice.name,'Vocals');assert.equal(job.offset,0);
   assert(job.midi.some(e=>e.name==='Arrangement.mid'));
   if(++attempt===1)throw Error('renderer interrupted');
   return {archive:new Blob(['ok']),info:'ok'};
 }};
 await get('daw-finish').onclick();
 assert.equal(get('daw-retry').hidden,false,get('daw-status').textContent);
 const before=calls.length;
 await get('daw-retry').onclick();
 assert.equal(calls.length,before);assert.equal(attempt,2);
 assert.equal(get('daw-retry').hidden,true);
 assert.match(get('daw-out').children[0].download,/_Complete.zip$/);
 console.log('PASS: offline export, permission check, 4 stems, MIDI and ZIP via mock API');
})().catch(e=>{console.error(e);process.exitCode=1});

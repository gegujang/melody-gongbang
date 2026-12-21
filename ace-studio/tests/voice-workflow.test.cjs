'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../voice.js'),'utf8');
const apiCode=source.slice(source.indexOf('// Applio Desktop Workflow API'));
assert(apiCode.startsWith('// Applio Desktop Workflow API'));
class Element {
 constructor(){this.value='';this.files=[];this.disabled=false;this.checked=false;this.textContent='';this.events={};this.options=[];}
 addEventListener(type,callback){(this.events[type]??=[]).push(callback);}
 async fire(type){for(const fn of this.events[type]??[])await fn({type});}
 dispatchEvent(event){this.fire(event.type);return true;}
 replaceChildren(...children){this.options=children;this.value=children[0]?.value??'';}
 checkValidity(){return true;}
 add(o){this.options.push(o);}
}
class Option{constructor(text,value){this.text=text;this.value=value;}}
class Event{constructor(type){this.type=type;}}
class DataTransfer{constructor(){this.files=[];this.items={add:f=>this.files.push(f)};}}
class FormData{constructor(){this.fields=[];}append(k,v){this.fields.push([k,v]);}}
class File{constructor(parts,name,opts){this.parts=parts;this.name=name;this.type=opts.type;this.size=parts.reduce((a,b)=>a+b.size,0);}}
function setup(local=true,embedded=false){
 const els=new Map(),get=i=>{if(!els.has(i))els.set(i,new Element());return els.get(i);};
 const history=[],state={resets:0,failArtifact:false,preferred:[],changeSource:false};
 const document={body:{classList:{add(){}}},getElementById:get,dispatchEvent:e=>{if(e.type==='voiceSourceReset')state.resets++;}};
 const reply=(data,code=200)=>({ok:code>=200&&code<300,status:code,json:async()=>data,blob:async()=>({size:70})});
 const fetch=async(url,opts)=>{
  history.push({url,opts});
  assert.equal(opts.headers.Authorization,'Bearer local-test');
  assert.equal(opts.headers['X-Melody-Voice'],'1');assert.equal(opts.headers['X-Applio-Port'],'3000');
  if(url.endsWith('/models')&&!url.endsWith('/separation-models'))return reply({models:['logs/A/A.pth','logs/A/G_123.pth','logs/B/B.pth',...state.preferred],indexes:['logs/A/A.index','logs/B/B.index']});
  if(url.endsWith('/separation-models'))return reply({models:[{id:'not-installed',downloaded:false,stems:['Vocals','Instrumental']},{id:'four',downloaded:true,stems:['Vocals','Drums','Bass','Other']},{id:'good',name:'Good Model',downloaded:true,stems:['Vocals','Instrumental']}]});
  if(url.endsWith('/separate')){const fields=Object.fromEntries(opts.body.fields);assert.equal(fields.model,'good');assert.equal(fields.device,'cpu');assert.equal(fields.outputFormat,'WAV');return reply({jobId:'sep-42'},202);}
  if(url.endsWith('/jobs/sep-42'))return reply({job:{status:'done',result:{stems:[{label:'Instrumental',file:'outputs\\mr.wav'},{label:'Vocals',file:'outputs\\lead.wav'}]}}});
  if(url.endsWith('/jobs/sep-42/artifacts'))return reply({artifacts:[{name:'mr.wav',url:'/v1/jobs/sep-42/artifacts/0'},{name:'lead.wav',url:'/v1/jobs/sep-42/artifacts/1'}]});
  if(url.endsWith('/jobs/sep-42/artifacts/0'))return reply({},state.failArtifact?502:200);
  if(url.endsWith('/jobs/sep-42/artifacts/1'))return reply({});
  if(url.endsWith('/convert')){const fields=Object.fromEntries(opts.body.fields);assert.equal(fields.pthPath,'logs/A/A.pth');assert.equal(fields.indexPath,'logs/A/A.index');assert.equal(fields.indexRate,'0.75');assert.equal(fields.pitch,'0');assert.equal(fields.audio.name,'Lead_Vocals.wav');return reply({jobId:'voice-1'},202);}
  if(url.endsWith('/jobs/voice-1'))return reply({job:{status:'done'}});
  if(url.endsWith('/jobs/voice-1/content')){if(state.changeSource)get('vc-file-original').files=[{name:'another.wav'}];return reply({});}
  throw Error('unexpected '+url);
 };
 for(const [key,v] of Object.entries({'va-port':'3000','va-key':'local-test','va-embedder':'contentvec','va-slot':'a','vs-device':'cpu'}))get(key).value=v;
 const window={parent:{}};
 vm.runInNewContext(apiCode,{window,AbortController,document,location:{search:embedded?'?pipeline':'',origin:local?'http://127.0.0.1:8765':'https://melodygongbang.com'},Option,Event,DataTransfer,FormData,File,fetch,AbortSignal,console,setTimeout:fn=>fn()});
 return {get,history,state,window};
}
(async()=>{
 const flow=setup(true,true),el=flow.get;
 const panel=el('voiceMix');panel.mixReady=()=>true;panel.scrollIntoView=()=>{};
 let renders=0;
 panel.renderMix=async(signal,notify)=>{
   assert.equal(el('vm-file-vocal').files[0].name,'A_converted.wav');
   assert.equal(el('vm-file-backing').files[0].name,'Instrumental_MR.wav');
   notify('반주 믹싱·마스터링');renders++;
 };
 const controller=new AbortController(),phases=[];
 const reserve=()=>flow.window.reserveLocalMix(controller.signal,x=>phases.push(x));
 assert.throws(reserve,/Applio/);
 await el('va-connect').fire('click');el('va-model').value='logs/A/A.pth';await el('va-model').fire('change');
 assert.equal(el('vs-model').value,'good');assert.throws(reserve,/권한/);
 el('va-consent').checked=true;
 for(const name of ['vg','bg','offset','formant','tone-strength','compress','deess'])el('vm-'+name).value='0';
 assert.throws(reserve,/음량/);el('vm-master').value='-16';
 const song={name:'new.wav',size:3000};
 flow.state.failArtifact=true;await assert.rejects(reserve().process(song),/분리/);
 assert(!flow.history.some(h=>h.url.endsWith('/convert')));assert.equal(renders,0);assert(!panel.inert);
 flow.state.failArtifact=false;const pipeline=reserve();assert.throws(reserve,/진행/);
 await pipeline.process(song);assert.equal(renders,1);assert(!panel.inert);assert(phases.some(x=>x.startsWith('5/5')));
 const calls=flow.history.filter(h=>h.url.endsWith('/convert')).length;
 el('keep-original').checked=true;el('va-model').value='';
 panel.renderMix=async()=>assert.equal(el('vm-file-vocal').files[0].name,'Lead_Vocals.wav');
 await reserve().process(song);
 assert.equal(flow.history.filter(h=>h.url.endsWith('/convert')).length,calls);
 console.log('PASS: keep original singer without conversion or voice model');
 const stopped=reserve();controller.abort();await assert.rejects(stopped.process(song),/중단/);assert(!panel.inert);
 assert(!flow.history.some(h=>h.url.includes('cloud')));
 console.log('PASS: sequential production, preflight, no conversion after failed split, duplicate lock, abort, no cloud');
 const x=setup(),$=x.get;
 assert($('va-run').disabled&&$('vs-run').disabled);
 await $('va-connect').fire('click');
 assert.deepEqual($('va-model').options.map(o=>o.value),['','logs/A/A.pth','logs/B/B.pth']);
 $('va-model').value='logs/A/A.pth';await $('va-model').fire('change');assert.equal($('va-index').value,'logs/A/A.index');
 await $('vs-load').fire('click');assert.deepEqual($('vs-model').options.map(o=>o.value),['','good']);
 $('vs-song').files=[{name:'song.wav',size:1000}];await $('vs-song').fire('change');assert($('vs-run').disabled);
 $('va-consent').checked=true;await $('va-consent').fire('change');assert(!$('vs-run').disabled);
 x.state.failArtifact=true;await $('vs-run').fire('click');assert.equal(x.state.resets,0);assert.match($('vs-status').textContent,/실패/);
 x.state.failArtifact=false;await $('vs-run').fire('click');assert.equal(x.state.resets,1);
 assert.equal($('vc-file-original').files[0].name,'Lead_Vocals.wav');assert.equal($('vm-file-backing').files[0].name,'Instrumental_MR.wav');
 assert(!$('va-run').disabled);await $('va-run').fire('click');assert.equal($('vc-file-a').files[0].name,'A_converted.wav');
 assert.match($('va-status').textContent,/변환 완료 · [0-9]+초/);
 const previous=$('vc-file-a').files[0];x.state.changeSource=true;await $('va-run').fire('click');assert.equal($('vc-file-a').files[0],previous);assert.match($('va-status').textContent,/원본 보컬이 변경/);
 const p=setup();p.state.preferred=['logs/ChamMuse/ChamMuse.pth'];await p.get('va-connect').fire('click');assert.equal(p.get('va-model').value,'logs/ChamMuse/ChamMuse.pth');assert.equal(p.get('va-index').value,'');assert.match(p.get('va-status').textContent,/인덱스 없음/);assert(p.get('va-run').disabled);
 assert.match(p.get('va-rights').textContent,/상업 이용 권한 미확인/);
 p.get('va-consent').checked=true;
 p.get('va-model').value='logs/A/A.pth';await p.get('va-model').fire('change');
 assert(!p.get('va-consent').checked);
 p.state.preferred=['logs/ChamMuse/ChamMuse_200e_17600s.pth'];await p.get('va-connect').fire('click');assert.equal(p.get('va-model').value,p.state.preferred[0]);
 p.state.preferred.push('other/ChamMuse.pth');await p.get('va-connect').fire('click');assert.equal(p.get('va-model').value,'');assert.match(p.get('va-status').textContent,/여러 개/);
 $('va-key').value='changed';await $('va-key').fire('input');assert($('va-run').disabled&&$('vs-run').disabled);
 const y=setup(false);assert(y.get('va-connect').disabled&&y.get('vs-load').disabled&&y.get('va-key').disabled);
 console.log('PASS: public lock, consent, local model list, checkpoint filter, two-stem filter, failed download preserves UI, successful stem routing, voice conversion routing, key-change invalidation');
 const {mixVoiceTracks,encodeMonoWav,toneVoiceTracks,dynamicsVoiceTracks,loudnessBlocks,gatedLoudness}=require(path.join(__dirname,'../voice.js'));
 assert.equal(typeof encodeMonoWav,'function');
 const a=[new Float32Array(8000).fill(.8)],b=[new Float32Array(8000).fill(.7)];
 const out=mixVoiceTracks(a,b,8000,0,0,100);
 const sample=(buffer,i)=>new DataView(buffer).getInt16(44+i*4,true);
 assert.equal(out.duration,1.1);assert.equal(sample(out.vocal,0),0);assert(out.attenuationDb<0);
 assert(Math.abs(sample(out.mix,1000)-sample(out.vocal,1000)-sample(out.backing,1000))<=1);
 console.log('PASS: aligned WAV stems, mix reconstruction, headroom, existing recorder exports');
 const rate=44100;
 const signal=f=>Float32Array.from({length:rate},(_,i)=>.2*Math.sin(2*Math.PI*f*i/rate));
 const rms=x=>Math.sqrt(x.subarray(5000).reduce((sum,v)=>sum+v*v,0)/(x.length-5000));
 const low=signal(180),high=signal(4000),original=[low];
 assert.equal(toneVoiceTracks(original,rate,'original'),original);
 assert.equal(toneVoiceTracks(original,rate,'warm',0),original);
 const warmed=toneVoiceTracks([low],rate,'warm')[0];
 const softened=toneVoiceTracks([high],rate,'warm')[0];
 assert.equal(warmed.length,low.length);
 assert(rms(warmed)>rms(low)*1.15);
 assert(rms(softened)<rms(high)*.93);
 const crossings=x=>x.subarray(5001).reduce((n,v,i)=>n+(v>0&&x[i+5000]<=0?1:0),0);
 assert(Math.abs(crossings(warmed)-crossings(low))<=1);
 assert.deepEqual(toneVoiceTracks([new Float32Array(500)],rate,'rock')[0],new Float32Array(500));
 assert.throws(()=>toneVoiceTracks([low],rate,'unknown'));
 assert.throws(()=>toneVoiceTracks([low],rate,'warm',101));
 const mixed=mixVoiceTracks([warmed],[high],rate);
 assert.equal(mixed.duration,1);
 assert(Math.abs(sample(mixed.mix,10000)-sample(mixed.vocal,10000)-sample(mixed.backing,10000))<=1);
 console.log('PASS: tone bypass, low boost, presence cut, no frequency/length shift on test tone, silence, bounded settings, aligned mix');
 assert.equal(dynamicsVoiceTracks(original,rate).channels,original);
 const loud=Float32Array.from(low,x=>x*3);
 const comp=dynamicsVoiceTracks([loud],rate,100,0);
 assert(comp.compressionDb>3 && comp.compressionDb<=8);
 assert(rms(comp.channels[0])<rms(loud)*.8);
 assert.equal(comp.channels[0].length,rate);
 assert(Math.abs(crossings(comp.channels[0])-crossings(loud))<=1);
 const bright=signal(8000),deessed=dynamicsVoiceTracks([bright],rate,0,100);
 assert(deessed.deessDb>1 && deessed.deessDb<=5);
 assert(rms(deessed.channels[0])<rms(bright)*.95);
 const bass=dynamicsVoiceTracks([low],rate,0,100);
 assert(bass.deessDb<.01);
 assert(Math.abs(rms(bass.channels[0])-rms(low))<1e-6);
 const stereo=dynamicsVoiceTracks([loud,loud],rate,50,50);
 assert.deepEqual(stereo.channels[0],stereo.channels[1]);
 assert(deessed.channels[0].every(Number.isFinite));
 assert.throws(()=>dynamicsVoiceTracks([low],rate,-1,0));
 const both=dynamicsVoiceTracks([new Float32Array(300)],rate,100,100);
 assert(both.channels[0].every(x=>x===0));
 const mix2=mixVoiceTracks(stereo.channels,[high],rate);
 assert.equal(mix2.duration,1);
 assert(Math.abs(sample(mix2.mix,10000)-sample(mix2.vocal,10000)-sample(mix2.backing,10000))<=1);
 console.log('PASS: compressor attenuates loud vowels, de-esser attenuates high band and bypasses bass, stereo link, silence, pitch/length check, mix reconstruction');
 // Reference check: 997Hz full-scale stereo sine measures near 0 LUFS.
 const full=Float32Array.from({length:rate*2},(_,i)=>Math.sin(2*Math.PI*997*i/rate));
 const ref=gatedLoudness(loudnessBlocks((c,i)=>full[i],full.length,rate));
 assert(Math.abs(ref)<.1, ref);
 assert.equal(gatedLoudness(loudnessBlocks(()=>0,rate,rate)),null);
 const gated=gatedLoudness(loudnessBlocks((c,i)=>i<full.length?full[i]:0,rate*10,rate));
 assert(Math.abs(gated-ref)<1);
 const quiet=Float32Array.from(full,x=>x*.05);
 const mastered=mixVoiceTracks([quiet],[quiet],rate,0,0,0,{target:-18});
 assert(Math.abs(mastered.loudnessAfter+18)<.05);
 assert(mastered.samplePeakDb<=-1+1e-8);
 assert.equal(mastered.duration,2);
 const hot=mixVoiceTracks([full],[full],rate,0,0,0,{target:-14});
 assert(hot.samplePeakDb<=-1+1e-8);
 const auto=mixVoiceTracks([quiet],[full],rate,0,0,0,{autoBalance:true});
 assert.equal(auto.balanceDb,6);
 const silent=mixVoiceTracks([new Float32Array(rate)],[new Float32Array(rate)],rate,0,0,0,{autoBalance:true,target:-14});
 assert.equal(silent.balanceDb,0);assert.equal(silent.loudnessAfter,null);assert.equal(silent.samplePeakDb,null);
 assert.throws(()=>mixVoiceTracks([quiet],[quiet],rate,0,0,0,{target:0}));
 assert(Math.abs(sample(mastered.mix,10000)-sample(mastered.vocal,10000)-sample(mastered.backing,10000))<=1);
 console.log('PASS: stereo reference loudness, gating and silence, target gain, peak limit, bounded balance, aligned export');



})().catch(e=>{console.error(e);process.exitCode=1;});

// Exercise the actual mix UI handlers against the IDs shipped in voice.html.
{
 const html=fs.readFileSync(path.join(__dirname,'../voice.html'),'utf8');
 const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
 const get=id=>{assert(elements.has(id),id);return elements.get(id);};
 for(const k of ['audio','vocal-audio','before','download-mix','download-vocal','download-backing']){
   const e=get('vm-'+k);e.pause=()=>{e.paused=true;};e.load=()=>{};e.removeAttribute=()=>{};
 }
 const start=source.indexOf("if(typeof document!=='undefined')",source.indexOf('function mixVoiceTracks'));
 vm.runInNewContext(source.slice(start,source.indexOf('// Applio Desktop Workflow API')),{
   document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},Event
 });
 get('vm-offset').value='60';get('vm-vg').value='-2';
 get('vm-warm').fire('click');
 assert.deepEqual(['tone','tone-strength','compress','deess','master'].map(k=>get('vm-'+k).value),['warm','70','40','30','-16']);
 assert(get('vm-balance').checked);
 get('vm-husky').fire('click');
 assert.deepEqual(['tone','formant','compress','deess','master'].map(k=>get('vm-'+k).value),['husky','-0.8','35','20','-16']);
 get('vm-bypass').fire('click');
 assert.deepEqual(['tone','compress','deess','master'].map(k=>get('vm-'+k).value),['original','0','0','']);
 assert(!get('vm-balance').checked);assert.equal(get('vm-offset').value,'60');assert.equal(get('vm-vg').value,'-2');
 const dry=get('vm-before'),wet=get('vm-vocal-audio');
 get('vm-compare').hidden=false;dry.duration=wet.duration=12;wet.currentTime=4;wet.paused=true;
 get('vm-dry').fire('click');assert.equal(dry.currentTime,4);assert(wet.hidden);
 dry.currentTime=6;get('vm-wet').fire('click');assert.equal(wet.currentTime,6);assert(dry.hidden);
 get('vm-audio').fire('play');assert(get('vm-vocal-audio').paused);
 console.log('PASS: ballad preset, bypass, manual levels and offset, exclusive previews');
}

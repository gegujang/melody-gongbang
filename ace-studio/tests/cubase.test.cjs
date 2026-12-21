const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const p of ['dsp','studio_tracks'])vm.runInThisContext(fs.readFileSync(__dirname+'/../../'+p+'.js','utf8'));
const C=require('../cubase.js');
const m={id:'4',downloaded:true,stems:['Vocals','Drums','Bass','Other']};
assert(C.eligible(m));assert(C.eligible({...m,stems:['Vocals','Instrumental']}));
assert(C.eligible({...m,stems:[...m.stems,'Guitar','Piano']}));
assert(!C.eligible({...m,downloaded:false}));assert(!C.eligible({...m,stems:['Vocals','Vocals']}));
const stems=m.stems.map(label=>({label,file:'C:\\audio\\'+label+'.wav'}));
const a=m.stems.map((name,i)=>({name:name+'.wav',url:'/v1/jobs/task/artifacts/'+i})).reverse();
assert.equal(C.manifest(m,'task',stems,a)[1].path,'jobs/task/artifacts/1');
assert.throws(()=>C.manifest(m,'task',stems,a.slice(1)));
assert.throws(()=>C.manifest(m,'task',stems,a.map(x=>({...x,url:'https://example.org'}))));
assert.throws(()=>C.manifest(m,'task',stems,a.map(x=>({...x,url:a[0].url}))));
(async()=>{
 const x=new Float32Array(11025*8),v=new Float32Array(x.length);
 for(let i=0;i<x.length;i++){
   const t=i/11025,p=2*Math.PI*t;
   x[i]=(t<4?[130.81,164.81,196]:[98,123.47,146.83]).reduce((s,f)=>s+.2*Math.sin(p*f),0);
   v[i]=.4*Math.sin(p*440);
 }
 const r=await C.analyze(x,v,8,70);
 assert(r.changes.some(c=>c.name==='C'));assert(r.changes.some(c=>c.name==='G'));
 assert(r.parts[1].notes.some(n=>n.pitch===69));
 assert.equal(Buffer.from(r.mid).readUInt16BE(10),3);
 assert.deepEqual(C.arrangementFiles(r,'none'),[]);
 const original=JSON.stringify(r.changes);
 const versions=new Set();
 for(const style of ['rock','folk','piano']){
   const demo={bpm:70,seconds:24,changes:[{root:4,q:'',on:0,off:10},{on:10,off:12},{root:1,q:'m',on:12,off:24}]};
   const parts=C.arrange(demo,style);
   assert.deepEqual(parts.map(p=>p.channel),[0,1,2,9]);
   for(const p of parts){
     const prior=new Map();
     for(const n of p.notes){
       assert(n.on>=0&&n.off>n.on&&n.off<=24);
       assert(n.off<=10||n.on>=12);
       assert(n.on>=(prior.get(n.pitch)||0));prior.set(n.pitch,n.off);
       if(p.channel!==9)assert((n.on<10?[4,8,11]:[1,4,8]).includes(n.pitch%12));
     }
   }
   const files=C.arrangementFiles(demo,style);
   assert.equal(files.length,6);
   assert.equal(Buffer.from(files[0].data).readUInt16BE(10),5);
   for(const file of files.slice(1,5))assert.equal(Buffer.from(file.data).readUInt16BE(10),2);
   versions.add(JSON.stringify(parts));
   C.arrange(r,style);
 }
 assert.equal(versions.size,3);assert.equal(JSON.stringify(r.changes),original);
 console.log('PASS: independent 4-track arrangements, chord tones, rests, timing, no overlapping MIDI notes');
 assert((await StudioTracks.zipStore(C.guides(r,'test','test'))).size>250);
 console.log('PASS: 2/4/6 stem mapping, invalid paths, C/G chord guide, A4, MIDI, ZIP');
})().catch(e=>{console.error(e);process.exitCode=1});
{
 const part=notes=>[{name:'Piano',notes}];
 const note=(on,off,velocity)=>({on,off,pitch:60,velocity});
 assert.deepEqual(C.midi(70,part([note(.5,1.5,80),note(0,1,90),note(0,.2,140)]),2),
                  C.midi(70,part([note(0,.5,127),note(.5,1.5,80)]),2));
}

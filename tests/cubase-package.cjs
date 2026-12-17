const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const ctx={Blob,TextEncoder,TextDecoder,Uint8Array,Float32Array,DataView,ArrayBuffer};
vm.runInNewContext(['score.js','synth.js','mix.js','studio_tracks.js'].map(p=>fs.readFileSync(p,'utf8')).join('\n')+'\nglobalThis.api={Score,Synth,Mix,StudioTracks}',ctx);
const {Score,Synth,StudioTracks:T}=ctx.api;
(async()=>{
  const score={title:'Cubase 테스트',meter:6,beatType:8,bpm:90,mode:'minor',fifths:0,lengthQ:3,measureStarts:[0],sections:[{q4:0,label:'Intro'}],notes:[{q0:0,q1:1,pitch:69,lyric:'가'}],chords:[{q4:0,root:9,q:'m'}]};
  const options={style:'folkrock',inst:{piano:true,guitar:true},vol:{piano:.8,guitar:.8},drums:true,transpose:2,tempoPct:110,melodyGuide:false,melodyInst:'flute',soloInst:'none',adlib:false,instrumentalSolo:false,countInBars:1,synthMode:'builtin'};
  const A=Synth.arrange(score,options),mixer={dryMode:false,masterLimiter:true,revDecay:1.8,revReturn:.3,dlyTime:.3,dlyFb:.35,dlyReturn:.25,masterLow:0,masterHigh:0,masterCompThresh:-14,tracks:[]};
  const project=T.serialize({title:score.title,lyrics:'가',score,arrangement:A,options,mixer});
  const length=Math.ceil(A.dur*44100),start=Math.round(A.countIn*44100);
  const pcm=new Float32Array(length);pcm[0]=.99;pcm[start]=.4;
  const audio={sampleRate:44100,length,numberOfChannels:2,getChannelData:()=>pcm};
  const called=[],zip=await T.cubasePackage(project,async id=>{called.push(id);return audio;});
  assert.deepEqual(called,Array.from(T.trackIds(A)));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mgzip-'));
  try{
    const f=path.join(dir,'test.zip');fs.writeFileSync(f,Buffer.from(await zip.arrayBuffer()));
    const verify=JSON.parse(cp.execFileSync('python3',['-c',`
import zipfile,json,struct,sys
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 m=json.loads(z.read('track-map.json'))
 for t in m['tracks']:
  w=z.read(t['file'])
  assert w[:4]==b'RIFF' and struct.unpack_from('<I',w,24)[0]==44100
  assert struct.unpack_from('<I',w,40)[0]==m['lengthSamples']*4
  assert abs(struct.unpack_from('<h',w,44)[0]-13107)<=2
 p=json.loads(z.read('studio.mgproject.json'))
 print(json.dumps({'manifest':m,'midi':list(z.read('arrangement.mid')),'project':p,'files':z.namelist()}))
`,f],{encoding:'utf8'}));
    assert.equal(verify.manifest.bpm,99);assert.equal(verify.manifest.beatType,8);assert.equal(verify.manifest.keyFifths,2);assert.equal(verify.manifest.lengthSamples,length-start);assert.equal(verify.project.arrangement.ev.length,A.ev.length);
    const midi=Score.parseMIDI(Uint8Array.from(verify.midi));assert.equal(midi.fifths,2);assert.equal(midi.notes[0].pitch,71);assert.ok(Math.abs(midi.bpm-99)<.001);
    assert.equal(verify.files.length,4+called.length);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
  await assert.rejects(T.zipStore([{name:'../escape',data:'x'}]));await assert.rejects(T.zipStore([{name:'x',data:'a'},{name:'x',data:'b'}]));
  await assert.rejects(T.cubasePackage(project,async()=>({...audio,length:length-1})),/시간/);
  console.log('ZIP CRC via Python zipfile, MIDI transposed key/tempo, 6/8, DAW stems alignment and project contents passed');
})().catch(e=>{console.error(e);process.exitCode=1});

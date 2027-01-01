const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx={};
vm.runInNewContext(fs.readFileSync('score.js','utf8')+'\nglobalThis.api=Score;',ctx);
const grid={pos:t=>t};
const notes=[{on:0,off:.08,pitch:60},{on:.09,off:.2,pitch:61},{on:1,off:1.25,pitch:61},{on:1.5,off:1.75,pitch:61}];
const before=JSON.stringify(notes);
const q=ctx.api.quantize(notes,grid,4,false,true);
assert.equal(q.length,4);
assert.equal(q.map(n=>n.pitch).join(','),'60,61,61,61');
assert.ok(q.every((n,i)=>n.u1>n.u0&&(!i||q[i-1].u1<=n.u0)));
assert.equal(q[3].u0-q[2].u1,1);
assert.equal(JSON.stringify(notes),before);
assert.equal(ctx.api.quantize(notes,grid,4,false,false).length<4,true);
console.log('6 score preservation assertions passed');

const minor={mode:'minor',fifths:0,meter:4,lengthQ:8,notes:[{q0:0,q1:1,pitch:69},{q0:1,q1:2,pitch:72},{q0:2,q1:4,pitch:76}]};
const original=JSON.stringify(minor);
const harmony=ctx.api.chordsFromMelody(minor);
assert.equal(harmony[0].root,9);
assert.equal(harmony[0].q,'m');
assert.equal(harmony[1].root,9);
assert.equal(JSON.stringify(minor),original);
assert.equal(ctx.api.chordsFromMelody({...minor,meter:0}).length,0);
console.log('5 accompaniment assertions passed');


// Timed automatic lyrics: do not use instrumental notes merely to fill a word.
const lyricFixture = [{on:0,off:.5,pitch:60},{on:2,off:2.4,pitch:62},{on:2.5,off:3,pitch:64},{on:12,off:13,pitch:65}];
const words = [{text:'가나',t0:2,t1:3},{text:'오류',t0:7,t1:8},{text:'잘못',t0:NaN,t1:9}];
const syl = ctx.api.toSyllables(words);
assert.equal(syl.map(s=>s.s).join(''),'가나오류');
assert.equal(ctx.api.alignSyllables(lyricFixture,syl),2);
assert.equal(lyricFixture.map(n=>n.lyric||'-').join(''),'-가나-');
assert.equal(lyricFixture.map(n=>n.pitch).join(','),'60,62,64,65');
const held = [{on:0,off:3,pitch:60}];
const split = ctx.api.splitForSyllables(held,[{t0:2},{t0:1},{t0:1},{t0:NaN}]);
assert.equal(split.map(n=>`${n.on}:${n.off}`).join(','),'0:1,1:2,2:3');
const typed = [{on:0,off:1,pitch:60}];
assert.equal(ctx.api.alignSyllables(typed,[{s:'가',t0:5,ui:4}],{skip:6,cap:2.5}),1);
assert.equal(typed[0].sylIdx,4);
console.log('7 Korean lyric timing and preservation assertions passed');


// Exercise the real buildSong and musicEnd functions without a DOM.
const appSource=fs.readFileSync('app.js','utf8');
const start=appSource.indexOf('  function musicEnd(x, sr) {');
const end=appSource.indexOf('  // 2.3단계: 구간 연습기호',start);
assert.ok(start>=0&&end>start);
const audioCtx={};
vm.runInNewContext(fs.readFileSync('dsp.js','utf8')+'\n'+fs.readFileSync('score.js','utf8')+'\n'+appSource.slice(start,end)+'\nglobalThis.api={musicEnd,buildSong};',audioCtx);
const {musicEnd,buildSong}=audioCtx.api;
const makeHarmony=(musicEnd,phase=0,meter=4)=>({beats:Array.from({length:17},(_,i)=>i*.5),phase,meter,musicEnd,fifths:0,key:{mode:'major'},chordsBeat:Array.from({length:17},()=>({root:0,q:'',name:'C'}))});
const vocal=[{on:2.5,off:3,pitch:60,lyric:'가'}];
const late=buildSong(makeHarmony(8.03),vocal,'tail',1,true,true);
assert.equal(late.song.nBars,5);
assert.equal(buildSong(makeHarmony(8),vocal,'boundary',1,true,true).song.nBars,4);
const pickup=buildSong(makeHarmony(8,2),vocal,'pickup',1,true,true);
assert.equal(pickup.b0,-2);assert.equal(pickup.song.notes[0].u0,28);assert.ok(pickup.song.chords[0].u<pickup.song.notes[0].u0);
const triple=buildSong(makeHarmony(0,0,3),[],'short triple',1,false,true);
assert.equal(triple.song.nBars,1);
const partial=new Float32Array(101);partial[100]=.5;
assert.equal(musicEnd(partial,1000),.101);assert.equal(musicEnd(new Float32Array(101),1000),0);
const tailSilence=new Float32Array(200);tailSilence.fill(.5,0,90);
assert.equal(musicEnd(tailSilence,1000),.1);
console.log('Full-length score: partial final measure, exact boundary, pickup and short triple passed');


// Score MIDI round trip: a low instrumental melody, exact chord positions,
// an ending rest, 3/4 and one-click DAW export must agree with MusicXML.
const mc={TextEncoder,TextDecoder,DataView,Uint8Array};
vm.runInNewContext(fs.readFileSync('dsp.js','utf8')+'\n'+fs.readFileSync('score.js','utf8')+'\nglobalThis.api=Score;',mc);
const M=mc.api;
const fixture={title:'악보 왕복',fifths:-2,mode:'major',meter:3,bpm:90,nBars:3,
  notes:[{u0:2,u1:6,pitch:40},{u0:9,u1:12,pitch:43}],chords:[{u:0,root:10,q:'m7'},{u:10,root:3,q:'add9'},{u:24,root:5,q:'7'}]};
const frozen=JSON.stringify(fixture);
const midi=M.toMIDI(fixture);
const parsed=M.parseMIDI(midi);
assert.equal(parsed.title,fixture.title);
assert.equal(parsed.meter,3);
assert.equal(parsed.lengthQ,9);
assert.equal(JSON.stringify(parsed.notes.map(n=>[n.q0,n.q1,n.pitch])),JSON.stringify([[.5,1.5,40],[2.25,3,43]]));
assert.equal(JSON.stringify(parsed.chords),JSON.stringify([{q4:0,root:10,q:'m7'},{q4:2.5,root:3,q:'add9'},{q4:6,root:5,q:'7'}]));
assert.equal(JSON.stringify(fixture),frozen);
assert.equal((M.toMusicXML(fixture).match(/<measure number=/g)||[]).length,3);
// Inspect SMF track endings and chord note-offs, independent of the importer.
function inspectTracks(bytes){
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let p=14;const out=[];
  for(let i=0;i<d.getUint16(10);i++){
    const end=p+8+d.getUint32(p+4);p+=8;let tick=0,lastOff=0;
    function vlq(){let n=0,b;do{b=bytes[p++];n=(n<<7)|(b&127);}while(b&128);return n;}
    while(p<end){tick+=vlq();const status=bytes[p++];if(status===255){const ty=bytes[p++],len=vlq();p+=len;if(ty===47)break;}
      else if((status&240)===192){p++;}else{if((status&240)===128)lastOff=tick;p+=2;}}
    out.push({tick,lastOff});p=end;
  }return out;
}
assert.equal(JSON.stringify(inspectTracks(midi)),JSON.stringify([{tick:4320,lastOff:0},{tick:4320,lastOff:1440},{tick:4320,lastOff:4320}]));
const noTail=M.parseMIDI(M.toPerformanceMIDI(fixture,[{on:.2,off:1.2,pitch:45,lyric:'가'}]));
assert.equal(noTail.lengthQ,1.8);
assert.equal(noTail.notes[0].lyric,'가');
assert.equal(noTail.chords.length,0);
console.log('Score MIDI round trip: original melody/chords, triple meter, final rest and exact performance timing passed');


// Delayed ASR onset must not steal the following attack from a held Korean
// syllable. The original detected pitches and durations remain unchanged.
const lateSyllable=[{on:0,off:.95,pitch:61},{on:1,off:1.3,pitch:63}];
assert.equal(ctx.api.alignSyllables(lateSyllable,[{s:'가',t0:.82,t1:.95}]),1);
assert.equal(lateSyllable[0].lyric,'가');
assert.equal(lateSyllable[1].lyric,undefined);
assert.equal(JSON.stringify(lateSyllable.map(n=>[n.on,n.off,n.pitch])),JSON.stringify([[0,.95,61],[1,1.3,63]]));
// A bilingual phrase retains contractions, numerals and individual Hangul
// units in ASR and typed-lyric paths, even with different apostrophe styles.
const mixed=ctx.api.toSyllables([{text:"Don't 2027 사랑",t0:0,t1:2}]);
assert.equal(mixed.map(x=>x.s).join('|'),"Don't|2027|사|랑");
const fc={};vm.runInNewContext(fs.readFileSync('form.js','utf8')+'\nglobalThis.api=Form;',fc);
const manual=fc.api.parseLyrics('Don’t 2027 사랑');
assert.equal(manual.units.map(x=>x.s).join('|'),'Don’t|2027|사|랑');
const time=fc.api.timeUnits(manual.units,mixed,[[0,2]],{dur:2});
assert.equal(time.anchored,4);
assert.equal(ctx.api.lyricTokens('Don’t 2027 사랑').map(x=>x.t).join('|'),'Don’t|2027|사|랑');
// Reject a hallucinated fragment in the gap rather than steal a nearby note.
const silence=[{on:0,off:.3,pitch:60},{on:1.2,off:1.5,pitch:64}];
assert.equal(ctx.api.alignSyllables(silence,[{s:'음',t0:.65,t1:.8}]),0);
const repeated=[{on:0,off:.3,pitch:60},{on:.4,off:.7,pitch:60}];
assert.equal(ctx.api.alignSyllables(repeated,[{s:'가',t0:0,t1:.28},{s:'가',t0:.39,t1:.68}]),2);
assert.equal(repeated.map(n=>n.lyric).join(''),'가가');
console.log('Interval-aware Korean lyric alignment, bilingual tokens and silent gaps passed');

// Exercise the real lyric chunking/transcription loop with a fake local ASR
// pipeline. No model downloads, external services or copyrighted music.
(async()=>{
  const raw=fs.readFileSync('lyrics.js','utf8');
  const a=raw.indexOf('  async function load('),b=raw.indexOf('  /** 소리 나는 구간',a);
  assert.ok(a>=0&&b>a);
  const calls=[],lc={navigator:{userAgent:'test'},performance,Float32Array,console,mockLoad:async()=>{
    calls.push('load');
    return async seg=>{
      calls.push(seg.length);
      if(seg.length===464000)return {chunks:[
        {text:'경계',timestamp:[27.65,28.15]},
        {text:'연결',timestamp:[27.9,28.25]}]};
      if(seg.length===51200)return {chunks:[
        {text:'경계',timestamp:[.67,1.14]},
        {text:'연결',timestamp:[.91,1.26]},
        {text:'[배경',timestamp:[1.3,1.35]},
        {text:' 음악]',timestamp:[1.35,1.4]},
        {text:'(사랑)',timestamp:[1.4,1.6]},
        {text:'[음',timestamp:[1.7,1.8]},
        {text:'음',timestamp:[1.9,2.0]},
        {text:'끝',timestamp:[3.02,3.4]},
        {text:'가짜',timestamp:[3.3,3.4]}]};
      return {chunks:[{text:'짧게',timestamp:[.02,.4]},{text:'가짜',timestamp:[.3,.4]}]};
    };
  }};
  vm.runInNewContext(raw.slice(0,a)+'  async function load(){return mockLoad();}\n'+raw.slice(b)+'\nglobalThis.api=Lyrics;',lc);
  const L=lc.api,sr=16000;
  const tail=new Float32Array(sr*4);tail.fill(.1,sr*4-2400);
  const short=L.vocalChunks(tail,sr);
  assert.equal(short.length,1);
  assert.equal(short[0][1],4);
  assert.ok(short[0][0]<=3.85);
  const partial=new Float32Array(sr*2+480);partial.fill(.1,sr*2-1120);
  assert.equal(L.vocalChunks(partial,sr)[0][1],partial.length/sr);
  assert.equal(L.vocalChunks(new Float32Array(sr),sr).length,0);
  const impulse=new Float32Array(sr);impulse[8000]=1;
  assert.equal(L.vocalChunks(impulse,sr).length,0);
  impulse[10000]=1;assert.equal(L.vocalChunks(impulse,sr).length,0);
  const long=new Float32Array(sr*65).fill(.1);
  const chunks=L.vocalChunks(long,sr);
  assert.equal(chunks[0][0],0);assert.equal(chunks.at(-1)[1],65);
  assert.ok(chunks.every((c,i)=>c[1]-c[0]<=28+1e-8&&(!i||c[0]===chunks[i-1][1])));
  const silent=await L.transcribe(new Float32Array(sr),'tiny',null);
  assert.equal(silent.chunks,0);assert.equal(calls.length,0);
  const fixed=new Float32Array(sr*30+sr/5);
  const result=await L.transcribe(fixed,'tiny',null,{fixed:true});
  assert.equal(JSON.stringify(calls),JSON.stringify(['load',464000,51200]));
  assert.equal(result.words.map(w=>w.text).join(' '),'경계 연결 사랑 음 음 끝');
  assert.ok(Math.abs(result.words.at(-1).t0-30.02)<1e-8);
  assert.ok(Math.abs(result.words.at(-1).t1-30.2)<1e-8);
  assert.equal(result.failedChunks,0);
  const tiny=await L.transcribe(new Float32Array(sr/5),'tiny',null,{fixed:true});
  assert.equal(calls.at(-1),8000);
  assert.equal(tiny.text,'짧게');
  const windows=L.recognitionWindows(new Float32Array(sr*60),sr,true);
  assert.equal(windows.length,3);
  assert.ok(windows.every(w=>w.readEnd-w.readStart<=30&&w.readStart<=w.start&&w.readEnd>=w.end));
  const rescued=L.mergeTimedCandidates(L.timedCandidates([{text:'살려',timestamp:[27.9,28.4]}],windows[0],0));
  assert.equal(rescued[0].text,'살려');
  console.log('Lyric chunk coverage: overlapping ASR context, duplicate boundary, annotation and repeated lyrics, short padded ending passed');
})().catch(e=>{console.error(e);process.exitCode=1;});

// If Whisper only recognizes one identical chorus, the earlier/later
// audio timestamp must disambiguate it without changing the supplied text.
const repeatUnits=fc.api.parseLyrics('[Chorus]\n가나다라\n[Chorus]\n가나다라').units;
const voiceWindows=[[1,5],[10,14]];
for(const start of [1,10]){
  const asr=Array.from('가나다라',(s,i)=>({s,t0:start+i,t1:start+i+.5}));
  const r=fc.api.timeUnits(repeatUnits,asr,voiceWindows,{dur:15});
  assert.equal(r.units.map(u=>u.anch?'A':'-').join(''),start===1?'AAAA----':'----AAAA');
  assert.equal(r.units.map(u=>u.s).join(''),'가나다라가나다라');
  assert.ok(r.units.slice(0,4).every(u=>u.t0>=1&&u.t0<5));
  assert.ok(r.units.slice(4).every(u=>u.t0>=10&&u.t0<14));
}
// Timing must not override a uniquely matching phrase even if it lies
// unusually late in the performance.
const unique=fc.api.parseLyrics('가나다라\n마바사아').units;
const uniqueAsr=Array.from('가나다라',(s,i)=>({s,t0:10+i,t1:10+i+.5}));
const uniqueResult=fc.api.timeUnits(unique,uniqueAsr,voiceWindows,{dur:15});
assert.equal(uniqueResult.units.map(u=>u.anch?'A':'-').join(''),'AAAA----');
console.log('Repeated Korean chorus: early/late anchors and missing line timing passed');

// Explicit tie chains must export as one sustained MIDI note, but detected
// timing and repeated attacks remain intact in the raw performance export.
const tieFixture={title:'tie fixture',bpm:120,meter:4,fifths:0,mode:'major',
  notes:[{u0:0,u1:4,pitch:60,lyric:'가',tieNext:true},{u0:4,u1:8,pitch:60,tiePrev:true,tieNext:true},
    {u0:8,u1:12,pitch:60,tiePrev:true},{u0:12,u1:16,pitch:60,preserveAttack:true}],
  chords:[{u:2,root:0,q:'add9'}]};
const tieBefore=JSON.stringify(tieFixture);
const tieMidi=M.parseMIDI(M.toMIDI(tieFixture));
assert.equal(JSON.stringify(tieMidi.notes.map(n=>[n.q0,n.q1,n.pitch,n.lyric])),JSON.stringify([[0,3,60,'가'],[3,4,60,'']]));
const rawTie=M.parseMIDI(M.toPerformanceMIDI(tieFixture,tieFixture.notes.map(n=>({...n,on:n.u0/8,off:n.u1/8}))));
assert.equal(rawTie.notes.length,4);
assert.equal(JSON.stringify(tieFixture),tieBefore);
const chordDegree=M.toMusicXML(tieFixture);
assert.ok(chordDegree.includes('<kind text="add9">major</kind><degree print-object="no"><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree><offset>2</offset>'));
console.log('Explicit MIDI tie chain, raw attacks and MusicXML added ninth passed');

// MIDI preview preserves meter and creates one staff measure per bar.
// A sustained note crossing a bar must appear again with a tie, not disappear.
const previewFixture={title:'MIDI & staff',meter:6,beatType:8,bpm:100,fifths:0,mode:'major',lengthQ:7,
 notes:[{q0:.5,q1:1,pitch:60,lyric:'가 & 나'},{q0:2.5,q1:3.5,pitch:62,lyric:'다'},{q0:6,q1:7,pitch:64}],chords:[{q4:3,root:0,q:'add9'}]};
const previewBefore=JSON.stringify(previewFixture);
const preview=M.toPreviewXML(previewFixture);
assert.equal((preview.match(/<measure number=/g)||[]).length,3);
assert.ok(preview.includes('<beats>6</beats><beat-type>8</beat-type>'));
assert.ok(preview.includes('<tie type="start"/>')&&preview.includes('<tie type="stop"/>'));
assert.ok(preview.includes('<type>eighth</type>')&&preview.includes('<text>가 &amp; 나</text>'));
assert.ok(preview.includes('<degree-value>9</degree-value>'));
assert.equal(JSON.stringify(previewFixture),previewBefore);
console.log('MIDI staff: compound meter, bar-crossing ties, short final bar and escaped lyrics passed');


// Real YIN/segmentation on isolated diagnostic tones: smooth wide vibrato
// must not create false attacks, but intentional trills and semitone changes remain.
(async()=>{
  const c=vm.createContext({setTimeout});
  vm.runInNewContext(fs.readFileSync('dsp.js','utf8')+'\nglobalThis.api=DSP;',c);
  const D=c.api,sr=11025,hop=128;
  const fixtures=[
    {name:'wide vibrato',seq:[[.15,1.7,57]],v:t=>1.1*Math.sin(2*Math.PI*5.3*t)},
    {name:'two vibrato notes',seq:[[.1,.87,52],[.91,1.8,59]],v:t=>1.1*Math.sin(2*Math.PI*6*t)},
    {name:'vibrato at tail',seq:[[.1,1.8,60]],v:t=>t>.45?1.1*Math.sin(2*Math.PI*5.3*(t-.45)):0},
    {name:'low vibrato',seq:[[.12,1.8,45]],v:t=>1.15*Math.sin(2*Math.PI*4.4*t)},
    {name:'fast vibrato',seq:[[.12,1.8,64]],v:t=>1.2*Math.sin(2*Math.PI*7*t)},
    {name:'detuned vibrato',seq:[[.12,1.8,57]],v:t=>.22+1.1*Math.sin(2*Math.PI*5.3*t)},
    {name:'legato vibrato semitone',seq:[[.10,.91,57],[.91,1.8,58]],v:t=>1.07*Math.sin(2*Math.PI*5.3*t)},
    {name:'intentional trill',seq:Array.from({length:14},(_,i)=>[.15+i*.105,.15+(i+1)*.105,57+(i%2)*2])},
    {name:'intentional half-step alternation',seq:Array.from({length:12},(_,i)=>[.15+i*.12,.15+(i+1)*.12,57+(i%2)])},
    {name:'same-pitch reattack',seq:[[.1,.34,57],[.36,.60,57],[.62,.86,57],[.88,1.3,57]]},
  ];
  let count=0;
  for(const {name,seq,v=()=>0} of fixtures){
    const x=new Float32Array(sr*2);
    for(const [a,b,p]of seq){let phase=0;for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
      const t=i/sr-a;phase+=2*Math.PI*440*2**((p-69+v(t))/12)/sr;
      const env=Math.max(0,Math.min(1,t/.008,(b-i/sr)/.008));
      x[i]=.4*env*(Math.sin(phase)+.2*Math.sin(2*phase)+.04*Math.sin(3*phase));
    }}
    const P=await D.yinPitch(x,sr,hop,null,{centered:true,fmin:55});
    const before=JSON.stringify([...P.f0]);
    const notes=D.segmentNotes(P,{preserve:true,gate:.045}).notes;
    assert.equal(JSON.stringify(notes.map(n=>n.pitch)),JSON.stringify(seq.map(n=>n[2])),name);
    assert.ok(notes.every((n,i)=>Math.abs(n.on-seq[i][0])<=.06&&Math.abs(n.off-seq[i][1])<=.06&&(!i||notes[i-1].off<=n.on)),name+' timing');
    assert.equal(JSON.stringify([...P.f0]),before,name+' raw contour unchanged');
    count+=seq.length;
  }
  console.log('Wide vibrato vs intentional trill: '+count+' exact pitch/onset/offset diagnostic notes passed');
})().catch(e=>{console.error(e);process.exitCode=1});


// Compare actual YIN analysis in clean-vocal preservation mode; faint
// periodic notes must survive, but noise and the mixed-audio gate stay put.
(async()=>{
  const c=vm.createContext({setTimeout});
  vm.runInNewContext(fs.readFileSync('dsp.js','utf8')+'\nglobalThis.api=DSP;',c);
  const D=c.api,sr=11025;
  let seed=12345;const noise=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296*2-1;};
  const fixtures=[
    {name:'isolated quiet note',seq:[[.1,.5,57,.6],[.55,.9,60,.015],[1,1.5,62,.6]]},
    {name:'quiet note in longer gap',seq:[[.1,.45,57,.6],[.7,1.15,60,.012],[1.4,1.8,62,.6]]},
    {name:'quiet beginning and ending',seq:[[0,.34,45,.014],[.5,.9,57,.7],[1.1,1.55,60,.014]]},
    {name:'quiet note in noise',seq:[[.1,.45,57,.65],[.65,1.05,60,.018],[1.35,1.8,62,.65]],random:.004},
    {name:'random noise rejected',seq:[[.12,.48,57,.6],[1.3,1.7,62,.6]],random:.016},
    {name:'steady bleed not recovered',seq:[[.12,.48,57,.6],[1.3,1.7,62,.6]],hum:.012},
    {name:'quiet repeated notes',seq:[[.1,.45,57,.6],[.6,.83,60,.014],[.94,1.18,60,.014],[1.35,1.75,62,.6]]},
    {name:'quiet chromatic phrase',seq:[[.1,.45,57,.6],[.6,.76,60,.014],[.78,.94,61,.014],[.96,1.16,62,.014],[1.35,1.75,64,.6]]},
    {name:'brief quiet artifact not recovered',seq:[[.1,.45,57,.6],[.72,.77,60,.014],[1.35,1.75,62,.6]],ignoreShort:true}
  ];
  let matchedBefore=0,matchedAfter=0,expected=0;
  for(const {name,seq,random=0,hum=0,ignoreShort=false} of fixtures){
    const x=new Float32Array(sr*2);
    for(let i=0;i<x.length;i++)x[i]=random*noise()+hum*Math.sin(2*Math.PI*90*i/sr);
    for(const [a,b,p,amp] of seq){let phase=0;for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
      phase+=2*Math.PI*440*2**((p-69)/12)/sr;const t=i/sr-a;
      x[i]+=amp*Math.max(0,Math.min(1,t/.008,(b-i/sr)/.008))*(Math.sin(phase)+.2*Math.sin(2*phase)+.04*Math.sin(3*phase));
    }}
    const P=await D.yinPitch(x,sr,128,null,{centered:true,fmin:55});
    const ref=ignoreShort?seq.filter(n=>n[1]-n[0]>=.09):seq;
    const old=D.segmentNotes(P,{preserve:true,gate:.045}).notes;
    const notes=D.segmentNotes(P,{preserve:true,gate:.045,recoverQuiet:true}).notes;
    const noVoice=D.segmentNotes(P,{preserve:true,gate:.045,recoverQuiet:true,vad:.2}).notes;
    assert.equal(JSON.stringify(noVoice),JSON.stringify(old),name+' VAD gate unchanged');
    assert.equal(JSON.stringify(notes.map(n=>n.pitch)),JSON.stringify(ref.map(n=>n[2])),name);
    const count=ns=>{let next=0,matched=0;for(const [a,b,p] of ref){
      const j=ns.findIndex((n,i)=>i>=next&&n.pitch===p&&Math.abs(n.on-a)<=.06&&Math.abs(n.off-b)<=.06);
      if(j>=0){matched++;next=j+1;}}return matched};
    assert.equal(count(notes),ref.length,name+' timing');
    expected+=ref.length;matchedBefore+=count(old);matchedAfter+=count(notes);
  }
  console.log('Quiet vocal diagnostic notes: '+matchedBefore+'/'+expected+' before, '+matchedAfter+'/'+expected+' after; noise/bleed and short artifact fixtures passed');
})().catch(e=>{console.error(e);process.exitCode=1});


// Compare measured YIN periods, not a blanket octave-folding heuristic.
// An actual octave leap has a valid short period and must stay intact.
(async()=>{
  const c=vm.createContext({setTimeout});
  vm.runInNewContext(fs.readFileSync('dsp.js','utf8')+'\nglobalThis.api=DSP;',c);
  const D=c.api,sr=11025;
  const fixtures=[
    {name:'harmonic dip',seq:[[.15,1.7,57]],dip:[.65,.75,.015]},
    {name:'very weak fundamental dip',seq:[[.15,1.7,57]],dip:[.65,.75,.004]},
    {name:'low voice harmonic dip',seq:[[.15,1.7,45]],dip:[.65,.79,.015]},
    {name:'real short octave',seq:[[.15,.8,57],[.8,.9,69],[.9,1.7,57]]},
    {name:'real octave',seq:[[.15,.75,57],[.75,1,69],[1,1.7,57]]},
    {name:'real short lower octave',seq:[[.15,.8,57],[.8,.91,45],[.91,1.7,57]]},
    {name:'successive real octaves',seq:[[.15,.8,57],[.8,.91,69],[.91,1.02,57],[1.02,1.7,69]]},
    {name:'chromatic notes',seq:[[.15,.8,57],[.8,.91,58],[.91,1.7,57]]},
    {name:'silence separates pitches',seq:[[.15,.65,57],[.78,.9,69],[1.03,1.7,57]]}
  ];
  let matchedBefore=0,matchedAfter=0,expected=0;
  for(const {name,seq,dip} of fixtures){
    const x=new Float32Array(sr*2);
    for(const [a,b,p]of seq){let phase=0;for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
      const t=i/sr-a;phase+=2*Math.PI*440*2**((p-69)/12)/sr;
      const fund=dip&&t>dip[0]&&t<dip[1]?dip[2]:1;
      const env=Math.max(0,Math.min(1,t/.008,(b-i/sr)/.008));
      x[i]=.4*env*(fund*Math.sin(phase)+.2*Math.sin(2*phase)+.04*Math.sin(3*phase));
    }}
    const P=await D.yinPitch(x,sr,128,null,{centered:true,fmin:55,octaveEvidence:true});
    const raw=JSON.stringify([...P.f0]), hints=JSON.stringify([...P.octaveHint]);
    const old=D.segmentNotes(P,{preserve:true,gate:.045}).notes;
    const notes=D.segmentNotes(P,{preserve:true,gate:.045,octaveEvidence:true}).notes;
    const mixed=D.segmentNotes(P,{preserve:true,gate:.045,octaveEvidence:true,vad:.2}).notes;
    assert.equal(JSON.stringify(mixed),JSON.stringify(old),name+' mixed gate unchanged');
    assert.equal(JSON.stringify(notes.map(n=>n.pitch)),JSON.stringify(seq.map(n=>n[2])),name);
    assert.equal(JSON.stringify([...P.f0]),raw,name+' raw F0 unchanged');
    assert.equal(JSON.stringify([...P.octaveHint]),hints,name+' evidence unchanged');
    if(dip)assert.equal(notes.length,1,name+' no false attack');
    const count=ns=>{let next=0,matched=0;for(const [a,b,p] of seq){
      const j=ns.findIndex((n,i)=>i>=next&&n.pitch===p&&Math.abs(n.on-a)<=.06&&Math.abs(n.off-b)<=.06);
      if(j>=0){matched++;next=j+1;}}return matched;};
    assert.equal(count(notes),seq.length,name+' timing');
    expected+=seq.length;matchedBefore+=count(old);matchedAfter+=count(notes);
  }
  console.log('Octave evidence diagnostic notes: '+matchedBefore+'/'+expected+' before, '+matchedAfter+'/'+expected+' after; real octave jumps and silence retained');
})().catch(e=>{console.error(e);process.exitCode=1});

// Stem MIDI: independent diagnostic tones, shared time origin, exact MIDI channels.
(async()=>{
 const c={setTimeout,TextEncoder,TextDecoder,Blob};
 vm.runInNewContext(['dsp.js','score.js','studio_tracks.js'].map(p=>fs.readFileSync(p,'utf8')).join('\n')+'\nglobalThis.stemAPI={StemMidi,Score};',c);
 const {StemMidi:S,Score}=c.stemAPI;
 const model={id:'demucs',downloaded:true,stems:['Vocals','Drums','Bass','Other']};
 assert.equal(S.multiModels({models:[model,{...model,id:'two',stems:['Vocals','Instrumental']},{...model,downloaded:false}]}).length,1);
 const sr=11025,tone=(freqs)=>Float32Array.from({length:sr*2},(_,i)=>i>=sr*.3&&i<sr*1.45?freqs.reduce((v,f)=>v+.14*Math.sin(2*Math.PI*f*i/sr),0):0);
 const bass=await S.pitchNotes(tone([41.2034]),'bass',null,()=>{});
 assert(bass.some(n=>n.pitch===28),JSON.stringify(bass));
 const piano=await S.pitchNotes(tone([261.6256,329.6276]),'piano',null,()=>{});
 assert(piano.some(n=>n.pitch===60)&&piano.some(n=>n.pitch===64),JSON.stringify(piano));
 const drum=await S.pitchNotes(tone([90]),'drums',null,()=>{});
 assert(drum.some(n=>n.pitch===36));
 const midi=Score.toStemMIDI([{label:'Bass',kind:'bass',program:33,notes:[{pitch:28,on:.5,off:1}]},{label:'Drums',kind:'drums',notes:[{pitch:36,on:.5,off:.6}]}],120,2);
 assert.equal(midi[9],1);assert.equal(midi[11],3);
 assert(Buffer.from(midi).includes(Buffer.from([0xc0,33])));
 assert(Buffer.from(midi).includes(Buffer.from([0x99,36])));
 const solo=Score.parseMIDI(Score.toStemMIDI([{label:'Bass',kind:'bass',program:33,notes:[{pitch:28,on:.5,off:1}]}],120,2));
 assert.equal(solo.notes[0].pitch,28);assert.equal(solo.notes[0].q0,1);assert.equal(solo.notes[0].q1,2);
 console.log('PASS batch stem MIDI: model filtering, low E bass, polyphonic diagnostic chord, drum channel, aligned MIDI ticks');
})().catch(e=>{console.error(e);process.exitCode=1});

// Model source fallback: do not make live network calls in regression tests.
// Mock transport and digest at the boundary; check source order, common cache key,
// and integrity rejection (real SHA-256 for tiny data is covered separately).
(async()=>{
 const primary='https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx';
 const mirror='https://huggingface.co/Anjok/model-repo/resolve/main/UVR-MDX-NET-Voc_FT.onnx';
 const expected='534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111';
 const data=new Uint8Array(60000000);let fetched=[],stored=null,valid=true;
 const c={self:{postMessage(){}},performance,Response,setTimeout:f=>{f();},crypto:{subtle:{digest:async()=>valid?Uint8Array.from(Buffer.from(expected,'hex')).buffer:new Uint8Array(32).buffer}},caches:{open:async()=>({match:async()=>stored?.clone(),put:async(k,v)=>{assert.equal(k,primary);stored=v;}})},fetch:async url=>{
   fetched.push(url);if(url===primary)throw Error('Failed to fetch');
   return new Response(data);
 }};
 vm.runInNewContext(fs.readFileSync('sep-worker.js','utf8')+'\nglobalThis.getModelTest=getModel;globalThis.modelValidTest=modelValid;',c);
 assert.equal((await c.getModelTest(primary,67)).byteLength,data.byteLength);
 assert.deepEqual(fetched,[primary,primary,mirror]);assert(stored);
 assert.equal((await c.getModelTest(primary,67)).byteLength,data.byteLength);assert.equal(fetched.length,3);
 assert.equal(await c.modelValidTest(new ArrayBuffer(3)),false);
 valid=false;assert.equal(await c.modelValidTest(data.buffer),false);
 console.log('PASS model fallback, canonical cache key, cached reuse, integrity rejection (mock transport/digest)');
})().catch(e=>{console.error(e);process.exitCode=1});

// Validate the independent 6-row segmentation contract using deterministic
// non-musical samples, including overlap, end-of-file and stereo orientation.
(async()=>{
 const c={self:{},Float32Array};
 vm.runInNewContext(fs.readFileSync('stem-six-worker.js','utf8')+'\nglobalThis.six={chunked,SEG,STRIDE,LABELS};',c);
 const {chunked,SEG,STRIDE,LABELS}=c.six,n=SEG+123,L=new Float32Array(n),R=new Float32Array(n);
 let calls=0;
 for(let i=0;i<n;i++){L[i]=i%23/100;R[i]=-(i%17)/100;}
 const rows=await chunked(L,R,async input=>{
    calls++;const data=new Float32Array(12*SEG);
    for(let k=0;k<6;k++)for(let t=0;t<SEG;t++){data[(k*2)*SEG+t]=input[t]*(k+1);data[(k*2+1)*SEG+t]=input[SEG+t]*(k+1);}
    return {dims:[1,6,2,SEG],data};
 },()=>{});
 assert.equal(calls,2);assert.equal(rows.map(r=>r.label).join(','),LABELS.join(','));
 for(const [i,row] of rows.entries()){
   assert.equal(row.L.length,n);assert.equal(row.R.length,n);
   for(const t of [0,1,STRIDE-1,STRIDE,SEG-1,n-1]){
     assert(Math.abs(row.L[t]-L[t]*(i+1))<1e-6);assert(Math.abs(row.R[t]-R[t]*(i+1))<1e-6);
   }
 }
 await assert.rejects(chunked(L,R,async()=>({dims:[1,2,2,SEG],data:new Float32Array(4*SEG)}),()=>{}),/출력 구조/);
 console.log('PASS six-stem worker: correct row order, overlap, exact length, stereo, invalid tensor rejection (mock inference)');
})().catch(e=>{console.error(e);process.exitCode=1});

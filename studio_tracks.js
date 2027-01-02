/* Editable accompaniment events and versioned, local project files. No network or audio uploads. */
'use strict';
const StudioTracks = (() => {
  const ids = ['piano','epiano','guitar','eguitar','strings','bass','wind','flute','accordion','percussion','drums'];
  const drums = ['kick','snare','hat','rim','floorLow','floorHigh','tom','tomMid','tomHigh','tomTop','crash'];
  const labels = {kick:'킥',snare:'스네어',hat:'하이햇',rim:'림',floorLow:'낮은 플로어 탐',floorHigh:'높은 플로어 탐',tom:'로우 탐',tomMid:'로우 미드 탐',tomHigh:'하이 미드 탐',tomTop:'하이 탐',crash:'크래시 심벌'};
  const label = id => id === 'drums' ? '드럼' : Synth.INSTR[id]?.label || id;
  const assert = (test,msg) => { if (!test) throw new Error(msg || '프로젝트 데이터가 올바르지 않아요.'); };
  const finite = (x,min,max) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
  const integer = (x,min,max) => finite(x,min,max) && Number.isInteger(x);
  const validString = (x,max) => typeof x === 'string' && x.length <= max;
  const clone = x => JSON.parse(JSON.stringify(x));
  const trackIds = A => ids.filter(id => id === 'drums' ? A.drum.length : A.ev.some(e => e.inst === id));
  const start = (A,e) => Math.max(0,(e.t-A.countIn)/A.spq);
  const pitchName = p => ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][p%12]+(Math.floor(p/12)-1);
  function rows(A,id) {
    return (id === 'drums' ? A.drum : A.ev).map((e,index)=>({e,index}))
      .filter(r=>id==='drums'||r.e.inst===id).sort((a,b)=>a.e.t-b.e.t || a.index-b.index);
  }
  function change(A,lengthQ,id,index,action,values={}) {
    assert(ids.includes(id),'악기를 선택해 주세요.');
    const key=id==='drums'?'drum':'ev', old=A[key], list=old.slice();
    if(A.stemAudio?.[id]){
      const stemAudio={...A.stemAudio};
      delete stemAudio[id];
      A={...A,stemAudio};
    }
    if(action!=='add') assert(integer(index,0,old.length-1)&&(key==='drum'||old[index].inst===id),'음표를 다시 선택해 주세요.');
    if(action==='delete'){list.splice(index,1);return {...A,[key]:list};}
    assert(action==='add'||action==='update');
    const {q,d,p,v,k}=values;
    assert(finite(q,0,lengthQ)&&q<lengthQ,'시작 위치는 곡 길이 안에 있어야 해요.');
    assert(integer(v,1,127),'세기는 1~127 사이 정수로 입력해 주세요.');
    let event;
    if(key==='drum'){
      assert(drums.includes(k),'드럼 소리를 선택해 주세요.');
      event={t:A.countIn+q*A.spq,k,v:v/100};
    }else{
      assert(finite(d,1/480,lengthQ)&&q+d<=lengthQ+1e-7,'음길이는 1틱 이상이며 곡 끝을 넘을 수 없어요.');
      assert(integer(p,0,127),'MIDI 음높이는 0~127 사이 정수로 입력해 주세요.');
      event={inst:id,t:A.countIn+q*A.spq,d:d*A.spq,p,v};
    }
    if(action==='add')list.push(event);else list[index]=event;
    return {...A,[key]:list};
  }
  // Map piano-roll drag deltas to score-relative quarter notes and semitones.
  // Keep original offsets in free mode; clamp to valid score boundaries.
  function rollValues(A,lengthQ,e,dq,dp,resize,snap) {
    assert([dq,dp,snap].every(Number.isFinite)&&[0,.25,.5,1].includes(snap));
    const q=start(A,e), d=e.d/A.spq, quant=v=>snap?Math.round(v/snap)*snap:v;
    if(resize)return {q,d:Math.min(lengthQ-q,Math.max(1/480,quant(d+dq))),p:e.p,v:e.v};
    return {q:Math.min(lengthQ-d,Math.max(0,quant(q+dq))),d,p:Math.max(0,Math.min(127,e.p+Math.round(dp))),v:e.v};
  }
  function stem(A,id) {
    assert(ids.includes(id));
    return {...A,ev:id==='drums'?[]:A.ev.filter(e=>e.inst===id),drum:id==='drums'?A.drum:[],clicks:[]};
  }
  // Downsample actual audio into min/max envelopes on a common score-relative
  // timeline. Do not store the rendered PCM in project data or waveform state.
  function wavePeaks(buf,offset,duration,bins=600){
    assert(finite(offset,0,buf.duration)&&finite(duration,0,buf.duration+1e-6)&&integer(bins,16,2048),'파형 범위가 올바르지 않아요.');
    const ch=Array.from({length:buf.numberOfChannels},(_,i)=>buf.getChannelData(i));
    const start=Math.round(offset*buf.sampleRate),count=Math.round(duration*buf.sampleRate),peaks=[];
    for(let k=0;k<bins;k++){
      const a=Math.min(buf.length,start+Math.floor(k*count/bins)),b=Math.min(buf.length,start+Math.ceil((k+1)*count/bins));
      let lo=0,hi=0;
      for(const x of ch)for(let i=a;i<b;i++){const v=x[i];if(Number.isFinite(v)){if(v<lo)lo=v;if(v>hi)hi=v;}}
      peaks.push([lo,hi]);
    }
    return peaks;
  }
  function projectReference(r){
    const allowed={eguitar:['eguitar'],epiano:['epiano'],wind:['wind'],percussion:['percussion'],piano:['piano','epiano'],guitar:['guitar','eguitar'],other:['strings','wind','accordion'],bass:['bass'],drums:['drums']};
    const tracks={},routes={};
    assert(r&&finite(r.duration,.001,360)&&r.tracks&&r.routes&&typeof r.enabled==='boolean'&&typeof r.followChords==='boolean');
    let count=0;
    for(const [key,notes] of Object.entries(r.tracks)){
      assert(Object.hasOwn(allowed,key)&&allowed[key].includes(r.routes[key]));
      assert(Array.isArray(notes)&&notes.length>0&&(count+=notes.length)<=200000);
      routes[key]=r.routes[key];
      tracks[key]=notes.map(n=>{
        assert(n&&finite(n.on,0,r.duration)&&finite(n.off,n.on,r.duration+.001)&&n.off>n.on&&integer(n.pitch,0,127)&&integer(n.velocity,1,127));
        return {on:n.on,off:n.off,pitch:n.pitch,velocity:n.velocity};
      });
    }
    assert(count>0);
    return {duration:r.duration,enabled:r.enabled,followChords:r.followChords,tracks,routes};
  }
  function project(raw) {
    assert(raw && raw.format==='melody-gongbang-project' && raw.version===1,'지원하지 않는 프로젝트 형식이에요.');
    const {score:s,arrangement:a,options:o,mixer:m}=raw;
    assert(validString(raw.title,500)&&validString(raw.lyrics,100000));
    assert(s&&finite(s.bpm,10,1000)&&integer(s.meter,1,32)&&[1,2,4,8,16,32].includes(s.beatType)&&finite(s.lengthQ,1/480,30000)&&integer(s.fifths,-7,7)&&['major','minor'].includes(s.mode));
    assert(Array.isArray(s.notes)&&s.notes.length<=100000&&s.notes.every(n=>finite(n.q0,0,s.lengthQ)&&finite(n.q1,0,s.lengthQ+1e-7)&&n.q1>n.q0&&integer(n.pitch,0,127)&&validString(n.lyric??'',1000)));
    assert(Array.isArray(s.chords)&&s.chords.length<=100000&&s.chords.every(c=>integer(c.root,0,11)&&finite(c.q4,0,s.lengthQ)&&validString(c.q,20)));
    if(s.measureStarts!=null)assert(Array.isArray(s.measureStarts)&&s.measureStarts.length<=100000&&s.measureStarts.every((q,i)=>finite(q,0,s.lengthQ)&&q<s.lengthQ&&(!i?q===0:q>s.measureStarts[i-1])));
    if(s.sections!=null)assert(Array.isArray(s.sections)&&s.sections.length<=10000&&s.sections.every(x=>finite(x.q4,0,s.lengthQ)&&validString(x.label,200)));
    if(s._xml!=null)assert(validString(s._xml,6000000));
    if(s.unroll!=null)assert(Array.isArray(s.unroll.order)&&s.unroll.order.length<=100000&&s.unroll.order.every(r=>Array.isArray(r)&&r.length===2&&r.every(n=>integer(n,1,100000)))&&integer(s.unroll.printedBars,1,100000));
    assert(a&&finite(a.bpm,10,1000)&&finite(a.spq,0.06,6)&&Math.abs(a.spq*a.bpm-60)<1e-6&&finite(a.countIn,0,120)&&finite(a.dur,0.01,1800));
    const end=a.countIn+s.lengthQ*a.spq;
    assert(a.dur>=end&&a.dur-end<=10);
    assert(Array.isArray(a.ev)&&a.ev.length<=200000&&a.ev.every(e=>ids.includes(e.inst)&&e.inst!=='drums'&&finite(e.t,a.countIn,end)&&finite(e.d,0.0000001,1800)&&e.t+e.d<=end+1e-6&&integer(e.p,0,127)&&integer(e.v,1,127)));
    assert(Array.isArray(a.drum)&&a.drum.length<=200000&&a.drum.every(e=>drums.includes(e.k)&&finite(e.t,a.countIn,end)&&finite(e.v??1,0,1.27)));
    assert(Array.isArray(a.clicks)&&a.clicks.length<=1024&&a.clicks.every(e=>['click','clickHi'].includes(e.k)&&finite(e.t,0,a.countIn)&&e.t<a.countIn));
    assert(o&&Object.hasOwn(Synth.STYLES,o.style)&&integer(o.transpose,-6,6)&&finite(o.tempoPct,1,10000)&&['auto','builtin','local'].includes(o.synthMode)&&['none',...ids.filter(i=>i!=='drums')].includes(o.soloInst)&&ids.includes(o.melodyInst)&&o.melodyInst!=='drums');
    assert(Math.abs(a.bpm-s.bpm*o.tempoPct/100)<1e-6);
    assert(integer(o.countInBars,0,4)&&Math.abs(a.countIn-o.countInBars*s.meter*(4/s.beatType)*a.spq)<1e-6);
    const options={style:o.style,transpose:o.transpose,tempoPct:o.tempoPct,synthMode:o.synthMode,soloInst:o.soloInst,melodyInst:o.melodyInst,countInBars:o.countInBars,drums:!!o.drums,melodyGuide:!!o.melodyGuide,adlib:!!o.adlib,instrumentalSolo:!!o.instrumentalSolo,inst:{},vol:{}};
    if(typeof o.sessionPrompt==='string'&&o.sessionPrompt.length<=1200)options.sessionPrompt=o.sessionPrompt;
    for(const id of ids){if(id!=='drums')options.inst[id]=!!o.inst?.[id];const v=o.vol?.[id]??1;assert(finite(v,0,1.5));options.vol[id]=v;}
    assert(m&&Array.isArray(m.tracks)&&m.tracks.length<=ids.length);
    const tracks=m.tracks.map(t=>{
      assert(ids.includes(t.id)&&finite(t.vol,0,1.5)&&finite(t.pan,-1,1)&&['low','mid','high'].every(k=>finite(t[k],-12,12))&&finite(t.rev,0,1)&&finite(t.dly,0,1));
      return {id:t.id,vol:t.vol,pan:t.pan,mute:!!t.mute,solo:!!t.solo,low:t.low,mid:t.mid,high:t.high,rev:t.rev,dly:t.dly};
    });
    assert(new Set(tracks.map(t=>t.id)).size===tracks.length);
    const mixer={tracks,dryMode:!!m.dryMode,masterLimiter:!!m.masterLimiter};
    const ranges={revDecay:[.5,4],revReturn:[0,1],dlyTime:[.05,1],dlyFb:[0,.75],dlyReturn:[0,1],masterLow:[-6,6],masterHigh:[-6,6],masterCompThresh:[-30,0]};
    for(const [k,r] of Object.entries(ranges)){assert(finite(m[k],...r));mixer[k]=m[k];}
    // Keep only the score fields used by the studio; never merge arbitrary project keys into app state.
    const score={title:validString(s.title,500)?s.title:raw.title,bpm:s.bpm,meter:s.meter,beatType:s.beatType,lengthQ:s.lengthQ,fifths:s.fifths,mode:s.mode,
      notes:s.notes.map(n=>({q0:n.q0,q1:n.q1,pitch:n.pitch,lyric:n.lyric||'',...(integer(n.measure,1,100000)?{measure:n.measure}:{}),...(integer(n.pass,1,100000)?{pass:n.pass}:{})})),
      chords:s.chords.map(c=>({q4:c.q4,root:c.root,q:c.q})),
      measureStarts:s.measureStarts?clone(s.measureStarts):undefined,sections:s.sections?clone(s.sections):undefined,_xml:s._xml,
      unroll:s.unroll?{order:clone(s.unroll.order),folded:!!s.unroll.folded,printedBars:s.unroll.printedBars}:undefined};
    const arrangement={bpm:a.bpm,spq:a.spq,countIn:a.countIn,dur:a.dur,ev:a.ev.map(e=>({inst:e.inst,t:e.t,d:e.d,p:e.p,v:e.v,...(e.inst==='piano'&&finite(e.pedalEnd,e.t,end+1e-6)?{pedalEnd:e.pedalEnd}:{}),...(e.lead===true?{lead:true}:{}),...(e.guide===true?{guide:true}:{})})),drum:a.drum.map(e=>({t:e.t,k:e.k,v:e.v??1})),clicks:a.clicks.map(e=>({t:e.t,k:e.k}))};
    return {format:raw.format,version:1,title:raw.title,lyrics:raw.lyrics,score,arrangement,options,mixer,...(raw.reference==null?{}:{reference:projectReference(raw.reference)})};
  }
  function serialize(data){const text=JSON.stringify(project({format:'melody-gongbang-project',version:1,...data}));assert(new TextEncoder().encode(text).length<=20000000,'프로젝트 파일이 20MB를 넘어요.');return text;}
  function parse(text){assert(validString(text,20000000),'프로젝트 파일이 너무 커요.');let raw;try{raw=JSON.parse(text);}catch{throw new Error('JSON 프로젝트 파일을 읽지 못했어요.');}return project(raw);}
  // Store-only ZIP: no extra CDN dependency; CRC and headers are checked in tests.
  // Blob slices keep the checksum pass bounded; this is deliberately not ZIP64.
  const ZIP_LIMIT=512*1024*1024;
  const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  async function zipStore(entries, signal) {
    assert(Array.isArray(entries)&&entries.length>0&&entries.length<=100,'ZIP 파일 수가 올바르지 않아요.');
    const names=new Set(),enc=new TextEncoder(),local=[],central=[];let offset=0,centralSize=0;
    for(const {name,data} of entries){
      assert(typeof name==='string'&&/^[a-zA-Z0-9_./-]+$/.test(name)&&!name.startsWith('/')&&!name.split('/').some(x=>!x||x==='.'||x==='..')&&!names.has(name),'잘못된 ZIP 파일명입니다.');
      names.add(name);
      const blob=new Blob([data]),n=blob.size,key=enc.encode(name);
      assert(key.length<=65535&&offset+n+30+key.length<=ZIP_LIMIT,'ZIP이 512MB를 넘어요. 개별 WAV/MIDI 출력을 사용해 주세요.');
      let crc=0xffffffff;
      for(let start=0;start<n;start+=1024*1024){
        signal?.throwIfAborted();
        const bytes=new Uint8Array(await blob.slice(start,start+1024*1024).arrayBuffer());
        for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
      }
      crc=(crc^0xffffffff)>>>0;
      const h=new ArrayBuffer(30),v=new DataView(h);
      v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);
      v.setUint32(14,crc,true);v.setUint32(18,n,true);v.setUint32(22,n,true);v.setUint16(26,key.length,true);
      local.push(h,key,blob);
      const ch=new ArrayBuffer(46),cv=new DataView(ch);
      cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);
      cv.setUint32(16,crc,true);cv.setUint32(20,n,true);cv.setUint32(24,n,true);cv.setUint16(28,key.length,true);cv.setUint32(42,offset,true);
      central.push(ch,key);centralSize+=46+key.length;offset+=30+key.length+n;
    }
    assert(offset+centralSize+22<=ZIP_LIMIT,'ZIP이 512MB를 넘어요. 개별 WAV/MIDI 출력을 사용해 주세요.');
    const end=new ArrayBuffer(22),v=new DataView(end);
    v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
    return new Blob([...local,...central,end],{type:'application/zip'});
  }
  async function cubasePackage(projectText,render,onProgress=()=>{}) {
    const P=parse(projectText),A=P.arrangement,ids=trackIds(A),sr=44100,n=Math.ceil(A.dur*sr)-Math.round(A.countIn*sr);
    assert(ids.length>0&&n>0,'내보낼 악기 트랙이 없어요.');
    assert(ids.length*(44+n*4)+new TextEncoder().encode(projectText).length<ZIP_LIMIT-1048576,'예상 ZIP이 512MB를 넘어요. 개별 WAV/MIDI 출력을 사용해 주세요.');
    const files=[],manifest={format:'melody-gongbang-cubase-transfer',version:1,title:P.title,bpm:A.bpm,meter:P.score.meter,beatType:P.score.beatType,
      sourceKeyFifths:P.score.fifths,keyFifths:Score.arrangementFifths(P.score.fifths,P.options.transpose),mode:P.score.mode,transpose:P.options.transpose,sampleRate:sr,channels:2,bitDepth:16,
      scoreStartSeconds:0,removedCountInSamples:Math.round(A.countIn*sr),lengthSamples:n,dry:true,tracks:[],
      markers:(P.score.sections||[]).map(s=>({label:s.label,quarter:s.q4,seconds:s.q4*A.spq}))};
    files.push({name:'arrangement.mid',data:Score.toArrangementMIDI(P.score,A,P.options)},{name:'studio.mgproject.json',data:projectText});
    for(let i=0;i<ids.length;i++){
      const id=ids[i],name='audio/'+String(i+1).padStart(2,'0')+'_'+id+'_Dry.wav';
      onProgress(id,i/ids.length);
      const buf=await render(id);
      assert(buf.sampleRate===sr&&buf.length===Math.ceil(A.dur*sr),'악기별 WAV 시간 또는 샘플레이트가 달라서 ZIP을 중단했어요.');
      assert(buf.numberOfChannels>=2,'스테레오 WAV가 필요해요.');
      const wav=Mix.stemWavBlob(buf,A.countIn);
      assert(wav.size===44+n*4,'WAV 파일 길이가 일치하지 않아요.');
      const midi=name.replace('audio/','midi/').replace('_Dry.wav','.mid');
      files.push({name,data:wav},{name:midi,data:Score.toArrangementMIDI(P.score,stem(A,id),{...P.options,melodyGuide:false})});
      manifest.tracks.push({id,label:label(id),file:name,midi,startSample:0,lengthSamples:n});
    }
    const readme=['멜로디공방 · Cubase/DAW 전달용 ZIP','',P.title,
      'Tempo: '+A.bpm+' BPM (quarter note), Meter: '+P.score.meter+'/'+P.score.beatType,
      'WAV: 44.1 kHz stereo 16-bit PCM, Dry, count-in removed. All files start at score time zero.',
      '', '1. ZIP 압축을 풀고 arrangement.mid를 Cubase로 가져옵니다. MIDI 파일의 템포/박자를 확인합니다. 개별 악기만 편집하려면 midi 폴더에서 원하는 트랙을 선택하세요. 기존 프로젝트에 병합할 때는 Ignore Master Track Events on Merge를 끄거나 템포/박자를 직접 맞춥니다.',
      '2. audio 폴더의 WAV 파일을 모두 같은 곡 시작점(1.1.1.0)에 배치합니다. 오디오의 자동 템포 추종을 끄고 원래 길이를 유지합니다. 원래 악기별 MIDI는 편집용입니다.',
      '3. 중복 재생을 피하려면 MIDI 악기 또는 WAV 중 한쪽을 뮤트합니다.',
      '4. studio.mgproject.json은 멜로디공방 ④에서 다시 불러올 수 있습니다. track-map.json은 트랙·마커 안내입니다.',
      'Dry WAV는 믹서 EQ/팬/센드/마스터링을 적용하지 않습니다. 별도 녹음과 원곡 오디오는 포함하지 않습니다.',
      '이 ZIP은 Cubase .cpr 프로젝트가 아닙니다. 실제 Cubase 12에서의 가져오기 및 재생은 별도로 확인해야 합니다.'].join('\r\n');
    files.push({name:'track-map.json',data:JSON.stringify(manifest,null,2)},{name:'README.txt',data:readme});
    onProgress('zip',1);
    return zipStore(files);
  }
  // The DOM controller edits the arrangement only. Source score and lyrics are read-only here.
  function mount(root,{get,onChange}) {
    const $=id=>root.querySelector('#'+id), select=$('teTrack'), source=$('teList'), msg=$('teStatus');
    let id='piano', index=null, page=0, past=[], future=[], busy=false, rollPage=0, rollFocus=true;
    const RQ=8,PX=64,ROW=18,LEFT=58,TOP=26;
    const board=$('teRollBoard'),scroll=$('teRollScroll');
    for(const k of ids){const o=document.createElement('option');o.value=k;o.textContent=label(k);select.append(o);}
    for(const k of drums){const o=document.createElement('option');o.value=k;o.textContent=labels[k];$('teDrum').append(o);}
    function fields(row){
      index=row?.index??null; const A=get()?.A, e=row?.e;
      $('teQ').value=e?String(start(A,e)):'0';
      $('teD').value=e&&id!=='drums'?String(e.d/A.spq):'0.25';
      $('teP').value=e&&id!=='drums'?e.p:60;
      $('teV').value=e?(id==='drums'?Math.max(1,Math.min(127,Math.round((e.v??1)*100))):e.v):90;
      $('teDrum').value=e&&id==='drums'?e.k:'kick';
      $('teUpdate').disabled=busy||!row;
      $('teDelete').disabled=busy||!row;
    }
    function refresh(keep=false){
      const S=get(), A=S?.A; root.hidden=!A;
      if(!A)return;
      select.value=id;
      const rs=rows(A,id), max=Math.max(0,Math.ceil(rs.length/40)-1);page=Math.min(page,max);
      $('tePitchLabel').hidden=id==='drums';$('teDurLabel').hidden=id==='drums';$('teDrumLabel').hidden=id!=='drums';
      const current=keep?rs.find(r=>r.index===index):null;
      source.replaceChildren();
      rs.slice(page*40,page*40+40).forEach(r=>{
        const e=r.e,b=document.createElement('button');b.type='button';b.className='te-event'+(current===r?' selected':'');b.dataset.index=r.index;
        b.textContent=start(A,e).toFixed(3)+'박 · '+(id==='drums'?labels[e.k]:pitchName(e.p)+' ('+e.p+')')+' · 세기 '+(id==='drums'?Math.round((e.v??1)*100):e.v);
        b.disabled=busy;b.onclick=()=>{fields(r);source.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));if(id!=='drums'){rollPage=Math.floor(start(A,r.e)/RQ);rollFocus=true;drawRoll();}};source.append(b);
      });
      $('tePage').textContent=(page+1)+' / '+(max+1)+' · '+rs.length+'개';
      $('tePrev').disabled=busy||page===0;$('teNext').disabled=busy||page===max;
      $('teUndo').disabled=busy||!past.length;$('teRedo').disabled=busy||!future.length;
      select.disabled=busy;$('teAdd').disabled=busy;$('teRender').disabled=busy;
      ['teQ','teD','teP','teV','teDrum'].forEach(k=>$(k).disabled=busy);
      fields(current);
      drawRoll();
    }
    function drawRoll(){
      const S=get(),A=S?.A,panel=$('teRollPanel');
      panel.hidden=!A||id==='drums';
      if(panel.hidden)return;
      const max=Math.max(0,Math.ceil(S.sc.lengthQ/RQ)-1);
      rollPage=Math.max(0,Math.min(max,rollPage));
      const first=rollPage*RQ,last=Math.min(first+RQ,S.sc.lengthQ);
      $('teRollPosition').textContent=first.toFixed(0)+' – '+last.toFixed(2)+' 박';
      $('teRollPrev').disabled=busy||rollPage===0;$('teRollNext').disabled=busy||rollPage===max;
      $('teRollSnap').disabled=busy;
      board.replaceChildren();
      const frag=document.createDocumentFragment(),header=document.createElement('div');
      header.className='studio-roll-header';
      for(let k=0;k<=RQ;k++){
        const l=document.createElement('span');l.style.left=LEFT+k*PX+'px';l.textContent=first+k;header.append(l);
      }
      frag.append(header);
      for(let p=127;p>=0;p--){
        const row=document.createElement('div');row.className='studio-roll-row '+([1,3,6,8,10].includes(p%12)?'dark':'light')+(p%12===0?' octave':'');
        row.style.top=TOP+(127-p)*ROW+'px';const text=document.createElement('span');text.textContent=pitchName(p);row.append(text);frag.append(row);
      }
      for(let k=0;k<=RQ*4;k++){
        const l=document.createElement('div');l.className='studio-roll-line'+(k%4===0?' beat':'');
        l.style.left=LEFT+k*PX/4+'px';frag.append(l);
      }
      const rs=rows(A,id),visible=rs.filter(r=>start(A,r.e)<last && start(A,r.e)+r.e.d/A.spq>first);
      for(const r of visible){
        const e=r.e,q=start(A,e),d=e.d/A.spq,b=document.createElement('button');
        const x=LEFT+(Math.max(first,q)-first)*PX,w=(Math.min(last,q+d)-Math.max(first,q))*PX;
        b.type='button';b.className='studio-roll-note'+(index===r.index?' selected':'');b.dataset.index=r.index;
        b.style.left=x+'px';b.style.top=TOP+(127-e.p)*ROW+1+'px';b.style.width=Math.max(3,w)+'px';
        b.textContent=pitchName(e.p);b.title=pitchName(e.p)+' · '+q.toFixed(3)+'박 / '+d.toFixed(3)+'박';b.setAttribute('aria-label',b.title);
        b.disabled=busy;
        if(q+d<=last+1e-7&&w>=10){const h=document.createElement('span');h.className='studio-roll-handle';h.title='길이 조절';b.append(h);}
        const selectRow=()=>{page=Math.floor(rs.findIndex(x=>x.index===r.index)/40);index=r.index;refresh(true);};
        b.onclick=event=>{if(event.detail===0)selectRow();}; // keyboard activation
        b.onpointerdown=event=>{
          if(busy||event.button!==0)return;
          event.preventDefault();b.setPointerCapture(event.pointerId);
          fields(r);source.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',Number(x.dataset.index)===r.index));
          board.querySelectorAll('.studio-roll-note').forEach(x=>x.classList.toggle('selected',x===b));
          const x0=event.clientX,y0=event.clientY,resize=event.target.classList.contains('studio-roll-handle');
          let moving=false,value;
          b.classList.add('dragging');
          b.onpointermove=event=>{
            const dx=event.clientX-x0,dy=event.clientY-y0;
            if(!moving&&Math.hypot(dx,dy)<4)return;
            moving=true;value=rollValues(A,S.sc.lengthQ,e,dx/PX,-dy/ROW,resize,+$('teRollSnap').value);
            if(resize)b.style.width=Math.max(3,(Math.min(last,value.q+value.d)-Math.max(first,value.q))*PX)+'px';
            else b.style.transform='translate('+((value.q-q)*PX)+'px,'+((e.p-value.p)*ROW)+'px)';
          };
          const finish=commit=>{
            b.onpointermove=b.onpointerup=b.onpointercancel=null;b.classList.remove('dragging');
            if(commit&&moving&&value){
              try{
                const current=get();assert(current?.A===A,'반주가 바뀌었어요. 다시 선택해 주세요.');
                rollPage=Math.floor(value.q/RQ);rollFocus=true;
                commitEdit(change(A,S.sc.lengthQ,id,r.index,'update',value),'피아노롤 편집 완료');
              }catch(e){msg.textContent=e.message;drawRoll();}
            }else if(commit)selectRow();else drawRoll();
          };
          b.onpointerup=()=>finish(true);b.onpointercancel=()=>finish(false);
        };
        frag.append(b);
      }
      board.append(frag);
      if(rollFocus){
        const selected=visible.find(r=>r.index===index),p=selected?.e.p??visible[Math.floor(visible.length/2)]?.e.p??60;
        scroll.scrollTop=Math.max(0,TOP+(127-p)*ROW-scroll.clientHeight/2);rollFocus=false;
      }
    }
    function commitEdit(next,message){
      const old=get().A;onChange(next);past.push(old);if(past.length>20)past.shift();future=[];index=null;refresh();
      msg.textContent=message+'. MIDI/WAV 저장 또는 편집 반주 다시 만들기를 선택하세요.';
    }
    $('teRollPrev').onclick=()=>{rollPage--;rollFocus=true;drawRoll();};
    $('teRollNext').onclick=()=>{rollPage++;rollFocus=true;drawRoll();};
    // Each history entry is an immutable arrangement reference; no source-score edits.
    function apply(action){
      try{
        const S=get();assert(S?.A&&!busy,'먼저 반주를 만들어 주세요.');
        const old=S.A;
        const input=k=>$(k).value.trim()===''?NaN:Number($(k).value);
        const next=change(old,S.sc.lengthQ,id,index,action,{q:input('teQ'),d:input('teD'),p:input('teP'),v:input('teV'),k:$('teDrum').value});
        commitEdit(next,'반주 트랙 편집 완료');
      }catch(e){msg.textContent=e.message;}
    }
    function history(from,to){try{if(!from.length||busy)return;const old=get().A,next=from[from.length-1];onChange(next);from.pop();to.push(old);index=null;refresh();msg.textContent='편집 이력을 적용했어요.';}catch(e){msg.textContent=e.message;}}
    select.onchange=()=>{id=select.value;page=0;rollPage=0;rollFocus=true;refresh();};$('tePrev').onclick=()=>{page--;refresh();};$('teNext').onclick=()=>{page++;refresh();};
    $('teAdd').onclick=()=>apply('add');$('teUpdate').onclick=()=>apply('update');$('teDelete').onclick=()=>apply('delete');
    $('teUndo').onclick=()=>history(past,future);$('teRedo').onclick=()=>history(future,past);
    return {reset(){past=[];future=[];page=0;rollPage=0;rollFocus=true;index=null;id=trackIds(get()?.A||{ev:[],drum:[]})[0]||'piano';msg.textContent='';refresh();},refresh,setBusy(v){busy=v;refresh(true);}};
  }
  return {ids,drums,trackIds,rows,change,rollValues,stem,wavePeaks,serialize,parse,zipStore,cubasePackage,mount};
})();

/* Local source separation / batch detected MIDI. No music upload to remote hosts. */
'use strict';
const StemMidi=(()=>{
  const SR=11025, maxBytes=100*1024*1024, maxTime=1800;
  const info={
    vocals:['Vocals',54,'mono'],bass:['Bass',32,'mono'],drums:['Drums',0,'drums'],
    guitar:['Guitar',24,'poly'],piano:['Piano',0,'poly'],strings:['Strings',48,'poly'],
    wind:['Wind',65,'poly'],other:['Other (mixed)',0,'poly'],instrumental:['Instrumental (mixed)',0,'poly']
  };
  function kind(label){
    const s=String(label).toLowerCase().replace(/[^a-z0-9가-힣]/g,'');
    if(/novocals?|withoutvocals?|보컬제거|보컬없음|무보컬/.test(s))return 'instrumental';
    if(/vocals?|보컬/.test(s))return 'vocals';
    if(s.includes('bass')||s.includes('베이스'))return 'bass';
    if(s.includes('drum')||s.includes('드럼'))return 'drums';
    if(s.includes('guitar')||s.includes('기타'))return 'guitar';
    if(s.includes('piano')||s.includes('keyboard')||/피아노|건반|키보드|keys/.test(s))return 'piano';
    if(s.includes('string')||s.includes('현악'))return 'strings';
    if(s.includes('wind')||/flute|관악|플루트|색소폰/.test(s))return 'wind';
    if(/instrumental|accompaniment|novocals|반주/.test(s))return 'instrumental';
    return 'other';
  }
  const norm=s=>String(s).toLowerCase().replace(/[^a-z0-9가-힣]/g,'');
  const check=signal=>signal?.throwIfAborted();
  function mono(buf){
    if(!buf||!Number.isFinite(buf.duration)||buf.duration<=0||buf.duration>maxTime)throw Error('30분 이하의 음원만 지원합니다.');
    const l=buf.getChannelData(0),r=buf.numberOfChannels>1?buf.getChannelData(1):l;
    const n=Math.ceil(buf.duration*SR),x=new Float32Array(n),step=buf.sampleRate/SR;
    // Average source samples over each downsampling interval; retain source time zero.
    for(let i=0;i<n;i++){const a=Math.floor(i*step),b=Math.min(l.length,Math.max(a+1,Math.floor((i+1)*step)));let sum=0;
      for(let j=a;j<b;j++)sum+=(l[j]+r[j])*.5;x[i]=b>a?sum/(b-a):0;
    } return x;
  }
  function estimateBpm(x){
    const hop=256,n=Math.ceil(x.length/hop),env=new Float32Array(n);let last=0;
    for(let i=0;i<n;i++){let e=0;const a=i*hop,b=Math.min(x.length,a+hop);for(let j=a;j<b;j++)e+=x[j]*x[j];e=Math.sqrt(e/Math.max(1,b-a));env[i]=Math.max(0,e-last);last=e;}
    return Math.round(DSP.tempoFine(env,SR/hop).bpm*10)/10;
  }
  // Work on copies and retain original onsets, including swing and pickups.
  function cleanMidi(notes,kindName,bpm){
    const beat=60/bpm, mono=info[kindName]?.[2]==='mono', drums=kindName==='drums';
    const brief=Math.min(beat*.22,kindName==='strings' ? .16 : kindName==='guitar' ? .105 : .125);
    const sorted=notes.map(n=>({...n})).sort((a,b)=>a.on-b.on||a.pitch-b.pitch);
    // One polyphonic analysis hop is 512 samples. Check both sides of each
    // attack so a softer chord tone is independent of pitch sorting.
    const attackWindow=Math.min(512/SR+1e-6,beat*.12);
    const nearbyPitch=(n,other)=>other&&other.pitch!==n.pitch&&Math.abs(other.on-n.on)<=attackWindow;
    const out=[],last=new Map(),active=new Map();
    for(let i=0;i<sorted.length;i++){
      const n=sorted[i],dur=n.off-n.on,prev=out[out.length-1],next=sorted[i+1];
      const v=n.velocity??85,same=last.get(n.pitch);
      const chordAttack=!mono&&!drums&&(nearbyPitch(n,sorted[i-1])||nearbyPitch(n,next));
      if(drums){
        if(same&&n.on-same.on<Math.min(.036,beat*.1)&&v<(same.velocity??85)*.65)continue;
      }else if(mono){
        if(prev&&next&&prev.pitch===next.pitch&&[1,12].includes(Math.abs(n.pitch-prev.pitch))&&
           dur<Math.min(.068,beat*.15)&&prev.off-prev.on>dur*1.5&&next.off-next.on>dur*1.5&&
           n.on-prev.off<.022&&next.on-n.off<.022){
          prev.off=Math.max(prev.off,next.off);i++;continue;
        }
        if(dur<Math.min(.028,beat*.07))continue;
      }else{
        for(const [key,a] of active)if(a.off<=n.on)active.delete(key);
        // A pair of quiet partials can trigger each other's chord protection.
        // Only suppress an isolated pair fully inside the same sustained root.
        if((kindName==='guitar'||kindName==='piano')&&dur<=brief&&v<=73&&next&&
           next.on===n.on&&next.off===n.off&&next.velocity<=73&&
           !nearbyPitch(n,sorted[i-1])&&!nearbyPitch(next,sorted[i+2])&&
           (same?.off??-Infinity)<n.on-beat&&(last.get(next.pitch)?.off??-Infinity)<n.on-beat){
          const root=active.get(n.pitch-19);
          if(next.pitch===n.pitch+5&&root?.velocity>=100&&
             root.on+brief<n.on&&root.off>n.off+brief){
            i++;continue;
          }
        }
        if(!chordAttack&&dur<=brief&&v<=73&&Array.from(active.values()).some(a=>
          a.velocity>=92&&a.off>=n.off-.012&&a.off-a.on>=dur*1.5))continue;
      }
      if(!drums&&same&&(!mono||same===prev)&&n.on-same.off<Math.min(.055,beat*.12)&&
         (n.on<=same.off-.001||(!chordAttack&&dur<=brief&&v<(same.velocity??85)-12))){
        same.off=Math.max(same.off,n.off);continue;
      }
      out.push(n);last.set(n.pitch,n);active.set(n.pitch,n);
    }
    return out;
  }
  function midiChanges(raw,cleaned,notes){
    let adjusted=0;
    for(let i=0;i<notes.length;i++){
      const a=cleaned[i],b=notes[i];
      if(Math.abs(a.on-b.on)>1e-7||Math.abs(a.off-b.off)>1e-7)adjusted++;
    }
    return {rawCount:raw.length,count:notes.length,adjusted};
  }
  function tidyTiming(notes,kind,bpm,duration){
    if(kind==='drums'||kind==='vocals'||!Number.isFinite(duration)||!(bpm>0))return notes;
    const step=15/bpm,limit=Math.min(.012,step*.08);
    const snap=t=>{
      const grid=Math.round(t/step)*step;
      return grid<=duration&&Math.abs(grid-t)<=limit?grid:t;
    };
    // Keep strums, short articulations and close re-attacks intact.
    const keep=new Set();
    notes.forEach((n,i)=>{
      if(n.off-n.on<.08)keep.add(n.on);
      const prev=notes[i-1];
      if(prev&&n.on!==prev.on&&n.on-prev.on<.05){keep.add(n.on);keep.add(prev.on);}
    });
    const out=notes.map(n=>keep.has(n.on)?{...n}:{...n,on:snap(n.on),off:snap(n.off)});
    const last=new Map();
    out.forEach((n,i)=>{
      const key=kind==='bass'?'bass':n.pitch,j=last.get(key);
      if(j!=null&&notes[j].off<=notes[i].on&&out[j].off>n.on)out[j].off=n.on;
      last.set(key,i);
    });
    return out;
  }
  async function pitchNotes(x,kindName,signal,onp){
    if(info[kindName]?.[2]==='mono'){
      const P=await DSP.yinPitch(x,SR,128,f=>{check(signal);onp(f);},{centered:true,fmin:kindName==='bass'?29:55,fmax:kindName==='bass'?450:1000,octaveEvidence:true});
      return DSP.segmentNotes(P,{preserve:true,gate:.045,recoverQuiet:true,octaveEvidence:true,minPitchHz:kindName==='bass'?29:55}).notes;
    }
    const drums=kindName==='drums',N=drums?1024:4096,hop=drums?256:512,n=Math.ceil(x.length/hop);
    const re=new Float64Array(N),im=new Float64Array(N),win=Float32Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
    const mag=new Float64Array(N/2),active=new Map(),notes=[];let past=[0,0,0,0],avg=[0,0,0,0],last=[-1,-1,-1,-1];
    const duration=x.length/SR;
    const close=(p,v,end)=>{if(v.frames>=2&&end>v.on)notes.push({on:v.on,off:end,pitch:p,velocity:Math.round(60+Math.min(50,v.level*50))});};
    for(let f=0;f<n;f++){
      if((f&15)===0){check(signal);onp(f/n);await DSP.sleep0();}
      const center=f*hop;for(let i=0;i<N;i++){re[i]=(x[center+i-N/2]||0)*win[i];im[i]=0;}
      DSP.fft(re,im);let peak=0;
      for(let i=1;i<mag.length;i++){mag[i]=Math.hypot(re[i],im[i])*2/N;peak=Math.max(peak,mag[i]);}
      const time=Math.max(0,(center-hop/2)/SR);
      if(drums){
        // Separate transient bands, then distinguish long cymbal tails from short hats.
        const e=[0,0,0,0];
        for(let i=1;i<mag.length;i++){
          const hz=i*SR/N,k=hz<105?0:hz<300?1:hz<2200?2:3;
          e[k]+=mag[i]*mag[i];
        }
        const levels=e.map(Math.sqrt), rise=levels.map((v,k)=>Math.max(0,v-past[k]));
        const strongest=Math.max(...rise);
        const falling=levels.reduce((a,v,k)=>a+v*v-past[k]*past[k],0)<0;
        for(let k=0;k<4;k++){
          const d=rise[k];avg[k]=avg[k]*.96+d*.04;past[k]=levels[k];
          if(falling||d<Math.max(.006,avg[k]*3.5,strongest*.18,Math.max(...levels)*.15)||time-last[k]<.075)continue;
          if(k===1&&(rise[0]>d*2.3||rise[2]>d*.6))continue;
          if(k===0&&rise[1]>d*1.5)continue;
          if(k===2&&rise[1]>d*2)continue;
          let pitch=[36,45,38,42][k];
          let on=Math.min(duration,(center+hop/2)/SR);
          if(k===3){
            // Locate the high-frequency attack within the analysis window.
            const energy=start=>{
              let sum=0;
              for(let u=Math.max(2,start);u<Math.min(x.length,start+96);u++)
                sum+=(x[u]-2*x[u-1]+x[u-2])**2;
              return sum;
            };
            let best=0,at=center;
            for(let u=Math.max(0,center-192);u<center+448&&u<x.length;u+=16){
              const rise=energy(u)-energy(u-96);
              if(rise>best){best=rise;at=u;}
            }
            on=at/SR;
            // Require a continuous tail. A gap before the next hat is not sustain.
            const attack=energy(at);
            let sustained=attack>0&&at+1920<=x.length;
            for(let u=at+384;sustained&&u<=at+1824;u+=96)
              if(energy(u)<attack*.065)sustained=false;
            if(sustained)pitch=49;
          }
          const off=Math.min(duration,on+.07);
          if(off>on)notes.push({on,off,pitch,velocity:Math.round(Math.min(120,50+600*d))});
          last[k]=time;
        }continue;
      }
      const peaks=[];
      if(peak>.0013)for(let i=Math.ceil(65*N/SR);i<Math.min(mag.length-1,Math.floor(2200*N/SR));i++){
        if(mag[i]<Math.max(.001,peak*.095)||mag[i]<=mag[i-1]||mag[i]<mag[i+1])continue;
        const a=Math.log(mag[i-1]+1e-12),b=Math.log(mag[i]+1e-12),c=Math.log(mag[i+1]+1e-12),den=a-2*b+c;
        const hz=(i+(den?.5*(a-c)/den:0))*SR/N,p=Math.round(69+12*Math.log2(hz/440));
        if(p>=36&&p<=96)peaks.push({hz,p,m:mag[i]});
      }
      // Eliminate likely upper harmonics of already audible lower peaks.
      // This is deliberately an estimate; overlapping harmonics can hide chords.
      const chosen=[];
      for(const q of peaks){
        if(chosen.some(z=>{const h=Math.round(q.hz/z.hz);return h>=2&&h<=8&&Math.abs(q.hz/z.hz-h)<.045*h&&q.m<z.m*1.5;}))continue;
        chosen.push(q);
      }
      const selected=new Map(chosen.sort((a,b)=>b.m-a.m).slice(0,6).map(q=>[q.p,q.m/Math.max(.001,peak)]));
      for(const [p,v] of active)if(!selected.has(p)){close(p,v,time);active.delete(p);}
      for(const [p,level] of selected){
        const v=active.get(p);
        const strength=level*peak;
        // Confirm an attack in the waveform after a dip in this specific pitch.
        if(v&&v.frames>=5&&v.low<v.high*.45&&strength>v.low*1.55&&
           (kindName==='piano'||kindName==='guitar')){
          let best=6,attack=-1;
          for(let j=center-hop/2;j<center+hop&&j+192<x.length;j+=48){
            let before=0,after=0;
            for(let k=0;k<192;k++){before+=x[j-k-1]**2;after+=x[j+k]**2;}
            const ratio=after/(before+.0001);
            if(after>.008&&ratio>best){best=ratio;attack=j;}
          }
          if(attack>=0){
            const onset=attack/SR;
            close(p,v,onset);
            active.set(p,{on:onset,frames:1,level,high:strength,low:strength});
            continue;
          }
        }
        if(!v)active.set(p,{on:time,frames:1,level,high:strength,low:strength});
        else{
          v.frames++;v.level=Math.max(v.level,level);
          if(strength>=v.high)v.high=v.low=strength;
          else v.low=Math.min(v.low,strength);
        }
      }
    }
    for(const [p,v]of active)close(p,v,duration);
    if(drums){
      // A descending kick can cross both onset bands. Keep a simultaneous tom
      // when its mid-bass energy persists after the initial strike.
      const kicks=notes.filter(n=>n.pitch===36);
      let j=0;
      for(const tom of notes){
        if(tom.pitch!==45)continue;
        while(j<kicks.length&&kicks[j].on<tom.on-.001)j++;
        if(!kicks[j]||kicks[j].on-tom.on>.05)continue;
        const start=Math.round((tom.on+.04)*SR);
        if(start+N>x.length)continue;
        for(let i=0;i<N;i++){re[i]=x[start+i]*win[i];im[i]=0;}
        DSP.fft(re,im);
        let low=0,mid=0;
        for(let i=3;i<=27;i++){
          const power=re[i]**2+im[i]**2;
          if(i<=10)low+=power;else mid+=power;
        }
        if(low>mid*25&&low>1)tom.kickTail=true;
      }
    }
    onp(1);return notes.filter(n=>!n.kickTail).sort((a,b)=>a.on-b.on||a.pitch-b.pitch);
  }
  // API accepts installed multi-instrument models only; no forced download.
  function drumId(label){
    const key=norm(label);
    return [['Kick','kick|kickdrum|bassdrum|킥|킥드럼'],['Snare','snare|snaredrum|스네어'],['HiHat','hihat|hihats|hh|하이햇'],['Toms','tom|toms|tomtom|tomtoms|탐|탐탐'],['Cymbals','cymbal|cymbals|심벌|심벌즈']].find(([,aliases])=>aliases.split('|').includes(key))?.[0];
  }
  function kitModels(data){
    if(!Array.isArray(data?.models))throw Error('Applio 모델 목록 형식 오류');
    return data.models.filter(m=>m?.downloaded===true&&typeof m.id==='string'&&m.id.trim()&&m.id.length<=256&&
      Array.isArray(m.stems)&&m.stems.length===5&&m.stems.every(s=>typeof s==='string'&&drumId(s))&&new Set(m.stems.map(drumId)).size===5);
  }
  function multiModels(data){
    if(!Array.isArray(data?.models))throw Error('Applio 모델 목록 형식 오류');
    return data.models.filter(m=>m?.downloaded===true&&typeof m.id==='string'&&m.id.length<=256&&Array.isArray(m.stems)&&m.stems.length>=3&&m.stems.length<=12&&!m.stems.every(drumId)&&m.stems.every(s=>typeof s==='string'&&s.trim())&&new Set(m.stems.map(norm)).size===m.stems.length&&m.stems.some(s=>['bass','drums','guitar','piano','strings','wind'].includes(kind(s))));
  }
  async function localCall(port,path,signal,body){
    if(location.origin!=='http://127.0.0.1:8765'||!Number.isInteger(port)||port<1024||port>65535||[8001,8765].includes(port))throw Error('PC 로컬 포트를 확인하세요.');
    const r=await fetch('/voice-api/'+path,{method:body?'POST':'GET',body,headers:{'X-Melody-Voice':'1','X-Applio-Port':String(port),'X-Melody-Use-Saved':'1'},cache:'no-store',redirect:'error',signal});
    if(!r.ok)throw Error(r.status===401?'Applio 키가 없습니다. 목소리 대체에서 새 키를 연결하고 PC에 저장하세요.':'Applio 연결 또는 작업 오류 (HTTP '+r.status+')');
    return r;
  }
  async function localSeparate(file,port,model,signal,status){
    const fd=new FormData();fd.append('audio',file,file.name||'source.wav');fd.append('model',model.id);fd.append('outputFormat','WAV');fd.append('singleStem','all');fd.append('device','cpu');
    const {jobId}=await (await localCall(port,'separate',signal,fd)).json();
    if(typeof jobId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(jobId))throw Error('작업 ID 오류');
    let result;
    for(let i=0;i<600;i++){
      check(signal);const {job}=await (await localCall(port,'jobs/'+jobId,signal)).json();
      if(job?.status==='done'){result=job.result;break;}
      if(!job||['error','cancelled','canceled','failed'].includes(job.status))throw Error('Applio 스템 분리 실패. 작업 기록을 확인하세요.');
      status('분리 진행 중 · '+job.status+' · '+jobId);await new Promise(r=>setTimeout(r,3000));
    }
    if(!Array.isArray(result?.stems)||result.stems.length<3)throw Error('다중 스템 분리 결과가 없습니다.');
    const {artifacts}=await (await localCall(port,'jobs/'+jobId+'/artifacts',signal)).json();
    if(!Array.isArray(artifacts))throw Error('결과 목록 오류');
    const out=[],used=new Set();
    for(const label of model.stems){
      check(signal);const matches=result.stems.filter(s=>norm(s.label)===norm(label)&&typeof s.file==='string');
      if(matches.length!==1)throw Error(label+' 스템을 확인할 수 없습니다.');
      const name=matches[0].file.split(/[\\/]/).pop(),prefix='/v1/jobs/'+jobId+'/artifacts/';
      const av=artifacts.filter(a=>a.name===name&&typeof a.url==='string'&&a.url.startsWith(prefix)&&/^[0-9]{1,3}$/.test(a.url.slice(prefix.length)));
      if(av.length!==1||used.has(av[0].url))throw Error('스템 결과 경로 오류');used.add(av[0].url);
      const blob=await (await localCall(port,'jobs/'+jobId+'/artifacts/'+av[0].url.slice(prefix.length),signal)).blob();
      if(blob.size<44||blob.size>maxBytes)throw Error('분리 파일 크기 오류');
      out.push({label,kind:kind(label),blob});
    }return out;
  }
  const SIX_URL='https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx';
  const SIX_SHA='7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869';
  const SIX_LABELS=['Drums','Bass','Other','Vocals','Guitar','Piano'];
  async function installSix(file){
    if(!file||file.size<130000000||file.size>145000000)throw Error('약 136MB의 htdemucs_6s_fp16weights.onnx 파일을 선택하세요.');
    const bytes=await file.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==SIX_SHA)throw Error('6스템 모델 무결성 확인 실패');
    const cache=await caches.open('melody-gongbang-models-v1');await cache.put(SIX_URL,new Response(bytes));return true;
  }
  function firstSixWindow(buf){
    const length=Math.min(343980,buf.length);
    return {length,sampleRate:buf.sampleRate,duration:length/buf.sampleRate,
      numberOfChannels:buf.numberOfChannels,getChannelData:i=>buf.getChannelData(i).subarray(0,length)};
  }
  async function sixSeparate(buf,signal,notify){
    try{return await runSix(buf,signal,notify,false);}
    catch(e){
      check(signal);
      if(!e.retry)throw e;
      // An aborted WASM runtime cannot be reused. Start in a fresh worker.
      notify('6스템 호환 모드로 한 번 더 시도합니다',.35);
      try{return await runSix(buf,signal,notify,true);}
      catch(second){
        check(signal);
        throw Error('기본 모드 · '+e.message+' / 재시도 · '+second.message);
      }
    }
  }
  function runSix(buf,signal,notify,safe){
    if(buf.sampleRate!==44100||!buf.length||buf.duration>360)throw Error('웹 6스템은 6분 이하 음원을 지원합니다.');
    check(signal);
    const w=new Worker('stem-six-worker.js?v=20270102pcm1',{type:'module'});
    return new Promise((resolve,reject)=>{
      const close=()=>{signal.removeEventListener('abort',abort);w.terminate();};
      const fail=e=>{close();reject(e);},abort=()=>fail(Error('중단됨'));
      signal.addEventListener('abort',abort,{once:true});
      w.onerror=()=>fail(Object.assign(Error('6스템 처리 오류 (브라우저 메모리 또는 모델 연결을 확인하세요)'),{retry:!safe}));
      w.onmessageerror=()=>fail(Error('6스템 작업자 데이터 오류'));
      w.onmessage=e=>{
        const m=e.data;
        if(m.type==='progress'){notify(m.text,m.fraction);return;}
        if(m.type==='error'){
          const msg=m.stage&&m.stage!=='모델 읽기'?'6스템 '+m.stage+' 실패'+(safe?' (호환 모드)':'')+' · '+m.message:m.message;
          fail(Object.assign(Error(msg),{retry:m.retry===true}));return;
        }
        if(m.type==='done')try{
          if(m.rows?.length===6&&m.rows.every((r,i)=>r.label===SIX_LABELS[i]&&r.blob instanceof Blob&&r.blob.type==='audio/wav'&&r.blob.size===44+4*buf.length)){
            close();resolve(m.rows.map(r=>({...r,kind:kind(r.label)})));return;
          }
          if(m.rows?.length!==6||m.rows.some((r,i)=>r.label!==SIX_LABELS[i]||!(r.L instanceof Float32Array)||!(r.R instanceof Float32Array)||r.L.length!==buf.length||r.R.length!==buf.length))throw Error('6스템 결과 구조 오류');
          const stems=m.rows.map(r=>({label:r.label,kind:kind(r.label),blob:Mix.wavBlob([r.L,r.R],44100)}));close();resolve(stems);
        }catch(e){fail(e);}
      };
      try{const L=new Float32Array(buf.getChannelData(0)),R=new Float32Array(buf.getChannelData(buf.numberOfChannels>1?1:0));w.postMessage({type:'separate',L,R,safe,wav:true},[L.buffer,R.buffer]);}catch(e){fail(e);}
    });
  }
  function mount(host,pc=false){
    if(!host)return;
    if(!pc&&location.origin==='null'){host.hidden=true;return;}
    host.innerHTML='<summary><b>스템 분리 → 악기별 MIDI 일괄 변환</b></summary><div class="stem-midi-body"><p>곡을 분리한 뒤 각 스템을 MIDI로 변환합니다. 악기별 MIDI와 합친 MIDI를 ZIP으로 저장할 수 있습니다.</p><div class="row stem-step-nav" aria-label="스템 작업 단계"><button type="button" data-show="split" aria-pressed="true">음원 분리</button><button type="button" data-show="drum">드럼 전용</button><button type="button" data-show="midi">악기별 MIDI</button><button type="button" data-show="result">결과 · 저장</button></div><section data-step="split">'+
      '<label>전체 음원 (선택)<input data-source type="file" accept="audio/*,.wav,.mp3,.m4a,.flac"></label>'+
      (pc?'<p>파일을 선택하지 않으면 현재 보관함의 선택곡을 사용합니다.</p><div class="row"><label>Applio 포트<input data-port type="number" min="1024" max="65535" value="3000"></label><button type="button" data-load>설치된 다중 스템 모델 조회</button><label>분리 모델<select data-model><option value="">모델 조회 필요</option></select></label></div><small>Applio Desktop에 미리 설치된 3개 이상 악기 스템 모델과 PC 저장 키가 필요합니다. MDX-NET Main 같은 2스템 모델은 대상이 아닙니다.</small>':
      '<label>분리 방식<select data-web-model><option value="six" selected>6스템 · 보컬 / 드럼 / 베이스 / 기타 / 피아노 / 기타 악기 (시험판)</option><option value="two">2스템 · 보컬 / 반주 (빠른 방식)</option></select></label><small>6스템은 약 136MB 모델, CPU 처리, 최대 6분입니다. 피아노와 기타는 음원별로 누음이 있을 수 있습니다. 모델: HT-Demucs 6s · StemSplitio ONNX 변환. 모델 이용 조건 확인 후 사용하세요. 상업용 사용은 라이선스 확인이 필요합니다.</small><p data-cache-state role="status"></p><details data-register><summary>모델 다운로드 실패 시 · 직접 등록</summary><p><a data-model-link href="'+SIX_URL+'" target="_blank" rel="noopener noreferrer">6스템 모델 내려받기 (약 136MB)</a></p><label>받은 ONNX 모델 파일<input data-model-file type="file" accept=".onnx"></label><button type="button" data-install>모델 직접 등록</button><small>선택한 분리 방식에 맞는 검증된 모델만 저장됩니다. 원본 음원은 외부로 전송하지 않습니다.</small></details>')+
      '<div class="row"><button type="button" data-auto>분리 후 MIDI 일괄 변환</button><button type="button" data-split>음원만 분리</button>'+(pc?'':'<button type="button" data-probe-six>첫 7.8초 분리 테스트</button>')+'</div></section><section data-step="drum" hidden><h3>드럼 세부 트랙</h3><label>드럼 전체 WAV/MP3<input data-kit type="file" accept="audio/*,.wav,.mp3"></label>'+(pc?'<div class="row"><button type="button" data-kit-load>PC 드럼 모델 조회</button><select data-kit-model aria-label="드럼 분리 모델"></select><button type="button" data-kit-ai>5파트 WAV 분리 및 MIDI 변환</button></div><small>Applio에 다섯 드럼 파트를 각각 출력하는 모델이 설치되어 있어야 합니다. 분리 탭의 포트를 사용합니다.</small>':'')+'<button type="button" data-kit-run>드럼 한 파일에서 5파트 MIDI 추정</button><p>파일을 비우면 직전 분리 결과의 드럼을 사용합니다. 타격 주파수와 잔향을 분석하므로 겹친 소리나 열린 하이햇은 잘못 구분될 수 있습니다. 음원은 원본 드럼으로 저장됩니다.</p><details class="arr-fold"><summary>드럼 파트별 음원 직접 불러오기</summary><p>킥 · 스네어 · 하이햇 · 탐 · 심벌을 각각 이미 분리한 WAV/MP3로 가져올 수 있습니다. 5스템 AI 모델은 별도 검증 중입니다. 주파수 필터만으로 악기별 WAV를 분리했다고 표시하지 않습니다.</p><div data-drum-inputs></div><button type="button" data-drum-midi>드럼 파트 MIDI 변환</button></details></section><section data-step="midi" hidden><button type="button" data-resume disabled>분리 결과 MIDI 변환</button>'+
      '<label>이미 분리된 음원 여러 개 (같은 시작점, 선택)<input data-stems type="file" multiple accept="audio/*,.wav,.mp3,.m4a,.flac"></label><div data-assign></div><button type="button" data-manual>선택한 스템 MIDI 일괄 변환</button></section><section data-step="result" hidden><p>완료된 음원과 MIDI를 아래에서 저장하세요.</p></section><details class="arr-fold"><summary>MIDI 세부 설정 · 보컬 · BPM · 출력 방식</summary><label><input type="checkbox" data-vocal-midi '+(pc?'checked':'')+'> 보컬도 MIDI로 변환</label><label>공통 BPM (비우면 추정)<input data-bpm type="number" min="20" max="300" step=".1" placeholder="자동"></label>'+
      '<label>MIDI 출력 방식 <select data-midi-style><option value="clean" selected>깔끔한 MIDI형 (기본)</option><option value="raw">원음 충실형</option></select></label><small>깔끔한 MIDI형은 잔음과 중복음을 줄이고 반주 악기의 16분음표 경계에서 최대 12ms까지 보정합니다. 분리 음원은 바뀌지 않습니다.</small></details>'+
      '<label><input data-consent type="checkbox"> 이 음원과 분리 모델의 사용 권한을 확인했습니다.</label>'+
      '<div class="row"><button type="button" data-stop disabled>중단</button><progress data-progress max="1" value="0"></progress><span data-status role="status">대기 중</span></div><div data-results></div><p>보컬·베이스는 주선율, 화음 악기는 다중 음높이 추정, 드럼은 킥·스네어·하이햇·탐·심벌 추정입니다. Other에는 여러 악기가 섞일 수 있고, 실제 채보 정확도는 음원에 따라 달라집니다.</p></div>';
    const q=s=>host.querySelector('[data-'+s+']'),status=s=>q('status').textContent=s;
    let models=[],controller=null,urls=[],sepOwned=false,retained=null;
    function step(name){for(const panel of host.querySelectorAll('[data-step]'))panel.hidden=panel.dataset.step!==name;for(const b of host.querySelectorAll('[data-show]'))b.setAttribute('aria-pressed',String(b.dataset.show===name));}
    for(const b of host.querySelectorAll('[data-show]'))b.onclick=()=>step(b.dataset.show);
    const tidy=(notes,kind,bpm)=>q('midi-style').value==='raw'?notes:cleanMidi(notes,kind,bpm);
    const drumParts=[['Kick','킥',36],['Snare','스네어',38],['HiHat','하이햇',42],['Toms','탐',45],['Cymbals','심벌',49]];
    function splitKitTracks(tracks){
      const kit=tracks.find(t=>t.kind==='drums');
      if(!kit?.notes.length)return null;
      const parts=drumParts.map(([label,,pitch])=>({label,kind:'drums',notes:kit.notes.filter(n=>n.pitch===pitch)}));
      // Keep the original export available if an unfamiliar percussion key is introduced.
      if(parts.reduce((n,t)=>n+t.notes.length,0)!==kit.notes.length)return null;
      return tracks.flatMap(t=>t===kit?parts:[t]);
    }
    const drumInputs=drumParts.map(([id,name,pitch])=>{const label=document.createElement('label'),el=document.createElement('input');el.type='file';el.accept='audio/*,.wav,.mp3';label.textContent=name;label.append(el);q('drum-inputs').append(label);return {id,name,pitch,el};});
    async function drumNotes(x,pitch,signal){
      const hop=128,window=256,n=Math.ceil(x.length/hop),notes=[];let prev=0,avg=0,last=-1;
      for(let f=0;f<n;f++){if((f&63)===0){check(signal);await DSP.sleep0();}let e=0;for(let i=f*hop;i<Math.min(x.length,f*hop+window);i++)e+=x[i]*x[i];const rms=Math.sqrt(e/window),rise=Math.max(0,rms-prev);avg=avg*.96+rise*.04;
        const on=f*hop/SR;if(rise>Math.max(.006,avg*3.5)&&on-last>=.07){notes.push({on,off:Math.min(x.length/SR,on+.055),pitch,velocity:Math.min(127,Math.round(45+500*rise))});last=on;}prev=rms;
      }return notes.filter(n=>n.off>n.on);
    }
    q('kit-run').onclick=async()=>{
      if(controller)return;
      if(!q('consent').checked){status('사용 권한을 먼저 확인하세요.');return;}
      const file=q('kit').files[0], blob=file||retained?.stems.find(s=>s.kind==='drums')?.blob;
      if(!blob?.size||file&&file.size>maxBytes){status('100MB 이하의 드럼 파일을 선택하거나 먼저 악기별로 분리하세요.');return;}
      const c=controller=new AbortController();lock(true);q('progress').value=0;
      try{
        status('드럼 타격과 잔향 분석 중');
        const buf=await DSP.decodeFile(blob),x=mono(buf);
        const bpm=q('bpm').value===''?estimateBpm(!file&&retained?.sourceBuf?mono(retained.sourceBuf):x):Number(q('bpm').value);
        if(!Number.isFinite(bpm)||bpm<20||bpm>300)throw Error('BPM은 20~300 사이로 입력하세요.');
        const notes=tidy(await pitchNotes(x,'drums',c.signal,f=>q('progress').value=f),'drums',bpm);
        if(!notes.length)throw Error('타격음을 찾지 못했습니다.');
        const midi=(label,hits)=>Score.toStemMIDI([{label,kind:'drums',program:0,notes:hits}],bpm,buf.duration);
        const entries=drumParts.map(([id,name,pitch])=>{
          const hits=notes.filter(n=>n.pitch===pitch);
          return {name:id+'.mid',data:midi(id,hits),caption:name+' · '+hits.length+'타'};
        });
        entries.push({name:'Drum_Kit.mid',data:midi('Drum Kit',notes),caption:'전체 드럼'});
        const parts=drumParts.map(([label,,pitch])=>({label,kind:'drums',notes:notes.filter(n=>n.pitch===pitch)}));
        entries.push({name:'Drum_Tracks.mid',data:Score.toStemMIDI(parts,bpm,buf.duration,{splitDrums:true}),caption:'Cubase용 드럼 5트랙'});
        const zip=await StudioTracks.zipStore(entries);check(c.signal);
        clear();const panel=q('results');
        link(panel,zip,'Drum_MIDI.zip','5파트 MIDI ZIP');
        bundleButton(panel,entries,[{base:'Drum_Kit',blob}],'Drum_Kit_Audio_MIDI.zip');
        link(panel,blob,file?.name||'Drums.wav','원본 드럼 음원');
        for(const item of entries){
          const row=document.createElement('div');row.className='row';
          link(row,new Blob([item.data],{type:'audio/midi'}),item.name,item.caption+' MIDI');panel.append(row);
        }
        status('드럼 5파트 추정 · '+bpm+' BPM · 0타는 빈 트랙입니다.');step('result');
      }catch(e){status(c.signal.aborted?'중단됨':'실패: '+e.message);}
      finally{controller=null;lock(false);}
    };
    let kits=[],kitPort;
    if(pc){
      q('kit-load').onclick=async()=>{
        if(controller)return;
        const c=controller=new AbortController();lock(true);
        kits=[];q('kit-model').replaceChildren();
        try{
          kitPort=Number(q('port').value);
          kits=kitModels(await (await localCall(kitPort,'separation-models',c.signal)).json());
          for(const m of kits)q('kit-model').add(new Option(String(m.name||m.id),m.id));
          status(kits.length?'드럼 모델 '+kits.length+'개 · 전체 드럼 파일을 선택하거나 직전 드럼을 사용하세요.':'설치된 5파트 드럼 모델이 없습니다. MIDI 추정 또는 파트별 파일 가져오기를 사용할 수 있습니다.');
        }catch(e){status(e.message);}finally{controller=null;lock(false);}
      };
      q('kit-ai').onclick=()=>convertDrums(true);
    }
    q('drum-midi').onclick=()=>convertDrums(false);
    async function convertDrums(ai){
      if(controller)return;if(!q('consent').checked){status('사용 권한을 먼저 확인하세요.');return;}
      let chosen=drumInputs.filter(p=>p.el.files.length);if(!ai&&!chosen.length){status('이미 분리된 드럼 파트 파일을 선택하세요.');return;}
      const c=controller=new AbortController(),signal=c.signal;lock(true);q('progress').value=0;
      try{
        const tracks=[],blobs=[];let duration=0,bpm=q('bpm').value===''?null:Number(q('bpm').value);
        if(ai){
          const model=kits.find(m=>m.id===q('kit-model').value);
          if(!model||kitPort!==Number(q('port').value))throw Error('PC 드럼 모델을 다시 조회하세요.');
          const file=q('kit').files[0],source=file||retained?.stems.find(s=>s.kind==='drums')?.blob;
          if(!source?.size||source.size>maxBytes)throw Error('100MB 이하 드럼 파일을 선택하세요.');
          const buf=await DSP.decodeFile(source);duration=buf.duration;
          if(!duration||duration>maxTime)throw Error('30분 이하의 드럼 파일을 선택하세요.');
          if(bpm==null)bpm=estimateBpm(mono(file?buf:retained.sourceBuf||buf));
          check(signal);status('PC에서 드럼 5파트 분리 중');
          const rows=await localSeparate(source,kitPort,model,signal,status);
          for(const row of rows){
            const head=String.fromCharCode(...new Uint8Array(await row.blob.slice(0,12).arrayBuffer()));
            if(!head.startsWith('RIFF')||head.slice(8)!=='WAVE')throw Error(row.label+' WAV 형식 오류');
          }
          chosen=drumInputs.map(p=>{
            const row=rows.find(r=>drumId(r.label)===p.id);
            if(!row)throw Error(p.name+' 출력 누락');
            return {...p,output:new File([row.blob],p.id+'.wav',{type:'audio/wav'})};
          });
        }
        for(const [i,p]of chosen.entries()){
          check(signal);const blob=p.output||p.el.files[0];if(!blob.size||blob.size>maxBytes)throw Error('100MB 이하의 드럼 음원을 선택하세요.');
          const buf=await DSP.decodeFile(blob),x=mono(buf);if(ai&&Math.abs(duration-buf.duration)>.05)throw Error(p.name+' 길이가 원본과 다릅니다.');if(!ai)duration=Math.max(duration,buf.duration);if(bpm==null)bpm=estimateBpm(x);
          if(!Number.isFinite(bpm)||bpm<20||bpm>300)throw Error('BPM 20~300 범위에서 입력하세요.');
          const notes=tidy(await drumNotes(x,p.pitch,signal),'drums',bpm);tracks.push({label:p.id,kind:'drums',program:0,notes});blobs.push(blob);q('progress').value=(i+1)/chosen.length;
        }
        const entries=tracks.map(t=>({name:t.label+'.mid',data:Score.toStemMIDI([t],bpm,duration)}));
        const combined=Score.toStemMIDI([{label:'Drum Kit',kind:'drums',notes:tracks.flatMap(t=>t.notes)}],bpm,duration);
        entries.push({name:'Drum_Kit.mid',data:combined});
        const split=tracks.length>1?Score.toStemMIDI(tracks,bpm,duration,{splitDrums:true}):null;
        if(split)entries.push({name:'Drum_Tracks.mid',data:split});
        const zip=await StudioTracks.zipStore(entries);check(signal);
        clear();const panel=q('results');bundleButton(panel,entries,blobs.map((blob,i)=>({base:tracks[i].label,blob})),'Drum_Parts_Audio_MIDI.zip');
        link(panel,zip,'Drum_MIDI.zip','드럼 MIDI ZIP');link(panel,new Blob([combined],{type:'audio/midi'}),'Drum_Kit.mid','전체 드럼 MIDI');
        if(split)link(panel,new Blob([split],{type:'audio/midi'}),'Drum_Tracks.mid','Cubase용 드럼 '+tracks.length+'트랙 MIDI');
        tracks.forEach((t,i)=>{const row=document.createElement('div');row.className='row';const b=document.createElement('b');b.textContent=chosen[i].name+' · '+t.notes.length+'타';row.append(b);link(row,blobs[i],blobs[i].name,'음원 저장');link(row,new Blob([entries[i].data],{type:'audio/midi'}),entries[i].name,'MIDI');panel.append(row);});
        status(ai?'드럼 5파트 WAV와 MIDI 완료 · '+bpm+' BPM':'드럼 파트 MIDI 완료 · '+tracks.length+'개 · 원본 음원 유지');step('result');
      }catch(e){status(signal.aborted?'중단됨':'실패: '+e.message);}finally{controller=null;lock(false);}
    };
    const input=()=>q('source').files[0]||(pc?window.getDawSong?.()?.blob:document.getElementById('f1')?.files[0]);
    const clear=()=>{urls.forEach(u=>URL.revokeObjectURL(u));urls=[];q('results').replaceChildren();};
    function link(container,blob,name,label){const a=document.createElement('a');a.href=URL.createObjectURL(blob);urls.push(a.href);a.download=name;a.textContent=label;container.append(a,document.createTextNode(' '));if(/\.(wav|mp3|flac|m4a|ogg)$/i.test(name)){const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=a.href;audio.style.maxWidth='100%';container.append(audio);}}
    function bundleButton(panel,entries,audio,filename){
      const button=document.createElement('button');
      button.type='button';button.textContent='음원 + MIDI ZIP 만들기';
      panel.append(button);
      button.onclick=async()=>{
        if(controller)return;
        const c=controller=new AbortController();
        lock(true);status('원본 음원과 MIDI 묶는 중');
        try{
          const files=entries.concat(audio.map(({base,blob})=>{
            const ext=blob.name?.match(/\.(wav|mp3|m4a|ogg|flac|aac|opus|webm|aiff?)$/i)?.[1]
              ||({'audio/wav':'wav','audio/x-wav':'wav','audio/mpeg':'mp3','audio/mp4':'m4a','audio/flac':'flac','audio/ogg':'ogg'}[blob.type])||'bin';
            return {name:'Audio/'+base+'.'+ext.toLowerCase(),data:blob};
          }));
          const bytes=files.reduce((n,f)=>n+new Blob([f.data]).size+76+2*f.name.length,22);
          if(bytes>512*1024*1024)throw Error('묶음이 512MB를 넘습니다. 개별 음원과 MIDI ZIP을 따로 저장하세요.');
          const zip=await StudioTracks.zipStore(files,c.signal);check(c.signal);
          button.remove();link(panel,zip,filename,'음원 + MIDI ZIP 저장');
          status('저장 준비 완료 · 음원 '+audio.length+'개 · 음원 길이와 형식 유지');
        }catch(e){status(c.signal.aborted?'묶기 중단 · 변환 결과 유지':e.message);}
        finally{controller=null;lock(false);}
      };
    }
    function lock(on){for(const el of host.querySelectorAll('input,select,button'))el.disabled=on; q('stop').disabled=!on;q('resume').disabled=on||!retained;}
    const names={vocals:'보컬',bass:'베이스',drums:'드럼',guitar:'기타',piano:'피아노·건반',strings:'현악기',wind:'관악기',other:'기타 혼합음',instrumental:'통합 반주'};
    let assignments=[];
    q('stems').onchange=()=>{
      clear();assignments=[];retained=null;q('resume').disabled=true;
      const box=q('assign'),files=[...q('stems').files];box.replaceChildren();
      if(!files.length||files.length>12){status(files.length?'한 번에 최대 12개까지 선택하세요.':'대기 중');return;}
      status('파일명으로 추정한 악기를 확인하세요. 악기 선택에 따라 분석과 MIDI 악기가 바뀝니다.');
      for(const file of files){const row=document.createElement('label'),select=document.createElement('select');row.className='row';row.textContent=file.name;
        for(const [id,name]of Object.entries(names))select.add(new Option(name,id));
        select.value=kind(file.name.replace(/\.[^.]+$/,''));row.append(select);box.append(row);assignments.push({file,select});}
    };
    // No raw key in this panel; use existing Windows-encrypted key via the loopback bridge.
    if(pc)q('load').onclick=async()=>{
      if(controller)return; const c=controller=new AbortController();lock(true);
      try{models=multiModels(await (await localCall(Number(q('port').value),'separation-models',c.signal)).json());
        q('model').replaceChildren(new Option('분리 모델 선택',''));for(const m of models)q('model').add(new Option(String(m.name||m.id)+' · '+m.stems.join(', '),m.id));
        if(models.length===1)q('model').value=models[0].id;
        status(models.length?models.length+'개 모델 · 선택 후 시작':'설치된 다중 스템 모델 없음 · Applio의 오디오 분리에서 Demucs 등 다중 스템 모델을 설치하세요.');
      }catch(e){status(e.message);}finally{controller=null;lock(false);}
    };
    async function refreshCache(){
      if(pc)return;
      const six=q('web-model').value==='six',box=q('cache-state'),panel=q('register');
      panel.hidden=false;
      box.textContent='모델 저장 상태 확인 중';
      try{
        const cached=six?!!(await (await caches.open('melody-gongbang-models-v1')).match(SIX_URL)):await Sep.isCached();
        if(six!==(q('web-model').value==='six'))return;
        panel.hidden=cached;
        box.textContent=cached?'모델 저장됨 · 실행 시 자동으로 확인합니다.':'저장된 모델 없음 · 분리 시작 시 자동 다운로드합니다.';
      }catch{box.textContent='브라우저의 모델 저장 상태를 확인할 수 없습니다.';}
    }
    if(!pc)q('probe-six').onclick=async()=>{
      if(controller)return;
      if(!q('consent').checked){status('사용 권한을 먼저 확인하세요.');return;}
      const file=input();
      if(!file?.size||file.size>maxBytes){status('100MB 이하의 전체 음원을 선택하세요.');return;}
      const c=controller=new AbortController();lock(true);q('progress').value=0;
      let phase='음원 읽기',fallback=false;
      try{
        status('테스트용 음원 읽는 중');
        const clip=firstSixWindow(await DSP.decodeFile(file));
        check(c.signal);phase='6스템 분리';
        const stems=await sixSeparate(clip,c.signal,(label,f)=>{
          if(label.includes('호환 모드'))fallback=true;
          status('테스트 · '+label);q('progress').value=f;
        });
        check(c.signal);
        phase='WAV 확인';
        for(const stem of stems){
          const header=new DataView(await stem.blob.slice(0,44).arrayBuffer());
          check(c.signal);
          if(header.byteLength!==44||header.getUint32(0)!==0x52494646||header.getUint32(8)!==0x57415645||
             header.getUint16(22,true)!==2||header.getUint32(24,true)!==44100||header.getUint32(40,true)!==clip.length*4)
            throw Error(stem.label+' WAV 출력 형식 오류');
        }
        q('progress').value=1;
        status('첫 '+clip.duration.toFixed(1)+'초 테스트 통과 · '+(fallback?'호환 모드':'기본 모드')+' · WAV 6개 확인. 전체 곡은 분리 버튼으로 실행하세요.');
      }catch(e){status(c.signal.aborted?'테스트 중단':'테스트 실패 · '+phase+' · '+e.message);}
      finally{controller=null;lock(false);refreshCache();}
    };
    if(!pc){refreshCache();q('web-model').onchange=()=>{const six=q('web-model').value==='six';q('probe-six').hidden=!six;q('model-link').href=six?SIX_URL:Sep.MODEL.mirror;q('model-link').textContent=six?'6스템 모델 내려받기 (약 136MB)':'2스템 모델 내려받기 (약 67MB)';q('model-file').value='';refreshCache();};}
    if(!pc)q('install').onclick=async()=>{
      if(controller)return;controller=new AbortController();lock(true);q('stop').disabled=true;
      try{status('모델 파일 확인 중');await (q('web-model').value==='six'?installSix(q('model-file').files[0]):Sep.installModel(q('model-file').files[0]));refreshCache();status('모델 등록 완료 · 분리 후 MIDI 일괄 변환을 다시 누르세요.');}
      catch(e){status('실패: '+e.message);}finally{controller=null;lock(false);}
    };
    q('stop').onclick=()=>{controller?.abort();if(sepOwned)Sep.cancel();status('중단 요청 · Applio에서 이미 실행한 작업은 계속될 수 있습니다.');};
    q('auto').onclick=()=>run('auto');q('manual').onclick=()=>run('manual');q('split').onclick=()=>run('split');q('resume').onclick=()=>run('resume');
    async function run(mode){
      if(controller)return;
      if(!q('consent').checked){status('사용 권한을 먼저 확인하세요.');return;}
      const c=controller=new AbortController(),signal=c.signal;lock(true);clear();q('progress').value=0;
      try{
        let stems=[],sourceBuf=null,duration=0;
        if(mode==='resume'){if(!retained)throw Error('먼저 음원을 분리하세요.');({stems,sourceBuf,duration}=retained);}
        else if(mode==='manual'){
          retained=null;
          const files=[...q('stems').files];if(!files.length||files.length>12||files.some(f=>!f.size||f.size>maxBytes))throw Error('100MB 이하의 스템 파일 1~12개를 선택하세요.');
          stems=files.map((f,i)=>{const a=assignments[i],label=f.name.replace(/\.[^.]+$/,'');return {label,kind:a?.file===f?a.select.value:kind(label),blob:f,manual:true};});
          if(stems.filter(s=>s.kind==='drums').length>1)throw Error('드럼 스템은 하나만 지정하세요.');
        }else{
          retained=null;const file=input();if(!file?.size||file.size>maxBytes)throw Error('100MB 이하의 전체 음원을 선택하세요.');
          status('원본 음원 읽는 중');sourceBuf=await DSP.decodeFile(file);duration=sourceBuf.duration;if(duration<=0||duration>maxTime)throw Error('30분 이하의 음원만 지원합니다.');check(signal);
          if(pc){
            const model=models.find(m=>m.id===q('model').value);if(!model)throw Error('설치된 다중 스템 모델을 조회하고 선택하세요.');
            stems=await localSeparate(file,Number(q('port').value),model,signal,status);
          }else if(q('web-model').value==='six'){
            stems=await sixSeparate(sourceBuf,signal,(l,f)=>{status(l);q('progress').value=Math.max(0,Math.min(.45,.45*f));});
          }else{
            if(typeof Sep==='undefined')throw Error('웹 분리 엔진을 열 수 없습니다.');
            const pending=Sep.separate(sourceBuf,(l,f,t)=>{status(l+' '+(t||''));q('progress').value=Math.min(.45,.45*f);});
            sepOwned=true;const s=await pending;sepOwned=false;check(signal);
            stems=[{label:'Vocals',kind:'vocals',blob:Mix.wavBlob(s.vocal,44100)},{label:'Instrumental (mixed)',kind:'instrumental',blob:Mix.wavBlob(s.acc,44100)}];
          }
        }
        check(signal);
        if(mode!=='manual')retained={stems,sourceBuf,duration};
        if(mode==='split'){
          const panel=q('results');for(const [i,s] of stems.entries()){
            const row=document.createElement('div');row.className='row';const b=document.createElement('b');b.textContent=s.label;row.append(b);
            link(row,s.blob,'stem_'+(i+1)+'_'+s.kind+'.wav','WAV 저장');panel.append(row);
          }
          q('progress').value=1;status('분리 완료 · '+stems.length+'개 스템 · MIDI 변환 버튼으로 이어서 작업할 수 있습니다.');return;
        }
        let bpm=q('bpm').value===''?null:Number(q('bpm').value);
        if(bpm!=null&&(!Number.isFinite(bpm)||bpm<20||bpm>300))throw Error('BPM은 20~300 사이로 입력하세요.');
        if(bpm==null&&sourceBuf)bpm=estimateBpm(mono(sourceBuf));
        const midiStems=stems.filter(s=>s.kind!=='vocals'||q('vocal-midi').checked);
        const tracks=[],details=[],originals=[],cleanMode=q('midi-style').value==='clean';
        for(let i=0;i<midiStems.length;i++){
          check(signal);const s=midiStems[i];status((i+1)+'/'+midiStems.length+' · '+s.label+' MIDI 분석 중');
          const buf=await DSP.decodeFile(s.blob),x=mono(buf);
          if(sourceBuf&&Math.abs(buf.duration-sourceBuf.duration)>Math.max(.25,sourceBuf.duration*.005))throw Error(s.label+' 스템 길이가 원곡과 달라 시간축을 확인하세요.');
          duration=Math.max(duration,buf.duration);
          if(bpm==null)bpm=estimateBpm(x);
          const raw=await pitchNotes(x,s.kind,signal,f=>q('progress').value=.5+.5*(i+f)/midiStems.length);
          const cleaned=tidy(raw,s.kind,bpm);
          const notes=q('midi-style').value==='raw'?raw:tidyTiming(cleaned,s.kind,bpm,buf.duration);
          // Multiple imported files with similar drum names cannot share one percussion channel.
          if(s.kind==='drums'&&tracks.some(t=>t.kind==='drums'))throw Error('드럼 스템은 하나만 선택하세요.');
          tracks.push({label:s.label,kind:s.kind,program:info[s.kind][1],notes});details.push({label:s.label,kind:s.kind,...midiChanges(raw,cleaned,notes)});
          originals.push(raw);
        }
        check(signal);if(!originals.some(notes=>notes.length))throw Error('검출된 음표가 없습니다.');
        const entries=tracks.map((t,i)=>({name:'stem_'+String(i+1).padStart(2,'0')+'_'+t.kind+'.mid',data:Score.toStemMIDI([t],bpm,duration)}));
        const combined=Score.toStemMIDI(tracks,bpm,duration);entries.push({name:'All_Tracks.mid',data:combined},{name:'stem_info.json',data:JSON.stringify({bpm,duration,tracks:details,estimated:true,midiStyle:q('midi-style').value},null,2)});
        const expanded=splitKitTracks(tracks);
        const splitName='All_Tracks_Drum_Parts.mid';
        const splitMidi=expanded?Score.toStemMIDI(expanded,bpm,duration,{splitDrums:true}):null;
        if(splitMidi)entries.push({name:splitName,data:splitMidi});
        // Retain all channels, including unmodified instruments, for aligned A/B imports.
        const comparison=[];
        if(cleanMode&&details.some(d=>d.rawCount!==d.count||d.adjusted)){
          const before=tracks.map((t,i)=>({...t,notes:originals[i]}));
          comparison.push({name:'Raw/All_Tracks.mid',data:Score.toStemMIDI(before,bpm,duration)});
          const beforeParts=expanded&&splitKitTracks(before);
          if(beforeParts)comparison.push({name:'Raw/'+splitName,data:Score.toStemMIDI(beforeParts,bpm,duration,{splitDrums:true})});
          entries.push(...comparison);
        }
        const zip=await StudioTracks.zipStore(entries,signal);check(signal);
        const panel=q('results'),title=document.createElement('p');title.textContent=(q('midi-style').value==='raw'?'원음 충실형':'깔끔한 MIDI형 · '+details.reduce((n,t)=>n+t.rawCount-t.count,0)+'음 정리')+' · '+tracks.length+'개 MIDI · '+stems.length+'개 음원 · 공통 '+bpm+' BPM · 원곡 시작점 유지';panel.append(title);
        bundleButton(panel,entries,stems.map((s,i)=>{
          const j=midiStems.indexOf(s);
          return {base:j<0?'audio_only_'+(i+1)+'_'+s.kind:entries[j].name.slice(0,-4),blob:s.blob};
        }),'Stems_Audio_MIDI.zip');
        link(panel,zip,'Stem_MIDI.zip','전체 MIDI ZIP 저장');link(panel,new Blob([combined],{type:'audio/midi'}),'All_Tracks.mid',cleanMode?'정리된 멀티트랙 MIDI 저장':'멀티트랙 MIDI 저장');
        if(splitMidi)link(panel,new Blob([splitMidi],{type:'audio/midi'}),splitName,'Cubase용 전체 악기 + 드럼 5파트 MIDI 저장');
        if(comparison.length){
          const group=document.createElement('details'),summary=document.createElement('summary');
          summary.textContent='정리 전 전체 MIDI 비교 · ZIP의 Raw 폴더에도 포함';
          group.append(summary);
          comparison.forEach((item,i)=>link(group,new Blob([item.data],{type:'audio/midi'}),
            item.name.replace('Raw/','Raw_'),i?'정리 전 전체 악기 + 드럼 5파트':'정리 전 멀티트랙 MIDI'));
          panel.append(group);
        }
        tracks.forEach((t,i)=>{
          const row=document.createElement('div');row.className='row';
          const name=document.createElement('b'),d=details[i];
          name.textContent=t.label+' · '+names[t.kind]+' · '+(cleanMode?
            '정리 전 '+d.rawCount+'음 → 정리 후 '+d.count+'음 · 박자 보정 '+d.adjusted+'음':d.count+'음');
          row.append(name);
          link(row,new Blob([entries[i].data],{type:'audio/midi'}),entries[i].name,cleanMode?'정리된 MIDI':'MIDI');
          if(cleanMode&&(d.rawCount!==d.count||d.adjusted)){
            const original=Score.toStemMIDI([{...t,notes:originals[i]}],bpm,duration);
            link(row,new Blob([original],{type:'audio/midi'}),'raw_'+entries[i].name,'정리 전 MIDI');
          }
          link(row,midiStems[i].blob,midiStems[i].manual?(midiStems[i].blob.name||'stem_audio'):'stem_'+(i+1)+'_'+t.kind+'.wav','음원');
          panel.append(row);
        });
        if(!q('vocal-midi').checked)for(const [i,s]of stems.entries())if(s.kind==='vocals'){const row=document.createElement('div');row.className='row';const b=document.createElement('b');b.textContent=s.label+' · 음원만';row.append(b);link(row,s.blob,s.manual?s.blob.name:'stem_'+(i+1)+'_vocals.wav','음원');panel.append(row);}
        step('result');q('progress').value=1;status('변환 완료 · '+tracks.filter(t=>!t.notes.length).length+'개 무음/미검출 트랙 · 결과를 확인하세요.');
      }catch(e){status(signal.aborted?'중단됨 · 원본 유지':'실패: '+e.message);}
      finally{sepOwned=false;controller=null;lock(false);refreshCache();}
    }
  }
  if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{mount(document.getElementById('stem-midi-web'));mount(document.getElementById('stem-midi-pc'),true);});
  function bassDynamics(notes,x,level){
    for(const n of notes){
      if(n.velocity!=null)continue;
      const start=Math.floor(n.on*SR),end=Math.min(x.length,Math.ceil(Math.min(n.off,n.on+.15)*SR));
      let power=0;
      for(let i=start;i<end;i++)power+=x[i]*x[i];
      const rms=Math.sqrt(power/Math.max(1,end-start));
      n.velocity=Math.round(Math.max(35,Math.min(120,85+24*Math.log2(Math.max(.01,rms/level)))));
    }
  }
  async function referenceParts(file,sc,signal,notify){
    const buf=await DSP.decodeFile(file), duration=buf.duration;
    const stems=await sixSeparate(buf,signal,notify);
    const bpm=sc.lengthQ*60/duration, tracks={}, levels={};
    for(const s of stems){
      check(signal);
      if(s.kind==='vocals')continue;
      const x=mono(await DSP.decodeFile(s.blob));
      let power=0;
      for(const sample of x)power+=sample*sample;
      const level=levels[s.kind]=Math.sqrt(power/x.length);
      if(level<.0003)continue;
      const raw=await pitchNotes(x,s.kind,signal,f=>notify(s.label+' 연주 분석',f));
      if(s.kind==='bass')bassDynamics(raw,x,level);
      const notes=cleanMidi(raw,s.kind,bpm);
      if(notes.length)tracks[s.kind]=notes;
    }
    check(signal);
    const peak=Math.max(...Object.values(levels));
    for(const k of Object.keys(tracks))if(levels[k]<peak*.045)delete tracks[k];
    if(!Object.keys(tracks).length)throw Error('반주 악기를 찾지 못했습니다. 원곡 파일을 확인하세요.');
    const audio=Object.fromEntries(stems.filter(s=>tracks[s.kind]).map(s=>[s.kind,s.blob]));
    const vocal=stems.find(s=>s.kind==='vocals');
    const vocals=vocal?await DSP.decodeFile(vocal.blob):null;
    check(signal);
    return {tracks,duration,bpm,audio,vocals};
  }
  async function importParts(rows,sc,signal,notify){
  const tracks={},audio={},skipped=[];
  let duration=0,vocals=null;
  for(const {file,id} of rows){
    check(signal);
    if(!id)continue;
    if(file.size>maxBytes)throw Error(file.name+' · 파일당 100MB 이하로 선택하세요.');
    notify(file.name,0);
    const buf=await DSP.decodeFile(file,id==='vocals'?44100:22050);
    check(signal);
    if(!(buf.duration>0&&buf.duration<=360))throw Error(file.name+' · 6분 이하만 지원합니다.');
    if(duration&&Math.abs(duration-buf.duration)>.3)throw Error(file.name+' · 같은 시작점과 길이로 내보낸 스템을 선택하세요.');
    duration=Math.max(duration,buf.duration);
    if(id==='vocals'){
      if(vocals)throw Error('미리듣기 보컬은 한 파일만 선택하세요.');
      vocals=buf;continue;
    }
    const type=({eguitar:'guitar',epiano:'piano',other:'strings',percussion:'drums'})[id]||id;
    (audio[id]??=[]).push(file);
    const x=mono(buf);
    const raw=await pitchNotes(x,type,signal,f=>notify(file.name,f));
    if(type==='bass')bassDynamics(raw,x,Math.sqrt(x.reduce((a,b)=>a+b*b,0)/x.length));
    const notes=cleanMidi(raw,type,sc.lengthQ*60/duration);
    for(const n of notes){
      const off=Math.min(duration,n.off);
      if(off>n.on&&n.on>=0)(tracks[id]??=[]).push({...n,off,pitch:id==='percussion'?({36:60,38:62,45:64}[n.pitch]||70):n.pitch});
    }
    if(!notes.length)skipped.push(file.name);
  }
  check(signal);
  if(!Object.keys(tracks).length)throw Error('연주를 찾지 못했습니다. 악기 스템과 배정을 확인하세요.');
  for(const notes of Object.values(tracks))notes.sort((a,b)=>a.on-b.on);
  return {tracks,duration,vocals,audio,skipped};
}
return {importParts,referenceParts,kind,multiModels,midiChanges,tidyTiming,cleanMidi,pitchNotes,estimateBpm,mono};
})();

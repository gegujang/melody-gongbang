/* Editable accompaniment events and versioned, local project files. No network or audio uploads. */
'use strict';
const StudioTracks = (() => {
  const ids = ['piano','epiano','guitar','eguitar','strings','bass','wind','flute','accordion','percussion','drums'];
  const drums = ['kick','snare','hat','rim'];
  const labels = {kick:'킥',snare:'스네어',hat:'하이햇',rim:'림'};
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
    assert(o&&Object.hasOwn(Synth.STYLES,o.style)&&integer(o.transpose,-6,6)&&finite(o.tempoPct,70,130)&&['auto','builtin'].includes(o.synthMode)&&['none',...ids.filter(i=>i!=='drums')].includes(o.soloInst)&&ids.includes(o.melodyInst)&&o.melodyInst!=='drums');
    assert(Math.abs(a.bpm-s.bpm*o.tempoPct/100)<1e-6);
    assert(integer(o.countInBars,0,4)&&Math.abs(a.countIn-o.countInBars*s.meter*(4/s.beatType)*a.spq)<1e-6);
    const options={style:o.style,transpose:o.transpose,tempoPct:o.tempoPct,synthMode:o.synthMode,soloInst:o.soloInst,melodyInst:o.melodyInst,countInBars:o.countInBars,drums:!!o.drums,melodyGuide:!!o.melodyGuide,adlib:!!o.adlib,instrumentalSolo:!!o.instrumentalSolo,inst:{},vol:{}};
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
    const arrangement={bpm:a.bpm,spq:a.spq,countIn:a.countIn,dur:a.dur,ev:a.ev.map(e=>({inst:e.inst,t:e.t,d:e.d,p:e.p,v:e.v})),drum:a.drum.map(e=>({t:e.t,k:e.k,v:e.v??1})),clicks:a.clicks.map(e=>({t:e.t,k:e.k}))};
    return {format:raw.format,version:1,title:raw.title,lyrics:raw.lyrics,score,arrangement,options,mixer};
  }
  function serialize(data){const text=JSON.stringify(project({format:'melody-gongbang-project',version:1,...data}));assert(new TextEncoder().encode(text).length<=20000000,'프로젝트 파일이 20MB를 넘어요.');return text;}
  function parse(text){assert(validString(text,20000000),'프로젝트 파일이 너무 커요.');let raw;try{raw=JSON.parse(text);}catch{throw new Error('JSON 프로젝트 파일을 읽지 못했어요.');}return project(raw);}
  // Store-only ZIP: no extra CDN dependency; CRC and headers are checked in tests.
  // Blob slices keep the checksum pass bounded; this is deliberately not ZIP64.
  const ZIP_LIMIT=512*1024*1024;
  const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  async function zipStore(entries) {
    assert(Array.isArray(entries)&&entries.length>0&&entries.length<=100,'ZIP 파일 수가 올바르지 않아요.');
    const names=new Set(),enc=new TextEncoder(),local=[],central=[];let offset=0,centralSize=0;
    for(const {name,data} of entries){
      assert(typeof name==='string'&&/^[a-zA-Z0-9_./-]+$/.test(name)&&!name.startsWith('/')&&!name.split('/').some(x=>!x||x==='.'||x==='..')&&!names.has(name),'잘못된 ZIP 파일명입니다.');
      names.add(name);
      const blob=new Blob([data]),n=blob.size,key=enc.encode(name);
      assert(key.length<=65535&&offset+n+30+key.length<=ZIP_LIMIT,'ZIP이 512MB를 넘어요. 개별 WAV/MIDI 출력을 사용해 주세요.');
      let crc=0xffffffff;
      for(let start=0;start<n;start+=1024*1024){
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
      files.push({name,data:wav});
      manifest.tracks.push({id,label:label(id),file:name,startSample:0,lengthSamples:n});
    }
    const readme=['멜로디공방 · Cubase/DAW 전달용 ZIP','',P.title,
      'Tempo: '+A.bpm+' BPM (quarter note), Meter: '+P.score.meter+'/'+P.score.beatType,
      'WAV: 44.1 kHz stereo 16-bit PCM, Dry, count-in removed. All files start at score time zero.',
      '', '1. ZIP 압축을 풀고 arrangement.mid를 Cubase로 가져옵니다. MIDI 파일의 템포/박자를 확인합니다. 기존 프로젝트에 병합할 때는 Ignore Master Track Events on Merge를 끄거나 템포/박자를 직접 맞춥니다.',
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

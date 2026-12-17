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
  function stem(A,id) {
    assert(ids.includes(id));
    return {...A,ev:id==='drums'?[]:A.ev.filter(e=>e.inst===id),drum:id==='drums'?A.drum:[],clicks:[]};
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
  // The DOM controller edits the arrangement only. Source score and lyrics are read-only here.
  function mount(root,{get,onChange}) {
    const $=id=>root.querySelector('#'+id), select=$('teTrack'), source=$('teList'), msg=$('teStatus');
    let id='piano', index=null, page=0, past=[], future=[], busy=false;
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
        b.disabled=busy;b.onclick=()=>{fields(r);source.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));};source.append(b);
      });
      $('tePage').textContent=(page+1)+' / '+(max+1)+' · '+rs.length+'개';
      $('tePrev').disabled=busy||page===0;$('teNext').disabled=busy||page===max;
      $('teUndo').disabled=busy||!past.length;$('teRedo').disabled=busy||!future.length;
      select.disabled=busy;$('teAdd').disabled=busy;$('teRender').disabled=busy;
      ['teQ','teD','teP','teV','teDrum'].forEach(k=>$(k).disabled=busy);
      fields(current);
    }
    // Each history entry is an immutable arrangement reference; no source-score edits.
    function apply(action){
      try{
        const S=get();assert(S?.A&&!busy,'먼저 반주를 만들어 주세요.');
        const old=S.A;
        const input=k=>$(k).value.trim()===''?NaN:Number($(k).value);
        const next=change(old,S.sc.lengthQ,id,index,action,{q:input('teQ'),d:input('teD'),p:input('teP'),v:input('teV'),k:$('teDrum').value});
        onChange(next);past.push(old);if(past.length>20)past.shift();future=[];index=null;refresh();msg.textContent='반주 트랙 편집 완료. MIDI/WAV 저장 또는 편집 반주 다시 만들기를 선택하세요.';
      }catch(e){msg.textContent=e.message;}
    }
    function history(from,to){try{if(!from.length||busy)return;const old=get().A,next=from[from.length-1];onChange(next);from.pop();to.push(old);index=null;refresh();msg.textContent='편집 이력을 적용했어요.';}catch(e){msg.textContent=e.message;}}
    select.onchange=()=>{id=select.value;page=0;refresh();};$('tePrev').onclick=()=>{page--;refresh();};$('teNext').onclick=()=>{page++;refresh();};
    $('teAdd').onclick=()=>apply('add');$('teUpdate').onclick=()=>apply('update');$('teDelete').onclick=()=>apply('delete');
    $('teUndo').onclick=()=>history(past,future);$('teRedo').onclick=()=>history(future,past);
    return {reset(){past=[];future=[];page=0;index=null;id=trackIds(get()?.A||{ev:[],drum:[]})[0]||'piano';msg.textContent='';refresh();},refresh,setBusy(v){busy=v;refresh(true);}};
  }
  return {ids,drums,trackIds,rows,change,stem,serialize,parse,mount};
})();

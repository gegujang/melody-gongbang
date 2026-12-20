'use strict';
(()=>{
  const get=id=>document.getElementById(id);
  const status=t=>get('library-report').textContent=t;
  const svg=get('wave');
  for(let i=0;i<63;i++){
    const h=6+125*Math.pow(Math.sin(i*Math.PI/63),1.4)*(.24+.76*Math.abs(Math.cos(.23*i)*Math.sin(3.7*i)));
    const line=document.createElementNS('http://www.w3.org/2000/svg','rect');
    for(const [k,v] of Object.entries({x:6*i,y:81-h/2,width:3.4,height:h,rx:2,fill:i<36?'#75ebcf':'#478791'}))line.setAttribute(k,v);
    svg.append(line);
  }
  if(!window.previewMixer){get('alert').textContent='편집기를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.';return;}
  get('alert').textContent='음원은 이 브라우저에서 처리합니다. 창을 닫기 전에 작업을 저장하세요.';
  for(const [key,target] of [['audio','pro-add'],['project','pro-project-open'],['midi','pr-open']])get('quick-'+key).onclick=()=>{
    get('pro').open=true;
    if(key==='midi')get('pr-panel').open=true;
    get(target).click();
    get(key==='midi'?'pr-panel':'pro').scrollIntoView();
  };
  get('wave-demo').onclick=async()=>{
    if(!get('pro-session').hidden){get('alert').textContent='현재 믹스를 유지합니다. 예제는 빈 작업실에서 열어 주세요.';return;}
    const button=get('wave-demo');button.disabled=true;
    try{
      const rate=44100,audio=new AudioBuffer({length:rate*40,sampleRate:rate,numberOfChannels:1});
      const x=audio.getChannelData(0),notes=[196,246.94,293.66,369.99,329.63,293.66,246.94,220];
      for(let i=0;i<x.length;i++){
        const n=Math.floor(i/(rate/2)),t=i/rate-n/2;
        x[i]=.22*Math.min(1,t*90)*Math.exp(-13*t)*Math.sin(2*Math.PI*notes[n%8]*t);
      }
      const file=await ProAudio.pack('파형 예제',[{...ProAudio.defaults(),name:'예제 멜로디',audio}],-16);
      if(!get('pro-session').hidden)return;
      get('pro').open=true;
      await window.previewMixer.recall(file);
      const zoom=get('tl-zoom');zoom.value='8';zoom.onchange();
      get('pro-play').scrollIntoView({block:'center'});
      get('pro-info').textContent='재생을 누르면 약 2.5초 후부터 파형이 움직입니다.';
    }catch(e){get('alert').textContent='예제 열기 실패 · '+e.message;}
    finally{button.disabled=false;}
  };
  const alias=get('alias');
  try{alias.value=localStorage.getItem('mg-preview-name')||'';}catch{}
  get('forget').onclick=()=>{alias.value='';try{localStorage.removeItem('mg-preview-name');}catch{}status('별명을 지웠습니다. 보관한 파일은 유지됩니다.');};
  function db(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('MelodyGongbangPreview',1);
      req.onupgradeneeded=()=>{for(const k of ['titles','audio'])req.result.createObjectStore(k);};
      req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
    });
  }
  async function transact(mode,callback){
    const conn=await db();
    try{
      return await new Promise((resolve,reject)=>{
        const tx=conn.transaction(['titles','audio'],mode);
        tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
        let req;
        try{req=callback(tx.objectStore('titles'),tx.objectStore('audio'));}
        catch(e){tx.abort();reject(e);return;}
        tx.oncomplete=()=>resolve(req?.result);
      });
    }finally{conn.close();}
  }
  const fail=()=>status('브라우저 보관함을 사용할 수 없습니다. 저장 공간을 확인하거나 프로젝트 파일로 저장하세요.');
  async function refresh(){
    const all=await transact('readonly',t=>t.getAll());
    get('shelf').replaceChildren();
    for(const item of all.sort((a,b)=>b.time-a.time)){
      const card=document.createElement('article'),label=document.createElement('strong');
      label.textContent=item.name+' · '+item.by+' · '+new Date(item.time).toLocaleDateString('ko-KR')+' · '+(item.size/1048576).toFixed(1)+' MB';
      card.append(label);
      for(const action of ['열기','파일 저장','삭제']){
        const b=document.createElement('button');b.textContent=action;
        b.onclick=async()=>{
          try{
            if(action==='삭제'){
              if(!confirm(item.name+' 보관본을 삭제할까요?'))return;
              await transact('readwrite',(t,a)=>{t.delete(item.id);a.delete(item.id);});await refresh();return;
            }
            const file=await transact('readonly',(_,a)=>a.get(item.id));
            if(!file)throw Error('missing');
            if(action==='파일 저장')Production.download(file,item.name+'.mgp');
            else{get('pro').open=true;await window.previewMixer.recall(file);}
          }catch{fail();}
        };
        card.append(b);
      }
      get('shelf').append(card);
    }
    status(all.length?'보관한 작업 '+all.length+'개':'아직 보관한 작업이 없습니다.');
  }
  get('keep').onclick=async()=>{
    if(get('pro-session').hidden){status('먼저 음원을 열거나 MIDI를 믹서에 적용하세요.');return;}
    const by=alias.value.trim()||'게스트',title=get('project-name').value.trim();
    get('keep').disabled=true;
    try{
      status('믹스를 보관하는 중입니다…');
      await window.previewMixer.store(async(file,name)=>{
        const id=crypto.randomUUID(),time=Date.now();
        try{await transact('readwrite',(t,a)=>{t.add({id,name:title||name,by,time,size:file.size},id);a.add(file,id);});}
        catch(e){fail();throw e;}
        try{localStorage.setItem('mg-preview-name',alias.value.trim());}catch{}
        await refresh();
      });
    }catch{fail();}finally{get('keep').disabled=false;}
  };
  refresh().catch(fail);
})();

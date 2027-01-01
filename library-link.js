// Share local work only between pages on the same origin and browser profile.
(()=>{
  if(window.parent!==window||!window.indexedDB)return;
  const $=id=>document.getElementById(id);
  function open(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('melodygongbang-ace-songs',1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('songs'))req.result.createObjectStore('songs',{keyPath:'id'});};
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>resolve(req.result);
    });
  }
  async function store(fn,mode='readonly'){
    const db=await open();
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('songs',mode),req=fn(tx.objectStore('songs'));
        tx.oncomplete=()=>resolve(req.result);
        tx.onabort=()=>reject(tx.error);
      });
    }finally{db.close();}
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const box=document.createElement('div');
    box.className='row noprint';
    box.innerHTML='<strong>내 곡</strong><input type="search" id="shared-search" aria-label="내 곡 검색" placeholder="제목 · 가사 · 프롬프트 검색" style="width:210px;max-width:100%"><select id="shared-songs" aria-label="웹 보관함" style="max-width:260px"></select><button type="button" class="btn" id="shared-use">선택곡 열기</button><button type="button" class="btn" id="shared-save">현재 파일 보관</button><small id="shared-msg" role="status"></small>';
    document.querySelector('main').prepend(box);
    const list=$('shared-songs'),msg=$('shared-msg');
    let input=null,loading=false;
    function track(e){input=e.target.files[0]||null;}
    $('f1').addEventListener('change',track);
    $('d1').addEventListener('drop',e=>{input=e.dataTransfer.files[0]||null;});
    $('b1aclear').addEventListener('click',()=>{input=null;});
    const search=$('shared-search');
    let catalog=[];
    function filter(preferred){
      const q=search.value.trim().normalize('NFC').toLowerCase();
      const matches=catalog.filter(s=>s.text.includes(q));
      list.replaceChildren(new Option('웹 보관함 · '+matches.length+'곡',''));
      for(const s of matches)list.add(new Option(s.label,s.id));
      list.value=matches.find(s=>s.id===preferred)?.id||matches[0]?.id||'';
      $('shared-use').disabled=!matches.length;
      msg.textContent=q?(matches.length?'검색 결과 '+matches.length+'곡':'검색 결과가 없습니다.'):'';
    }
    search.oninput=()=>filter(list.value);
    async function refresh(){
      try{
        const songs=await store(s=>s.getAll());
        catalog=songs.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(s=>({
          id:s.id,label:s.name+' · '+String(s.createdAt).slice(0,10),
          text:[s.name,s.request?.lyrics,s.request?.prompt].join(' ').normalize('NFC').toLowerCase()
        }));
        let id;try{id=localStorage.getItem('mg-song-id');}catch{}
        filter(id);
      }catch{msg.textContent='이 브라우저에서 보관함을 열 수 없습니다.';}
    }
    async function useSong(id, direct=false){
      if(!id||loading){if(!loading)msg.textContent='웹 AI 작곡 또는 아래 노래 파일에서 곡을 추가하세요.';return;}
      if((input||$('o1lyrtext').value||$('o3lyrtext').value||$('f3').files.length)&&!confirm('입력한 노래와 가사를 교체할까요?'))return;
      if($('f1x').files.length){msg.textContent='악보 파일을 먼저 빼세요.';return;}
      loading=true;
      try{
        const s=await store(o=>o.get(id));
        if(!s?.blob?.size)throw Error();
        $('o1title').value=s.name;
        if(direct&&$('o1pitchMode'))$('o1pitchMode').value='preserve';
        $('o1lyrtext').value=$('o3lyrtext').value=s.request.lyrics||'';
        for(const id of ['f1','f3']){
          const dt=new DataTransfer();
          dt.items.add(new File([s.blob],s.name+'.'+s.request.audio_format,{type:s.blob.type}));
          $(id).files=dt.files;$(id).dispatchEvent(new Event('change'));
        }
        try{localStorage.setItem('mg-song-id',s.id);}catch{}
        App.showTab('t1');msg.textContent='악보와 반주기에 연결됨 · '+s.name;
      }catch{msg.textContent='곡을 다시 선택하세요.';await refresh();}
      finally{loading=false;}
    }
    $('shared-use').onclick=()=>useSong(list.value);
    $('shared-save').onclick=async()=>{
      if(loading)return;
      const f=input,format=f?.name.split('.').pop().toLowerCase();
      if(!f?.size||f.size>150*1024*1024||!['wav','mp3','flac'].includes(format)){
        msg.textContent='노래 → 악보에 150MB 이하 WAV, MP3, FLAC을 넣으세요.';return;
      }
      loading=true;
      try{
        const id=crypto.randomUUID(),name=$('o1title').value.trim()||f.name.replace(/\.[^.]+$/,'');
        const req={prompt:'',lyrics:$('o1lyrtext').value,audio_format:format,audio_duration:0,localFile:true};
        await store(o=>o.add({id,name,model:'웹 작업실',bpm:null,key:'조성 미확인',createdAt:new Date().toISOString(),
          blob:f.slice(0,f.size,f.type),request:req}),'readwrite');
        try{localStorage.setItem('mg-song-id',id);}catch{}
        search.value='';await refresh();list.value=id;msg.textContent='이 브라우저의 웹 보관함에 저장됨';
      }catch{msg.textContent='저장하지 못했습니다. 저장 공간을 확인하세요.';}
      finally{loading=false;}
    };
    refresh().then(async()=>{
      let id;try{id=sessionStorage.getItem('mg-score-handoff');if(id)sessionStorage.removeItem('mg-score-handoff');}catch{}
      if(!id||location.hash!=='#score')return;
      if(!catalog.some(s=>s.id===id)){msg.textContent='선택곡을 보관함에서 찾을 수 없습니다. 직접 선택하세요.';return;}
      list.value=id;
      await useSong(id,true);
    });
    window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
  });
})();

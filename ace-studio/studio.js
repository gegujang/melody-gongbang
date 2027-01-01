'use strict';
const MODELS = ['acestep-v15-turbo','acestep-v15-sft','acestep-v15-xl-turbo','acestep-v15-xl-sft'];
function apiBase(value) {
  const u = new URL(value);
  if (u.username || u.password || u.search || u.hash || !['http:','https:'].includes(u.protocol)) throw Error('올바른 API 주소를 입력하세요.');
  if (u.protocol === 'http:' && !['127.0.0.1','localhost','[::1]'].includes(u.hostname)) throw Error('원격 서버는 HTTPS 주소만 허용합니다.');
  return u.href.replace(/\/$/,'');
}
function unwrap(json) {
  if (!json || json.code !== 200 || json.error) throw Error(String(json?.error || json?.detail || 'ACE-Step 응답 오류'));
  return json.data;
}
function loadedModels(response, health={}) {
  // ACE-Step may expose an OpenAI-compatible /v1/models list instead of
  // the native inventory. Health is authoritative about lazy initialization.
  const isOpenAI=response?.object==='list' && Array.isArray(response.data);
  const data=isOpenAI ? null : (response?.code!==undefined ? unwrap(response) : response);
  if (!isOpenAI && !Array.isArray(data?.models)) throw Error('지원되는 ACE-Step 모델 목록 형식이 아닙니다.');
  if (health.models_initialized===false) return [];
  const ready=new Set();
  if (health.models_initialized===true && typeof health.loaded_model==='string') ready.add(health.loaded_model);
  if (!isOpenAI) {
    for (const m of data.models) {
      if (m && typeof m.name==='string' && (m.is_loaded===true || (health.models_initialized===undefined && m.is_loaded!==false))) ready.add(m.name);
    }
  }
  return [...ready];
}
function shiftKey(key,steps){
  const scale='C C# D D# E F F# G G# A A# B'.split(' ');
  const [root,...mode]=String(key).trim().split(/\s+/);
  const idx=scale.indexOf(({Db:'C#',Eb:'D#',Gb:'F#',Ab:'G#',Bb:'A#'})[root]||root);
  return idx<0?'조성 미확인':[scale[(idx+12+steps)%12],...mode].join(' ');
}
function payload(v) {
  if (!MODELS.includes(v.model)) throw Error('지원하지 않는 모델입니다.');
  const bpm=Number(v.bpm), duration=Number(v.duration);
  if (!Number.isInteger(bpm)||bpm<30||bpm>300||!Number.isFinite(duration)||duration<10||duration>600) throw Error('BPM 또는 길이를 확인하세요.');
  const prompt=v.prompt.trim(), lyrics=v.lyrics.trim();
  const voices={husky:'mature male bass-baritone, thick smoky rasp, resonant chest register, narrow low melody, restrained chorus',softbar:'gentle low male baritone, intimate chest voice, relaxed low register',male:'warm male mid-low range vocals',female:'female vocals',duet:'male and female duet vocals',instrumental:'instrumental only, no vocals'};
  if (!prompt || !voices[v.voice] || !['wav','flac','mp3'].includes(v.format)) throw Error('스타일, 보컬 또는 파일 형식을 확인하세요.');
  if (v.voice!=='instrumental'&&!lyrics) throw Error('보컬곡은 가사를 넣어주세요.');
  return {prompt:['husky','softbar'].includes(v.voice)?voices[v.voice]+', '+prompt:prompt+', '+voices[v.voice],lyrics:v.voice==='instrumental'?'[Instrumental]':lyrics,model:v.model,bpm,key_scale:v.key,time_signature:'4',audio_duration:duration,vocal_language:v.language,audio_format:v.format,thinking:!!v.thinking,task_type:'text2music',batch_size:1,inference_steps:v.model.endsWith('turbo')?8:50,use_random_seed:true};
}
function elapsedLabel(ms) {
  const sec=Math.max(0,Math.floor(ms/1000));
  return Math.floor(sec/60)+'분 '+String(sec%60).padStart(2,'0')+'초';
}
function resultFiles(result, expectedModel) {
  const rows=typeof result==='string'?JSON.parse(result):result;
  if(!Array.isArray(rows)) throw Error('생성 결과 형식이 올바르지 않습니다.');
  return rows.filter(r=>r && typeof r.file==='string' && r.file).map(r=>{
    if(r.dit_model && r.dit_model!==expectedModel) throw Error('서버가 요청과 다른 모델로 생성했습니다: '+r.dit_model);
    const u=new URL(r.file,'http://127.0.0.1');
    if(u.pathname!=='/v1/audio'||!u.searchParams.get('path')) throw Error('지원하지 않는 오디오 결과 주소입니다.');
    return {path:u.pathname+u.search,model:r.dit_model||'서버 미표기',metas:r.metas||{}};
  });
}
// Local, origin-scoped audio and metadata library.
function openSongLibrary(factory) {
  return new Promise((resolve,reject)=>{
    if(!factory){reject(Error('브라우저 저장 기능을 사용할 수 없습니다.'));return;}
    const req=factory.open('melodygongbang-ace-songs',1);
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('songs'))db.createObjectStore('songs',{keyPath:'id'});};
    req.onblocked=()=>reject(Error('다른 창이 보관함을 사용 중입니다.'));
    req.onerror=()=>reject(req.error||Error('보관함 열기 실패'));
    req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db);};
  });
}
function songLibraryOperation(db,mode,action){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('songs',mode);
    const req=action(tx.objectStore('songs'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error||req.error||Error('보관함 작업 중단'));
    tx.onerror=()=>reject(tx.error||req.error||Error('보관함 작업 실패'));
  });
}
function validSavedSong(s) {
  return !!(s&&typeof s.id==='string'&&typeof s.name==='string'&&typeof s.createdAt==='string'&&
    s.blob&&typeof s.blob.size==='number'&&s.blob.size>0&&s.request&&typeof s.request.prompt==='string'&&
    typeof s.request.lyrics==='string'&&['wav','flac','mp3'].includes(s.request.audio_format));
}
if(typeof module!=='undefined') module.exports={shiftKey,apiBase,unwrap,loadedModels,payload,resultFiles,elapsedLabel,openSongLibrary,songLibraryOperation,validSavedSong};
if(typeof document!=='undefined') (()=>{
  const $=id=>document.getElementById(id), val=id=>$(id).value;
  let active=null, available=[], busy=false, controller=null, epoch=0, tracks=[], selectedTrack=null, sequence=0, libraryDb=null, libraryLoading=true;
  for(const root of ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']) for(const mode of ['Major','Minor']) {const opt=new Option(root+' '+mode,root+' '+mode);$('key').add(opt);}
  $('key').value='G Major';
  if(location.hostname==='127.0.0.1'&&location.port==='8765') { $('endpoint').value=location.origin+'/api'; $('studio-home').href='#home'; }
  function status(id,msg,error=false){$(id).textContent=msg;$(id).dataset.error=String(error);}
  const onPC=location.origin==='http://127.0.0.1:8765';
  $('engine-options').open=!onPC;
  // These describe the arrangement only. The selected voice is added once by payload().
  const genres={
    rock:'Korean pop rock ballad, acoustic guitar, warm piano, bass, drums, emotional electric guitar solo',
    ballad:'1990s Korean ballad, lyrical grand piano, flowing strings, understated bass, soft drums',
    folk:'acoustic folk, intimate fingerpicked acoustic guitar, sparse unplugged arrangement',
    folkRock:'folk rock, strummed acoustic guitar, clean electric guitar fills, melodic bass, live drums',
    jazz:'jazz pop, brushed drums, upright bass, electric piano, warm tenor saxophone interlude',
    blues:'blues rock, expressive electric guitar bends, Hammond organ, deep bass, laid-back live drums',
    city:'city pop, syncopated clean guitar, electric piano, groovy bass, crisp drums, soft synth pads',
    trot:'Korean trot, lilting two-beat rhythm, accordion, brass accents, melodic electric guitar',
    shuffle:'shuffle dance pop, swinging percussion, punchy kick, bouncy synth bass, catchy keyboard hooks'
  };
  const moods={
    plain:'',longing:'wistful longing, restrained verses, emotional release in the chorus',
    warm:'comforting warmth, tender phrasing, gentle harmonic resolution',
    autumn:'melancholic autumn nostalgia, spacious pauses, bittersweet harmony',
    romance:'romantic late night atmosphere, intimate phrasing, mellow tones',
    bright:'playful anticipation, bright rhythmic accents, uplifting refrain',
    dramatic:'cinematic build, broad dynamics, expansive final chorus'
  };
  let generated=$('prompt').defaultValue, backup=null;
  function suggestion(){
    return [genres[val('genre')],moods[val('mood')],'natural dynamics','clear mix'].filter(Boolean).join(', ');
  }
  function showStyle(review){
    $('style-review').hidden=!review;
    $('style-preview').textContent=review?suggestion():'';
    $('style-note').textContent=review?'직접 쓴 문구를 유지했습니다. 아래 추천 문구를 적용할 수 있습니다.':'장르와 분위기를 고르면 아래 영문이 바뀝니다.';
    $('style-undo').hidden=backup===null||val('prompt')!==generated;
  }
  function applyStyle(){
    if(val('prompt').trim()&&val('prompt')!==generated)backup=val('prompt');
    generated=suggestion();
    $('prompt').value=generated;
    showStyle(false);
  }
  for(const key of ['genre','mood'])$(key).addEventListener('change',()=>{
    if(val('prompt').trim()&&val('prompt')!==generated)showStyle(true);
    else applyStyle();
  });
  $('style-apply').onclick=applyStyle;
  $('style-undo').onclick=()=>{
    if(backup===null||val('prompt')!==generated)return;
    $('prompt').value=backup;backup=null;showStyle(true);
  };
  $('prompt').addEventListener('input',()=>showStyle(!!val('prompt').trim()&&val('prompt')!==generated));
  let previousLyrics=null, appliedLyrics='',draftNumber=0;
  $('ai-write').hidden=!onPC;
  function previewLyrics(text,info){
    $('draft-text').value=text;
    $('draft-box').hidden=false;
    status('draft-status',info);
  }
  $('draft').onclick=()=>{
    if(!$('draft-box').hidden&&val('draft-text').trim()&&!window.confirm('현재 초안을 새 기본 초안으로 바꿀까요?'))return;
    const subject=val('theme').trim(), title=val('title').trim();
    const hook=title||subject.slice(0,16)||'집으로 가는 길';
    const theme=subject+' '+title;
    const scenes=[
      ['막차가 건너는 다리','창에 비친 내 얼굴','유리 위에 손을 얹고','오늘을 배웅하네','어깨에 걸친 하루를','의자에 내려놓고','작은 불빛 하나 따라','천천히 돌아가네','참 오래도 걸렸구나','내 마음이 나를 만나러','한 정거장 더 가면','따뜻한 불이 켜질 거야'],
      ['눈이 쌓인 정류장에','발자국이 나란해','내가 먼저 밟은 길을','네가 따라오던 밤','장갑 한 짝 나눠 끼고','주머니에 숨긴 손','그날보다 추운 밤은','다시 오지 않았지','가로등에 눈이 내려','우리 걷던 길이 보여','다시 너를 만난다면','조금 천천히 걸을래'],
      ['낡은 기타를 꺼내니','네 글씨가 보이네','서툰 코드 그 옆자리','웃는 얼굴 하나','문을 닫은 음악실에','저녁 해가 길었지','틀린 박자에 맞춰서','둘이 웃던 그 노래','잘 지내니 나의 친구','아직 이 노랠 기억하니','네가 쉬던 한 마디는','오늘도 비워 두었어']
    ];
    const start=/친구|청춘|기타/.test(theme)?2:/눈|겨울|사랑|그리움/.test(theme)?1:0;
    const lines=scenes[(start+draftNumber++)%scenes.length];
    const section=(name,words)=>'['+name+']\n'+words.join('\n');
    const verse=section('Verse 1',lines.slice(0,4)),second=section('Verse 2',lines.slice(4,8));
    const chorus=section('Chorus',[hook,...lines.slice(8)]);
    const duration=Number(val('duration'));
    const parts=duration<=30?[chorus]:duration<=70?[verse,chorus]:[verse,chorus,second,chorus];
    if(duration>=160)parts.push(section('Bridge',['끝내 하지 못한 말','한 소절에 실어 보내']),chorus);
    previewLyrics(parts.join('\n\n'),'기본 초안 · 다시 누르면 다른 장면을 보여드립니다.');
  };
  $('ai-write').onclick=async()=>{
    if(!onPC||$('ai-write').disabled)return;
    const spec={title:val('title').trim(),theme:val('theme').trim(),duration:Number(val('duration')),
      genre:$('genre').selectedOptions?.[0]?.textContent||'',mood:$('mood').selectedOptions?.[0]?.textContent||''};
    if(!spec.title&&!spec.theme)return status('draft-status','제목이나 주제를 먼저 입력하세요.',true);
    $('draft').disabled=$('ai-write').disabled=true;
    status('draft-status','내 PC에서 작사 중… 기존 가사는 그대로 유지됩니다.');
    try{
      const response=await fetch('/lyrics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(spec),redirect:'error',signal:AbortSignal.timeout(310000)});
      const data=await response.json();
      if(!response.ok||!data.lyrics)throw Error(data.error||'로컬 작사 서버를 확인하세요.');
      if(!$('draft-box').hidden&&val('draft-text').trim()&&!window.confirm('편집 중인 초안을 AI 초안으로 바꿀까요?'))return status('draft-status','기존 초안을 유지했습니다.');
      previewLyrics(data.lyrics,'AI 초안 · 가사를 확인한 후 적용하세요.');
    }catch(e){status('draft-status',e.message,true);}
    finally{$('draft').disabled=$('ai-write').disabled=false;}
  };
  $('use-draft').onclick=()=>{
    const text=val('draft-text').trim();
    if(!text||text===val('lyrics'))return;
    if(val('voice')==='instrumental')return status('draft-status','보컬을 선택한 뒤 적용하세요.',true);
    previousLyrics={text:val('lyrics'),language:val('language')};
    appliedLyrics=$('lyrics').value=text;
    $('language').value='ko';$('restore-lyrics').hidden=false;guidance();
    status('draft-status','한국어 가사 적용 완료 · 필요하면 이전 가사로 복원하세요.');
  };
  $('restore-lyrics').onclick=()=>{
    if(!previousLyrics||(val('lyrics')!==appliedLyrics&&!window.confirm('적용 후 수정한 내용을 이전 가사로 바꿀까요?')))return;
    $('lyrics').value=previousLyrics.text;$('language').value=previousLyrics.language;
    previousLyrics=null;$('restore-lyrics').hidden=true;guidance();status('draft-status','이전 가사를 복원했습니다.');
  };
  function guidance(){
    const n=Number(val('new-pitch'));
    $('key-hint').textContent=n?'요청 조성 기준 '+val('key')+' → '+shiftKey(val('key'),n)+' · 반주 포함, 원곡 별도 보관':'보컬 스타일은 생성 요청이며 실제 음역은 달라질 수 있습니다.';

    const song=val('voice')!=='instrumental', empty=!val('lyrics').trim();
    $('lyrics').required=song;
    $('lyric-tip').textContent=song?(empty?'필수 · 여기에 가사를 입력하세요':'입력됨'):'연주곡은 가사를 사용하지 않습니다';
    $('example').hidden=!song||!empty;
    $('choice').textContent=[$('model').selectedOptions?.[0]?.textContent,val('bpm')+' BPM',val('key'),$('language').selectedOptions?.[0]?.textContent,val('format').toUpperCase(),$('thinking').checked?'LM 사용':''].filter(Boolean).join(' · ');
    if(active&&active.base!==location.origin+'/api')$('engine-options').open=true;
    if(!busy){
      const ready=active&&available.includes(val('model'));
      $('modelState').textContent=!ready?(onPC?'준비 시 모델을 내려받을 수 있습니다':active?'세부 설정에서 모델을 불러오세요':'연결 설정에서 엔진을 연결하세요'):libraryLoading?'보관함 여는 중…':song&&empty?'가사를 입력하거나 시험 가사를 넣으세요':'작곡 준비 완료';
    }
  }
  $('song').addEventListener('input',guidance);
  $('song').addEventListener('change',guidance);
  $('song').addEventListener('invalid',e=>{
    if($('options').contains(e.target))$('options').open=true;
  },true);
  $('example').onclick=()=>{
    if(val('lyrics').trim())return;
    $('lyrics').value='[Verse]\n바람이 불어오는 길목에\n그대의 흔적이 남아 있어\n\n[Chorus]\n여전히 그 자리에서\n그대를 기다립니다';
    guidance();$('lyrics').focus?.();
  };
  $('short').onclick=()=>{$('duration').value='30';};
  $('full').onclick=()=>{$('duration').value='220';};
  $('prepare').onclick=async()=>{
    if(busy||!onPC)return;
    if(val('endpoint')!==location.origin+'/api'){
      $('engine-options').open=true;
      status('connection','사용자 지정 주소는 연결 설정에서 직접 연결하세요.',true);return;
    }
    if(!active)await $('connect').onclick();
    if(active&&!busy&&!available.includes(val('model')))await $('load').onclick();
    if(!active||!available.includes(val('model')))$('engine-options').open=true;
  };
  function buttons(){
    $('new-pitch').disabled=busy;
    $('rekey').disabled=busy||libraryLoading||!selectedTrack;
const ready=active&&available.includes(val('model'));$('connect').disabled=busy;$('load').disabled=busy||!active||ready;$('generate').disabled=busy||!ready||libraryLoading;$('stop').disabled=!controller;$('model').disabled=busy;$('endpoint').disabled=busy;$('token').disabled=busy;$('prepare').hidden=!onPC||!!ready;
    $('prepare').disabled=busy;
    $('prepare').textContent=busy?'준비 중…':'작곡 준비';
    $('generate').hidden=onPC&&!ready;
    $('stop').hidden=!controller;
    if(busy)$('modelState').textContent='';
    guidance();
  }
  let startupEpoch=0;
  function cancelStartup(){startupEpoch++;$('engine-startup').hidden=true;}
  function reset(){cancelStartup();active=null;available=[];status('connection','연결 정보가 변경되었습니다. 다시 연결을 확인하세요.');buttons();}
  $('endpoint').addEventListener('input',reset);$('token').addEventListener('input',reset);$('model').addEventListener('change',buttons);
  async function request(config,path,body,signal,timeout=60000,blob=false,raw=false){
    const headers={};if(config.token) headers.Authorization='Bearer '+config.token;if(body!==undefined)headers['Content-Type']='application/json';
    const local=new AbortController(), abort=()=>local.abort(); if(signal?.aborted)abort(); else signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,timeout);
    try{const r=await fetch(config.base+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),signal:local.signal,redirect:'error',cache:'no-store'});if(!r.ok)throw Error('서버 오류 HTTP '+r.status);if(blob)return await r.blob();const json=await r.json();return raw?json:unwrap(json);}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  // Only poll an existing job again. Never retry the submission itself.
  async function pollJob(config,taskId,signal,deadline){
    for(let attempt=0;;attempt++){
      signal.throwIfAborted();
      try{return await request(config,'/query_result',{task_id_list:[taskId]},signal);}
      catch(err){
        const transient=['TypeError','AbortError','TimeoutError'].includes(err.name)||/HTTP (408|429|502|503|504)$/.test(err.message);
        const delay=2500*2**attempt;
        if(signal.aborted||!transient||attempt>=3||Date.now()+delay>=deadline)throw err;
        status('progress','연결 재시도 '+(attempt+1)+'/3 · 작곡을 다시 시작하지 마세요. 작업 '+taskId);
        await pause(delay,signal);
      }
    }
  }
  async function refresh(config){const health=await request(config,'/health');const inventory=await request(config,'/v1/models',undefined,undefined,60000,false,true);available=loadedModels(inventory,health);buttons();}
  $('connect').onclick=async()=>{cancelStartup();busy=true;active=null;available=[];buttons();status('connection','연결 확인 중…');try{const config={base:apiBase(val('endpoint')),token:val('token').trim()};await refresh(config);active=config;status('connection','ACE-Step 연결됨 · '+(available.join(', ')||'엔진 연결 성공 · 모델 초기화 필요'));}catch(e){status('connection','연결 실패: '+e.message+'\nACE-Step 서버를 실행하세요. 브라우저가 로컬 연결을 막으면 내 PC 스튜디오를 사용하세요.',true);}finally{busy=false;buttons();}};
  $('load').onclick=async()=>{const config=active, model=val('model');if(!config||busy)return;cancelStartup();busy=true;buttons();status('connection','모델 다운로드/초기화 중: '+model+' (수 분 이상 소요될 수 있습니다)');try{const r=await request(config,'/v1/init',{model,slot:1},undefined,1800000);await refresh(config);if((r?.loaded_model&&r.loaded_model!==model)||!available.includes(model))throw Error('선택한 모델의 로딩을 확인하지 못했습니다.');status('connection','모델 준비 완료: '+model);}catch(e){available=[];status('connection','모델 초기화 실패: '+e.message+'\nVRAM·모델 설치 상태를 확인하고 다시 연결하세요.',true);}finally{busy=false;buttons();}};
  $('stop').onclick=()=>{if(controller){controller.abort();status('progress','화면 대기만 중단했습니다. 서버에서 이미 시작한 작업은 계속될 수 있습니다.');}};
  function pause(ms,signal){return new Promise((resolve,reject)=>{if(signal.aborted){reject(Error('중단'));return;}const stop=()=>{clearTimeout(t);reject(Error('중단'));};const t=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);signal.addEventListener('abort',stop,{once:true});});}
  window.getDawSong=()=>selectedTrack?recordFromTrack(selectedTrack):null;
  function filterTracks(){
    const search=val('search-song').trim().normalize().toLowerCase();
    const album=val('filter-album');
    let count=0;
    for(const t of tracks){
      const match=(!album||t.album===album)&&(!$('stars-only').checked||t.favorite)&&
        (!search||[t.name,t.album,t.request.lyrics,t.request.prompt].join(' ').normalize().toLowerCase().includes(search));
      t.article.hidden=!match;
      if(match)count++;else if(!t.audio.paused)t.audio.pause();
    }
    $('resultCount').textContent=(count===tracks.length?'':count+' / ')+tracks.length+'곡';
    $('emptyResults').hidden=count>0;
    $('emptyResults').textContent=tracks.length?'조건에 맞는 곡이 없습니다. 기존 곡 전체를 눌러 보세요.':'다른 곡 불러오기로 시작하세요.';
    if(selectedTrack?.article.hidden){
      selectedTrack.button.setAttribute('aria-pressed','false');selectedTrack.article.classList.toggle('selected',false);
      selectedTrack=null;$('rekey').disabled=true;
    }
    $('daw-song').textContent=selectedTrack?.name||'위 목록에서 곡을 선택하세요.';
    if(album||$('stars-only').checked)$('shelf-options').open=true;
    $('shelf-choice').hidden=!selectedTrack;
    $('hub-title').textContent=selectedTrack?.name||'곡을 선택하세요';
    $('shelf-name').textContent=selectedTrack?'선택 · '+selectedTrack.name:'';
    $('tempo-edit').hidden=!selectedTrack?.request.localFile;
    $('detailEmpty').hidden=!!selectedTrack;
    $('songDetail').hidden=!selectedTrack;
  }
  function resetFilters(){
    $('search-song').value='';$('filter-album').value='';$('stars-only').checked=false;filterTracks();
  }
  $('search-song').addEventListener('input',filterTracks);
  $('filter-album').addEventListener('change',filterTracks);
  $('stars-only').addEventListener('change',filterTracks);
  $('clear-search').onclick=resetFilters;
  function mountHub(){
    const main=$('workspace'),home=$('song-library').parentElement,daw=$('daw');
    const classic=$('classic-frame'),voice=$('voice-work'),msg=$('hub-msg');
    const pages={home:[home],compose:[$('song'),$('engine-options')],mix:[$('pro')],voice:[$('voice-room')],classic:[$('classic-room')],export:[daw]};
    const tabs=['find-songs','pc-easy','open-score','open-band','open-voice','pc-full','open-player','pc-finish'];
    let classicId=null,port=null,timer,waiting=null,voiceRun=null,snapshot='',rendering=false;
    main.append(daw);
    $('master-shelf').hidden=false;
    for(const prefix of ['classic','voice']){
      const shell=$(prefix+'-frame-shell');
      $(prefix+'-frame-expand').onclick=()=>{
        const height=shell.getBoundingClientRect().height;
        shell.style.height=Math.min(3000,Math.max(height+320,window.innerHeight+160))+'px';
      };
      $(prefix+'-frame-reset').onclick=()=>{
        shell.style.width='';shell.style.height='';
      };
    }
    function note(text=''){msg.textContent=text;msg.hidden=!text;}
    function page(room,tab){
      $('mg-home').hidden=true;main.hidden=false;
      note();
      if(main.dataset.room==='mix'&&room!=='mix')window.proMixer?.pause();
      if(room!=='classic')port?.postMessage({action:'pause'});
      for(const f of [voice,$('flow-frame')]){
        if(f.contentDocument&&!pages[room].some(el=>el.contains(f)))
          for(const audio of f.contentDocument.querySelectorAll('audio'))audio.pause();
      }
      if(room!=='home')for(const t of tracks)if(!t.audio.paused)t.audio.pause();
      main.dataset.room=room;
      for(const p of Object.values(pages).flat()){
        p.toggleAttribute('data-active',pages[room].includes(p));
        if(pages[room].includes(p))p.hidden=false;
      }
      for(const id of tabs){
        $(id).removeAttribute('aria-pressed');
        if(tab===id)$(id).setAttribute('aria-current','page');else $(id).removeAttribute('aria-current');
      }
      window.scrollTo(0,0);
    }
    function need(){
      if(selectedTrack)return true;
      $('find-songs').click();note('먼저 곡 제목을 누르거나 PC에서 곡을 불러오세요.');return false;
    }
    function file(t){
      return new File([t.blob],safeName(t.name)+'.'+t.request.audio_format,
        {type:({wav:'audio/wav',flac:'audio/flac',mp3:'audio/mpeg'})[t.request.audio_format]});
    }
    function compose(){page('compose','pc-easy');}
    const find=$('find-songs').onclick;
    $('find-songs').onclick=()=>{page('home','find-songs');find();};
    $('pc-easy').onclick=compose;
    $('quick-import').onclick=()=>{page('home','find-songs');$('import-file').click();};
    $('pc-lyrics').onclick=()=>{$('writer').open=true;};
    window.showMixer=()=>{page('mix','pc-full');$('pro').open=true;};
    $('pc-full').onclick=()=>{
      window.showMixer();
      if(!selectedTrack)return;
      if(!window.proMixer.hasTracks())$('pro-song').click();
      else note('작업 중인 믹스를 유지했습니다. 선택곡으로 교체하려면 ‘선택곡 다시 열기’를 누르세요.');
    };
    function arrange(zip){
      if(!need())return;
      if(!selectedTrack.bpm){page('home','find-songs');note('편곡 BPM을 입력하고 적용하세요.');$('song-bpm').focus();return;}
      page('export',zip?'pc-finish':'open-band');daw.open=true;
      $('daw-run').classList.toggle('primary',!zip);
      $('daw-finish').classList.toggle('primary',zip);
      note(zip?'완성 ZIP 만들기를 누르면 믹싱과 마스터링까지 진행합니다.':'편곡 스타일을 고르고 Cubase 파일 만들기를 누르세요.');
    }
    $('pc-finish').onclick=()=>arrange(true);
    $('open-band').onclick=()=>arrange(false);
    function clearClassic(){
      clearTimeout(timer);port?.close();port=null;classicId=null;waiting=null;
      classic.removeAttribute('srcdoc');
    }
    window.addEventListener('message',e=>{
      if(!waiting||e.source!==classic.contentWindow||e.origin!=='null'||e.data!=='mg-classic-ready'||!e.ports[0]||port)return;
      const {t,tab}=waiting;
      if(t.id!==selectedTrack?.id){clearClassic();return;}
      port=e.ports[0];
      port.onmessage=({data})=>{
        if(data!=='loaded'){clearClassic();status('classic-message','연결 실패 · 악보 제작을 다시 눌러 주세요.',true);return;}
        clearTimeout(timer);classicId=t.id;waiting=null;
        status('classic-message',tab==='t3'?'곡과 가사를 연결했습니다. 분석 완료 후 재생을 누르세요.':'곡과 가사를 연결했습니다. 악보 만들기 또는 반주기를 선택하세요.');
      };
      port.postMessage({file:t.blob,title:t.name,filename:file(t).name,lyrics:t.request.lyrics||'',tab});
    });
    async function openClassic(tab){
      if(!need()||waiting)return;
      const t=selectedTrack;
      if(classicId&&classicId!==t.id&&!confirm('다른 곡으로 바꾸면 현재 악보 편집이 초기화됩니다. 저장 후 계속하세요.'))return;
      page('classic',tab==='t3'?'open-player':'open-score');$('classic-title').textContent=t.name;
      $('stem-midi-pc').hidden=tab==='t3';
      if(classicId===t.id){port.postMessage({action:'tab',tab});return;}
      clearClassic();const job=waiting={t,tab};
      status('classic-message','기존 작업실을 여는 중…');
      try{
        if(!snapshot){
          const r=await fetch('/classic',{headers:{'X-Melody-Classic':'1'},redirect:'error',signal:AbortSignal.timeout(12000)});
          if(!r.ok)throw Error('로컬 서버를 재시작하세요.');
          snapshot=(await r.text()).replace('</head>',`<style id="mg-pc-workspace-fit">
nav,main,footer{max-width:none;width:100%;min-width:0}
main{padding-left:clamp(6px,1vw,16px);padding-right:clamp(6px,1vw,16px)}
section,.ae-wrap,.ae-grid>*{min-width:0;max-width:100%}
.ae-grid{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr)}
.ae-piano,.ae-roll-wrap,.studio-roll-scroll,#scoreBox{min-width:0;max-width:100%}
.ae-input{min-width:min(160px,100%);max-width:100%}
.ae-ai{min-width:0;overflow-wrap:anywhere}
@media(max-width:1100px){.ae-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:760px){.foldrow .rstyle{min-width:0;max-width:100%}.studio-events{grid-template-columns:repeat(auto-fill,minmax(min(185px,100%),1fr))}}
</style></head>`);
        }
        if(waiting!==job||selectedTrack?.id!==t.id){clearClassic();return;}
        timer=setTimeout(()=>{clearClassic();status('classic-message','연결 시간 초과 · 악보 제작을 다시 누르세요.',true);},15000);
        classic.srcdoc=snapshot;
      }catch(e){clearClassic();status('classic-message','열기 실패 · '+e.message,true);}
    }
    $('open-score').onclick=$('classic-score').onclick=()=>openClassic('t1');
    $('open-player').onclick=$('classic-play').onclick=()=>openClassic('t3');
    async function saveMix(blob,title,source){
      if(!blob?.size||blob.size>150*1024*1024)throw Error('완성 WAV를 직접 저장하세요. 보관함은 150MB까지 지원합니다.');
      const id=newTrackId();
      const request={localFile:true,source_id:source?.id||'',prompt:source?.request.prompt||'',lyrics:source?.request.lyrics||'',
        audio_format:'wav',audio_duration:Math.round((blob.size-44)/176400)};
      await addTrack({id,name:title,model:'완성본',blob,request,bpm:source?.bpm||null,key:source?.key||'조성 미확인',
        createdAt:new Date().toISOString(),elapsedMs:null});
      page('home','find-songs');$('results').scrollTop=0;
      note(tracks.find(t=>t.id===id)?.saved?'완성본을 별도 곡으로 저장했습니다.':'현재 창에서만 사용할 수 있습니다. WAV를 저장하세요.');
    }
    $('master-shelf').onclick=async()=>{
      const m=window.proMixer.master();if(!m||rendering)return;
      rendering=true;
      try{await saveMix(m.blob,m.title+' · 마스터',m.source);}
      catch(e){note(e.message);}finally{rendering=false;}
    };
    let permissionTrack=null;
    function voiceReady(){
      const permission=voice.contentWindow?.voicePermission?.get();
      $('voice-permission').checked=!!permission?.checked;
      $('voice-permission').disabled=!!voiceRun||!permission||permission.disabled;
      $('voice-start').disabled=!!voiceRun||!voice.contentWindow?.reserveLocalMix||!permission?.checked||permission.disabled||!permission.ready;
      $('voice-permission-hint').textContent=voiceRun?'제작 중':permission?.hint||'Applio 연결 대기 중';
    }
    $('voice-permission').onchange=()=>{
      voice.contentWindow?.voicePermission?.set($('voice-permission').checked);
      voiceReady();
    };
    voice.addEventListener('voice-permission',voiceReady);
    function voiceProgress(state,completed,message){
      const p=$('voice-progress-panel');
      p.hidden=false;p.dataset.state=state;
      $('voice-progress-bar').value=completed;
      $('voice-progress-count').textContent=completed+'/5 단계 완료';
      $('voice-progress-stage').textContent=message;
    }
    voice.addEventListener('load',voiceReady);
    $('open-voice').onclick=()=>{
      if(!need())return;
      if(selectedTrack.blob.size>100*1024*1024){note('Applio 목소리 대체는 100MB 이하만 지원합니다.');return;}
      page('voice','open-voice');
      if(!voice.getAttribute('src'))voice.src='voice.html?pipeline';
      if(!voiceRun&&permissionTrack!==selectedTrack.id){
        permissionTrack=selectedTrack.id;
        voice.contentWindow?.voicePermission?.set(false);
      }
      voiceReady();
      if(!voiceRun){
        $('voice-progress-panel').hidden=true;
        status('voice-msg','대상 · '+selectedTrack.name+' · 모델을 확인한 뒤 시작하세요.');
      }
    };
    $('voice-cancel').onclick=()=>{
      if(!voiceRun)return;
      voiceRun.abort();
      $('voice-cancel').disabled=true;
      voiceProgress('cancelled',Number($('voice-progress-bar').value),'중단 요청 중 · 서버 작업은 계속될 수 있습니다.');
    };
    $('voice-start').onclick=async()=>{
      if(voiceRun||!need())return;
      const t=selectedTrack,signal=(voiceRun=new AbortController()).signal;
      $('voice-cancel').disabled=false;voiceReady();
      let job,completed=0;
      voiceProgress('running',0,'1/5 · 모델 및 원본 확인 중');
      try{
        job=voice.contentWindow.reserveLocalMix(signal,text=>{
          status('voice-msg',t.name+' · '+text);
          if(signal.aborted)return;
          const stage=/^([2-5])\/5 · (.+)$/.exec(text);
          if(stage){
            completed=Math.max(completed,Number(stage[1])-1);
            voiceProgress('running',completed,text);
          }
        });
        const blob=await job.process(file(t));
        signal.throwIfAborted();
        if(!blob?.size)throw Error('완성 음원이 없습니다.');
        $('voice-cancel').disabled=true;
        voiceProgress('running',completed,'완성곡 보관함 저장 중');
        await saveMix(blob,t.name+' · 보컬 믹스',t);
        voiceProgress('done',5,'제작 완료 · 완성곡이 보관함에 추가되었습니다.');
      }catch(e){
        status('voice-msg',e.message,true);
        voiceProgress(signal.aborted?'cancelled':'error',completed,signal.aborted?'중단됨 · 서버에서 시작한 작업은 계속될 수 있습니다.':'처리 실패 · '+e.message);
      }
      finally{job?.release();voiceRun=null;$('voice-cancel').disabled=true;voiceReady();}
    };
    const landing=$('mg-home');
    function root(){
      page('home','find-songs');
      main.hidden=true;landing.hidden=false;
      window.scrollTo(0,0);
    }
    const rooms={compose:'pc-easy',score:'open-score',arrange:'open-band',voice:'open-voice',
      mix:'pc-full',player:'open-player',songs:'find-songs'};
    for(const [name,button] of Object.entries(rooms)){
      $('tile-'+name).onclick=e=>{
        e.preventDefault();
        landing.hidden=true;main.hidden=false;
        if(name==='songs')page('home','find-songs');
        else $(button).onclick();
      };
    }
    $('mg-open').onclick=()=>{
      landing.hidden=true;main.hidden=false;
      page('home','find-songs');scoreAfterImport=true;$('import-file').click();
    };
    $('import-file').addEventListener('cancel',()=>{if(scoreAfterImport){scoreAfterImport=false;root();}});
    $('mg-open').disabled=libraryLoading||importing;
    const updateButton=$('check-release');
    updateButton.onclick=async()=>{
      const info=$('release-note'),local=2027010121;
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
      info.hidden=false;info.textContent='배포 버전을 확인하고 있습니다…';updateButton.disabled=true;
      try{
        const res=await fetch('https://gegujang.github.io/melody-gongbang/ace-studio/pc-release.json',
          {credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:controller.signal});
        if(!res.ok)throw Error();
        const {version}=await res.json();
        if(!Number.isSafeInteger(version)||version<2026010100||version>9999999999)throw Error();
        info.textContent='현재 버전 '+local+' · ';
        if(version<=local){info.textContent+='사용 가능한 새 버전이 없습니다.';return;}
        const link=document.createElement('a');
        link.textContent='새 버전 '+version+' 설치 안내 ↗';
        link.href='https://gegujang.github.io/melody-gongbang/preview/?v='+version+'#install';
        link.target='_blank';link.rel='noopener noreferrer';
        info.append(link,' · 작업을 저장하고 작업실을 종료한 뒤 설치하세요.');
      }catch{info.textContent='버전을 확인하지 못했습니다. 인터넷 연결을 확인하세요. 현재 버전은 그대로 사용할 수 있습니다.';}
      finally{clearTimeout(timer);updateButton.disabled=false;}
    };
    $('welcome-exit').onclick=()=>exit.onclick();
    // Official site opens separately so ongoing local edits and playback survive.
    const webHome=$('studio-home');
    webHome.href='https://melodygongbang.com/';
    webHome.target='_blank';webHome.rel='noopener noreferrer';
    webHome.title='공식 웹 홈페이지 (새 탭)';
    const exit=$('pc-exit');
    exit.hidden=false;
    exit.onclick=async()=>{
      if(busy||voiceRun||importing||voice.contentWindow?.voiceQualityBusy?.()){landing.hidden=true;main.hidden=false;note('진행 중인 작업이 끝나면 종료하세요.');return;}
      if(!window.confirm('모든 창의 작업을 저장했나요? 이 작업실과 여기서 시작한 작곡 엔진을 종료합니다. 다른 창의 작업도 중단될 수 있습니다.'))return;
      exit.disabled=true;
      try{
        const res=await fetch('/studio-exit',{method:'POST',headers:{'X-Melody-Exit':'1'}});
        if(!res.ok)throw Error();
        landing.hidden=true;main.hidden=true;
        document.querySelector('header').textContent='작업실을 종료했습니다. 이 탭을 닫아 주세요.';
      }catch{landing.hidden=true;main.hidden=false;exit.disabled=false;note('종료를 확인할 수 없습니다. 작업실 상태를 확인하세요.');}
    };
    const room=location.hash;
    if(['#compose','#voice','#songs'].includes(room))page('home','find-songs');
    else root();
    if(room==='#compose')compose();
    if(room==='#voice')readyLibrary.then(()=>{
      if(main.dataset.room!=='home')return;
      if(selectedTrack)$('open-voice').onclick();
      else note('목소리를 바꿀 노래를 곡 불러오기로 추가한 뒤 목소리 대체를 누르세요.');
    });
  }
  if(onPC)window.addEventListener('DOMContentLoaded',mountHub);
  function openShelf(){
    $('song-library').scrollIntoView?.({block:'start'});
    if(!importing)$('search-song').focus?.({preventScroll:true});
  }
  $('find-songs').onclick=$('show-saved').onclick=()=>{resetFilters();$('shelf-options').open=false;$('results').scrollTop=0;openShelf();};
  $('shelf-export').hidden=!onPC;
  $('shelf-export').onclick=()=>$('pc-finish').click();
  let importing=false,scoreAfterImport=false;
  function importLock(){
    $('mg-open').disabled=$('quick-import').disabled=$('import-song').disabled=libraryLoading||importing;
  }
  $('quick-import').onclick=$('import-song').onclick=()=>$('import-file').click();
  $('import-file').onchange=async()=>{
    const picker=$('import-file'),file=picker.files?.[0];picker.value='';
    if(!file||importing||libraryLoading)return;
    const toScore=scoreAfterImport;scoreAfterImport=false;
    importing=true;importLock();openShelf();
    try{
      const format=file.name.split('.').pop().toLowerCase();
      if(!['mp3','wav','flac'].includes(format)||!file.size||file.size>150*1024*1024)
        throw Error('150MB 이하 MP3, WAV, FLAC 파일을 선택하세요.');
      status('import-info','음원 확인 중 · '+file.name);
      const buffer=await DSP.decodeFile(file,22050);
      const duration=buffer.duration;
      if(!Number.isFinite(duration)||duration<4||duration>360||buffer.numberOfChannels>2)
        throw Error('4초~6분 길이의 모노 또는 스테레오 파일을 선택하세요.');
      let bpm=null;
      if(duration>=6){
        status('import-info','빠르기 분석 중…');
        try{
          const mono=await DSP.resampleMono(buffer,22050);
          const spec=await DSP.stftMag(mono.subarray(0,22050*90),2048,512);
          const env=DSP.onsetEnvelope(spec,22050,2048);
          const guess=DSP.tempoFine(env,22050/512);
          if(guess.bpm>=30&&guess.bpm<=300&&env.some(v=>v>0))bpm=Math.round(guess.bpm*10)/10;
        }catch{ /* The tempo can be supplied manually after import. */ }
      }
      const name=file.name.replace(/\.[^.]+$/,'').trim()||'내 음악';
      const request={localFile:true,tempoSource:bpm?'estimate':'unknown',prompt:'',lyrics:'',audio_format:format,audio_duration:Math.round(duration)};
      await addTrack({id:newTrackId(),name,model:'내 파일',bpm,key:'조성 미확인',blob:file.slice(0,file.size,file.type),
        request,createdAt:new Date().toISOString(),elapsedMs:null});
      $('results').scrollTop=0;
      if(toScore&&$('workspace').dataset.room==='home'&&$('mg-home').hidden)$('open-score').onclick();
      status('import-info',name+' 불러옴 · '+(bpm?'추정 BPM을 확인하세요.':'편곡하려면 BPM을 입력하세요.'));
    }catch(e){status('import-info','불러오기 실패 · '+(e.name==='EncodingError'?'재생 가능한 음원인지 확인하세요.':e.message),true);}
    finally{importing=false;importLock();}
  };
  $('apply-tempo').onclick=async()=>{
    const t=selectedTrack,bpm=Number(val('song-bpm'));
    if(!t?.request.localFile||t.saving||t.removing||t.editing)return;
    if(!Number.isFinite(bpm)||bpm<30||bpm>300)return status('tempo-note','30~300 BPM 사이로 입력하세요.',true);
    const changes={bpm,request:{...t.request,bpm,tempoSource:'manual'}};
    if(t.saved)await organize(t,changes);
    else Object.assign(t,changes);
    updateTrackMeta(t);
    if(selectedTrack===t){
      status('tempo-note',t.bpm===bpm?'편곡에 적용됨':'저장 실패 · 기존 빠르기 유지',t.bpm!==bpm);
      $('song-bpm').value=t.bpm??'';
    }
  };
  function rebuildAlbums(){
    const select=$('filter-album'),previous=select.value;
    const names=[...new Set(tracks.map(t=>t.album).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
    select.textContent='';select.add(new Option('모든 앨범',''));
    for(const name of names)select.add(new Option(name,name));
    select.value=names.includes(previous)?previous:'';
  }
  function labelTrack(t){
    t.button.textContent=(t.favorite?'★ ':'')+t.name;
    t.star.textContent=t.favorite?'★ 즐겨찾기 해제':'☆ 즐겨찾기';
    t.star.setAttribute('aria-pressed',String(t.favorite));
    t.albumTag.textContent=t.album?'앨범 · '+t.album:'';
    t.albumTag.hidden=!t.album;
  }
  async function organize(t,changes){
    if(!t||t.removing||t.saving||t.editing||!tracks.includes(t))return;
    if(!t.saved||!libraryDb)return status('libraryStatus','브라우저에 저장된 곡만 분류할 수 있습니다. 음원을 먼저 내려받으세요.',true);
    t.editing=true;t.remove.disabled=t.star.disabled=true;
    try{
      await songLibraryOperation(libraryDb,'readwrite',store=>store.put({...recordFromTrack(t),...changes}));
      Object.assign(t,changes);labelTrack(t);rebuildAlbums();filterTracks();
      status('organize-info','저장 완료 · '+t.name+(t.album?' · '+t.album:''));
    }catch(e){status('organize-info','변경을 저장할 수 없습니다. 기존 분류를 유지했습니다.',true);}
    finally{t.editing=false;t.remove.disabled=t.star.disabled=false;}
  }
  $('save-album').onclick=()=>organize(selectedTrack,{album:val('album-name').trim().slice(0,60)});
  function refreshResults(){rebuildAlbums();filterTracks();}
  function updateTrackMeta(track){
    const d=track.duration===null?(track.request.localFile?'':'요청 ')+track.request.audio_duration+'초':elapsedLabel(track.duration*1000);
    const label=track.model+' · '+(track.bpm?track.bpm+' BPM':'BPM 미확인')+' · '+track.key+' · '+d+' · '+track.request.audio_format.toUpperCase();
    track.meta.textContent=label;
    if(selectedTrack===track)$('detailMeta').textContent=label;
  }
  function selectTrack(track){
    if(!tracks.includes(track))return;
    if(selectedTrack!==track)$('album-name').value=track.album;
    if(selectedTrack!==track){
      $('song-bpm').value=track.bpm??'';
      $('tempo-note').textContent=track.request.tempoSource==='estimate'?'자동 추정 · 필요하면 수정하세요.':track.bpm?'':'빠르기 입력 필요';
      $('song-text').hidden=!track.request.prompt&&!track.request.lyrics;
      $('import-info').textContent='';
      for(const other of tracks)if(other!==track&&!other.audio.paused)other.audio.pause();
    }
    selectedTrack=track;
    try{localStorage.setItem('mg-song-id',track.id);}catch{}
    $('rekey').disabled=busy||libraryLoading;
    $('rekey').textContent=track.request.transpose?'원곡 선택 후 보정 가능':'재작곡 없이 보정본 만들기';

    for(const t of tracks){
      t.article.classList.toggle('selected',t===track);
      t.button.setAttribute('aria-pressed',String(t===track));
    }
    $('detailTitle').textContent=track.name;
    $('detailPrompt').textContent=track.request.prompt;
    $('detailLyrics').textContent=track.request.lyrics;
    $('detail-feedback').textContent='';
    updateTrackMeta(track);
    refreshResults();
  }
  async function removeTrack(track){
    let idx=tracks.indexOf(track);
    if(idx<0||track.saving||track.removing||track.editing)return;
    if(!window.confirm('이 곡을 브라우저 보관함에서 삭제할까요? 다운로드한 파일은 삭제되지 않습니다.'))return;
    track.removing=true;track.remove.disabled=true;
    try{
      if(track.saved){
        if(!libraryDb)throw Error('보관함에 연결할 수 없습니다.');
        await songLibraryOperation(libraryDb,'readwrite',store=>store.delete(track.id));
      }
    }catch(e){
      track.removing=false;track.remove.disabled=false;
      status('libraryStatus','곡 삭제 실패: '+e.message,true);return;
    }
    idx=tracks.indexOf(track);
    if(idx<0)return;
    track.audio.pause();track.audio.removeAttribute('src');track.audio.load();
    URL.revokeObjectURL(track.url);track.article.remove();tracks.splice(idx,1);
    if(selectedTrack===track){
      selectedTrack=null;$('rekey').disabled=true;
      if(tracks.length)selectTrack(tracks[Math.min(idx,tracks.length-1)]);
    }
    refreshResults();
    refreshLibraryStatus();
  }
  function safeName(name){return name.replace(/[\\/:*?"<>|]/g,'_');}
  function refreshLibraryStatus(){
    if(libraryLoading)return;
    const saved=tracks.filter(t=>t.saved).length,pending=tracks.filter(t=>t.saving).length;
    const unsaved=tracks.length-saved-pending;
    if(!libraryDb){status('libraryStatus','브라우저 저장을 사용할 수 없습니다. 현재 창의 곡을 다운로드해 주세요.',true);return;}
    status('libraryStatus',saved+'곡 저장됨'+(pending?' · '+pending+'곡 저장 중':'')+(unsaved?' · '+unsaved+'곡 미저장 (다운로드 권장)':''),unsaved>0);
  }
  function setTrackStorage(track,state){
    track.saved=state==='saved';track.saving=state==='saving';
    track.storage.textContent=state==='saved'?'브라우저에 저장됨':state==='saving'?'보관함에 저장 중…':'현재 창에만 있음 · 다운로드 권장';
    track.storage.dataset.error=String(state==='session');
    track.remove.disabled=track.saving||track.removing;
    track.star.disabled=track.saving||track.removing;
    refreshLibraryStatus();
  }
  function recordFromTrack(t){
    return {album:t.album,favorite:t.favorite,id:t.id,name:t.name,model:t.model,bpm:t.bpm,key:t.key,request:{...t.request},createdAt:t.createdAt,elapsedMs:t.elapsedMs,blob:t.blob};
  }
  async function persistTrack(track){
    if(!libraryDb){setTrackStorage(track,'session');return;}
    setTrackStorage(track,'saving');
    try{
      await songLibraryOperation(libraryDb,'readwrite',store=>store.put(recordFromTrack(track)));
      setTrackStorage(track,'saved');
    }catch(e){setTrackStorage(track,'session');}
  }
  function newTrackId(){return typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():
    Date.now().toString(36)+'-'+(++sequence)+'-'+Math.random().toString(36).slice(2);}
  function addTrack(record,restored=false){
    if(tracks.some(t=>t.id===record.id))return;
    const {name,request}=record;
    const article=document.createElement('article'),button=document.createElement('button'),meta=document.createElement('p'),
      storage=document.createElement('p'),audio=document.createElement('audio'),actions=document.createElement('div'),save=document.createElement('a'),remove=document.createElement('button');
    const track={...record,request:Object.freeze({...request}),duration:null,url:URL.createObjectURL(record.blob),
      article,button,meta,storage,audio,remove,saved:false,saving:false,removing:false};
    button.type='button';button.className='track-title';button.textContent=name;button.setAttribute('aria-pressed','false');
    button.addEventListener('click',()=>selectTrack(track));
    article.addEventListener('click',e=>{if(!e.target.closest('button,a,audio'))selectTrack(track);});
    meta.className='track-meta';storage.className='track-storage';
    audio.controls=true;audio.preload='metadata';audio.src=track.url;audio.setAttribute('aria-label',name+' 재생');
    audio.addEventListener('play',()=>{
      selectTrack(track);
      for(const other of tracks)if(other!==track&&!other.audio.paused)other.audio.pause();
    });
    audio.addEventListener('loadedmetadata',()=>{
      if(Number.isFinite(audio.duration)){track.duration=audio.duration;updateTrackMeta(track);}
    });
    actions.className='track-actions';
    save.href=track.url;save.download=safeName(name)+'.'+request.audio_format;save.className='linkbtn track-action';save.textContent=request.audio_format.toUpperCase()+' 저장';
    remove.type='button';remove.className='track-action track-remove';remove.textContent='보관함에서 삭제';remove.setAttribute('aria-label',name+' 보관함에서 삭제');
    remove.addEventListener('click',()=>removeTrack(track));
    track.album=typeof record.album==='string'?record.album:'';
    track.favorite=record.favorite===true;
    track.albumTag=document.createElement('small');
    track.star=document.createElement('button');track.star.type='button';track.star.className='track-action';
    track.star.onclick=()=>organize(track,{favorite:!track.favorite});
    labelTrack(track);
    actions.append(save,remove,track.star);article.append(button,meta,audio,actions,storage,track.albumTag);
    tracks.unshift(track);$('results').prepend(article);updateTrackMeta(track);
    if(!restored){resetFilters();selectTrack(track);}
    if(restored)setTrackStorage(track,'saved');
    else return persistTrack(track);
  }
  async function restoreLibrary(){
    try{
      libraryDb=await openSongLibrary(typeof indexedDB==='undefined'?null:indexedDB);
      const records=await songLibraryOperation(libraryDb,'readonly',store=>store.getAll());
      records.filter(validSavedSong).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).forEach(r=>addTrack(r,true));
      let last;try{last=localStorage.getItem('mg-song-id');}catch{}
      if(tracks.length)selectTrack(tracks.find(t=>t.id===last)||tracks[0]);
    }catch(e){if(libraryDb)libraryDb.close();libraryDb=null;}
    finally{libraryLoading=false;importLock();refreshResults();refreshLibraryStatus();buttons();}
  }
  async function copyDetail(key){
    const track=selectedTrack;if(!track)return;
    try{
      await navigator.clipboard.writeText(track.request[key]);
      if(selectedTrack===track)$('detail-feedback').textContent='복사했습니다.';
    }catch(e){if(selectedTrack===track)$('detail-feedback').textContent='자동 복사를 사용할 수 없습니다. 내용을 선택하여 복사하세요.';}
  }
  $('copyPrompt').addEventListener('click',()=>copyDetail('prompt'));
  $('copyLyrics').addEventListener('click',()=>copyDetail('lyrics'));
  $('detail-score').onclick=()=>{
    const t=selectedTrack;
    if(!t)return;
    if(busy||libraryLoading){status('detail-feedback','현재 작업이 끝난 뒤 악보를 열어 주세요.',true);return;}
    if(onPC){$('open-score').click();return;}
    // Same-origin, same-tab handoff; never include audio, lyrics or even the
    // selected ID in a URL. Do not leave a session-only unsaved song.
    if(!t.saved){status('detail-feedback','보관하지 못한 곡입니다. 음원을 저장한 뒤 악보 화면에서 불러오세요.',true);return;}
    try{
      sessionStorage.setItem('mg-score-handoff',t.id);
      location.assign(new URL('../#score',location.href).href);
    }catch(e){status('detail-feedback','브라우저 보관함 연결을 사용할 수 없습니다. 음원을 직접 불러오세요.',true);}
  };
  $('saveDetail').addEventListener('click',()=>{
    const t=selectedTrack;if(!t)return;
    const data={title:t.name,album:t.album,favorite:t.favorite,createdAt:t.createdAt,model:t.model,reportedBpm:t.bpm,reportedKey:t.key,
      durationSeconds:t.duration,generationElapsedMs:t.elapsedMs,request:t.request};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=safeName(t.name)+'.json';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  window.addEventListener('pagehide',e=>{if(!e.persisted)tracks.forEach(t=>URL.revokeObjectURL(t.url));});
  refreshResults();
  async function transposeTrack(record,steps,signal){
    if(!steps)return record.blob;
    if(record.blob.size>160*1024*1024)throw Error('음높이 조절은 160MB 이하만 가능합니다.');
    const context=new OfflineAudioContext(2,1,48000);
    const buffer=await context.decodeAudioData(await record.blob.arrayBuffer());
    signal.throwIfAborted();
    if(buffer.duration>360||buffer.numberOfChannels>2)throw Error('6분 이내 모노·스테레오 음원을 선택하세요.');
    const left=buffer.getChannelData(0),right=buffer.getChannelData(buffer.numberOfChannels-1);
    const samples=new Float32Array(left.length*2);
    for(let i=0;i<left.length;i++){samples[i*2]=left[i];samples[2*i+1]=right[i];}
    const {wav,engine}=await new Promise((resolve,reject)=>{
      const worker=new Worker('pitch.js');
      function end(err,data){worker.terminate();signal.removeEventListener('abort',abort);err?reject(err):resolve(data);}
      function abort(){end(Error('중단'));}
      signal.addEventListener('abort',abort,{once:true});
      worker.onerror=()=>end(Error('음높이 모듈을 불러올 수 없습니다. 새 버전 폴더에서 실행하세요.'));
      worker.onmessage=({data})=>end(data.error?Error(data.error):null,data);
      worker.postMessage({samples,steps,local:onPC},[samples.buffer]);
    });
    signal.throwIfAborted();
    const blob=new Blob([wav],{type:'audio/wav'});
    const key=shiftKey(record.key,steps);
    const request={...record.request,audio_format:'wav',key_scale:key,source_id:record.id,transpose:steps,pitch_engine:engine,source_key:record.key};
    await addTrack({...record,id:newTrackId(),blob,request,key,name:record.name+' ('+steps+'반음)',createdAt:new Date().toISOString()});
    return blob;
  }
  $('rekey').onclick=async()=>{
    const t=selectedTrack;
    if(!t||busy||libraryLoading)return;
    const steps=Number(val('existing-pitch'));
    if(t.request.transpose){status('pitch-status','중복 변환을 피하려면 원곡을 선택하세요.',true);return;}
    busy=true;controller=new AbortController();buttons();
    status('pitch-status',t.name+' · 음높이 조절 중…');
    try{
      await transposeTrack(recordFromTrack(t),steps,controller.signal);
      status('pitch-status','보관함에 별도로 추가했습니다. 두 곡의 재생 버튼으로 비교하세요.');
    }catch(e){status('pitch-status',e.message,true);}
    finally{controller=null;busy=false;buttons();}
  };
  const readyLibrary=restoreLibrary();
  const chain=$('flow-enabled'),frame=$('flow-frame'),loopback=location.origin==='http://127.0.0.1:8765';
  frame.addEventListener('load',()=>{
    if(!loopback||!frame.contentDocument?.querySelector('main'))return;
    const body=frame.contentDocument.body;
    const fit=()=>{if(!chain.checked)return;frame.style.height=(Math.ceil(body.getBoundingClientRect().height)+32)+'px';};
    if(typeof ResizeObserver==='function')new ResizeObserver(fit).observe(body);
    fit();
  });
  $('flow-box').hidden=!loopback;
  chain.checked=false;
  chain.addEventListener('change',()=>{
    $('flow-config').hidden=!chain.checked;
    if(chain.checked&&loopback&&!frame.getAttribute('src'))frame.src='voice.html?pipeline';
    $('generate').textContent=chain.checked?'작곡부터 마스터링까지 시작':'AI 작곡 시작';
  });
  $('song').onsubmit=async e=>{e.preventDefault();if(!active||busy||libraryLoading||!available.includes(val('model')))return;let body;try{body=payload(Object.fromEntries(['model','prompt','lyrics','bpm','duration','key','voice','language','format'].map(k=>[k,val(k)]).concat([['thinking',$('thinking').checked]])));}catch(err){status('progress',err.message,true);return;}
    const steps=Number(val('new-pitch'));
    if(steps&&body.audio_duration>360){status('progress','음높이 조절은 최대 360초까지 가능합니다.',true);return;}
    const config=active, name=val('title').trim()||'MelodyGongbang', id=++epoch;busy=true;controller=new AbortController();const signal=controller.signal, startedAt=Date.now();buttons();status('progress','작곡 요청 중…');
    let task=null,originalReady=false;chain.disabled=true;
    try{
      if(chain.checked){
        if(body.audio_format!=='wav')$('options').open=true;
        if(!loopback||config.base!==location.origin+'/api')throw Error('일괄 제작은 PC 로컬 ACE-Step 연결만 지원합니다.');
        if(body.audio_format!=='wav'||val('voice')==='instrumental'||body.audio_duration>360)throw Error('보컬 곡, WAV, 360초 이하를 선택하세요.');
        if(!frame.contentWindow?.reserveLocalMix)throw Error('보컬 설정 화면이 준비되지 않았습니다. 다시 확인하세요.');
        task=frame.contentWindow.reserveLocalMix(signal,msg=>status('progress',msg));
        status('progress','1/5 · 로컬 작곡 중…');
      }
      const job=await request(config,'/release_task',body,signal);if(!job?.task_id)throw Error('작업 번호가 없습니다.');const deadline=Date.now()+8100000;let files=[];while(Date.now()<deadline){await pause(2500,signal);const data=await pollJob(config,job.task_id,signal,deadline);const row=Array.isArray(data)&&data.find(x=>x.task_id===job.task_id);if(!row)throw Error('작업 상태를 확인할 수 없습니다.');if(Number(row.status)===2)throw Error('서버 생성 실패: '+String(row.error||row.result||'엔진 로그 확인'));if(Number(row.status)===1){files=resultFiles(row.result,body.model);break;}status('progress','생성 중 / 대기 중 · 경과 '+elapsedLabel(Date.now()-startedAt)+' · 작업 '+job.task_id);}
      if(!files.length)throw Error('음원 결과가 없거나 화면 대기(최대 135분)가 초과되었습니다. 엔진 로그를 확인하세요.');
      for(const [i,file] of files.entries()){
        const b=await request(config,file.path,undefined,signal,180000,true);
        if(!b.size)throw Error('빈 오디오 파일입니다.');
        if(id!==epoch||signal.aborted)throw Error('중단');
        const original={id:newTrackId(),name:name+' · '+(i+1),model:file.model,bpm:file.metas.bpm??body.bpm,key:file.metas.keyscale??body.key_scale,blob:b,request:body,createdAt:new Date().toISOString(),elapsedMs:Date.now()-startedAt};
        await addTrack(original);
        originalReady=true;
        signal.throwIfAborted();
        if(steps)status('progress','곡 전체 '+steps+'반음 조절 중 · 원곡 보관 완료');
        const audio=await transposeTrack(original,steps,signal);
        signal.throwIfAborted();
        if(task&&i===0)await task.process(new File([audio],safeName(name)+'.wav',{type:'audio/wav'}));
      }
      if(onPC&&!task&&$('workspace').dataset.room==='compose')$('find-songs').click();
      if(!task)status('progress',(steps?'원곡과 보정본 생성 완료 · ':'생성 완료 · ')+files.length+'곡 · 소요 '+elapsedLabel(Date.now()-startedAt));
    }catch(err){if(!signal.aborted)status('progress',(originalReady?'원곡은 생성 결과에 있습니다. ':'생성 실패 · ')+err.message,true);refreshResults();}finally{task?.release();chain.disabled=false;controller=null;busy=false;buttons();}};
  buttons();
  async function autoConnect(){
    if(!onPC)return;
    const id=++startupEpoch;
    let mode=location.search?new URL(location.origin+'/'+location.search).searchParams.get('engine'):null;
    let port=8001;
    if(!mode||mode==='conflict'||mode==='starting'){
      try{
        const res=await fetch('/studio-state',{headers:{'X-Melody-State':'1'},cache:'no-store',redirect:'error'});
        if(res.ok){
          const state=await res.json();
          if(state.mode){mode=state.mode;port=state.port;}
        }
      }catch{}
    }
    if(id!==startupEpoch||!mode)return;
    if(typeof history!=='undefined'&&location.search)history.replaceState(null,'','/'+location.hash);
    const hint=msg=>{
      const label=(port!==8001?'자동 연결 포트 '+port+' · ':'')+msg;
      $('engine-startup').hidden=false;status('engine-startup',label);
      $('pc-state').textContent=label;
    };
    if(mode==='editor')return hint('편집 모드 · AI 작곡에는 uv와 ACE-Step 설치가 필요합니다. 음원 편집은 바로 할 수 있어요.');
    if(mode==='conflict')return hint('8001 포트에서 ACE-Step을 확인하지 못했습니다. 실행 중인 엔진을 확인한 뒤 AI 작곡에서 연결을 확인하세요.');
    if(mode==='failed')return hint('엔진을 시작하지 못했습니다. 작업실을 다시 실행하거나 편집 기능을 이용하세요.');
    if(!['starting','online'].includes(mode))return;
    const config={base:location.origin+'/api',token:''};
    const current=()=>id===startupEpoch&&!active&&!busy&&val('endpoint')===config.base&&!val('token');
    hint('AI 작곡 엔진 연결 중… 기다리는 동안 음원을 편집할 수 있어요.');
    for(let attempt=0;attempt<40&&current();attempt++){
      try{
        const health=await request(config,'/health',undefined,undefined,4000);
        if(!current())return;
        const models=await request(config,'/v1/models',undefined,undefined,4000,false,true);
        if(!current())return;
        available=loadedModels(models,health);active=config;
        const msg=available.includes(val('model'))?'AI 작곡 준비 완료':'ACE-Step 연결됨 · AI 작곡에서 ‘작곡 준비’를 누르면 모델을 불러옵니다.';
        hint(msg);status('connection',msg);buttons();return;
      }catch(e){
        if(!current())return;
        if(/HTTP 40[13]/.test(e.message))return hint('연결 설정에서 API 키를 입력하고 엔진 연결을 확인하세요.');
        if(attempt<39)await new Promise(resolve=>setTimeout(resolve,3000));
      }
    }
    if(current())hint('엔진 응답을 기다리는 중입니다. 잠시 후 AI 작곡에서 ‘작곡 준비’를 누르세요. 계속 실패하면 설치 폴더의 OPEN.cmd로 실행 상태를 확인하세요.');
  }
  autoConnect();
})();

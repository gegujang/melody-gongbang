'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const pages={
    score:['t1','노래 파일을 고르고 ‘악보 만들기’를 누르세요. 기본 AI 분리는 개인·비상업용이며 처음에 모델을 내려받습니다.'],
    mix:['t2','보컬과 반주를 각각 넣으세요. 완성곡 한 파일만 넣으면 음량을 맞출 수 있어요.'],
    player:['t3','노래나 반주 파일을 고른 뒤 반주기를 실행하세요.'],
    arrange:['t4','악보를 선택하고 원곡을 추가하거나, 음원 분리·MIDI에서 원곡만으로 시작하세요.'],
    stems:['t4','원곡을 선택하고 악기별 WAV 분리 또는 MIDI 일괄 변환을 실행하세요.'],
    cubase:['t4','편곡한 반주를 Cubase에서 이어 작업할 수 있습니다.'],
    library:['t1','‘웹 보관함’에서 노래를 고르고 ‘선택곡 열기’를 누르세요. 처음이라면 노래 파일을 넣고 ‘현재 파일 보관’을 누르세요.'],
    workshop:['t1','']
  };
  const guide={
    help:['처음 사용 안내','하고 싶은 일을 고르면 준비물과 순서를 볼 수 있어요.'],
  };
  const entries={compose:'AI 작곡',voice:'목소리 대체',songs:'내 음악'};
  function route(hash){
    const key=hash.replace(/^#/,'')||'home';
    const page=Object.hasOwn(pages,key)?pages[key]:null;
    const info=Object.hasOwn(guide,key)?guide[key]:null;
    return {key,page,info,entry:Object.hasOwn(entries,key)?entries[key]:null};
  }
  if(typeof module!=='undefined')module.exports={route};
  if(typeof document==='undefined')return;
  const home=$('mg-home'),dialog=$('mg-guide'),step=$('mg-step');
  if(!home||!dialog)return;
  // Keep IDs, attached events and previously selected files intact.
  function fold(id,first,last,label){
    const group=document.createElement('details'),summary=document.createElement('summary');
    group.id=id;group.className='mg-fold';summary.textContent=label;
    if(!first||!last||first.parentElement!==last.parentElement)return null;
    let end=first;while(end&&end!==last)end=end.nextElementSibling;
    if(!end)return null;
    first.before(group);group.append(summary);
    let n=first;
    while(n){const next=n.nextElementSibling;group.append(n);if(n===last)break;n=next;}
    return group;
  }
  const scoreSettings=fold('mg-score-options',$('o1audiorow'),$('o1title').closest('.row'),'음원 종류 · 가사 인식 · 음정 설정');
  const mixSettings=fold('mg-mix-options',$('o2vd').closest('.row'),$('o2preset').closest('.row'),'음량 · 음색 · 마스터링 설정');
  const lyrics=fold('mg-lyrics',$('o1lyrtext').closest('.lyrbox'),$('o1lyrtext').closest('.lyrbox'),'가사 입력 또는 확인 (선택)');
  // Keep original controls in their original DOM positions; use a nonmodal settings drawer.
  const drawerStyle=document.createElement('style');
  drawerStyle.textContent=`
    .mg-fold.mg-drawer{position:fixed;inset:0 0 0 auto;width:min(440px,94vw);max-height:100dvh;overflow:auto;z-index:1000;box-sizing:border-box;margin:0;padding:18px;background:#f6faf6;box-shadow:-8px 0 32px #0004;border-radius:12px 0 0 12px}
    .mg-drawer-close{display:block;margin:0 0 12px auto;padding:10px 16px;cursor:pointer}
    .mg-fold:not(.mg-drawer)>.mg-drawer-close{display:none}
    @media print{.mg-drawer-close{display:none!important}.mg-fold.mg-drawer{position:static;width:auto;box-shadow:none}}
  `;
  document.head.append(drawerStyle);
  const groups=[scoreSettings,mixSettings,lyrics].filter(Boolean);
  let activeDrawer=null;
  function closeDrawer(){if(!activeDrawer)return;const group=activeDrawer;activeDrawer=null;group.classList.remove('mg-drawer');group.open=false;group.querySelector('summary').focus({preventScroll:true});}
  for(const group of groups){
    const summary=group.querySelector('summary');
    const close=document.createElement('button');close.type='button';close.className='mg-drawer-close';close.textContent='설정 닫기 ×';summary.after(close);
    close.addEventListener('click',closeDrawer);
    summary.addEventListener('click',e=>{
      e.preventDefault();
      if(activeDrawer===group){closeDrawer();return;}
      closeDrawer();activeDrawer=group;group.open=true;group.classList.add('mg-drawer');close.focus({preventScroll:true});
    });
  }
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&activeDrawer){e.preventDefault();closeDrawer();}});
  window.addEventListener('hashchange',closeDrawer);
  for(const button of document.querySelectorAll('#tabs button[data-tab]'))button.addEventListener('click',closeDrawer);
  let selected=false;
  const workTitle='멜로디공방 · 음악 작업실',title=document.title;
  const more=$('mg-more');
  document.addEventListener('click',e=>{
    if(more&&(!more.contains(e.target)||e.target.closest('a')))more.open=false;
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&more?.open){more.open=false;more.querySelector('summary').focus();}
  });
  const delivery=$('mg-delivery'), slots=[];
  if(delivery){
    for(const id of ['p4','b4stemFiles','fb4']){
      const node=$(id), marker=document.createComment(id);
      if(node){node.before(marker);slots.push({node,marker});}
    }
    const buttons=[...delivery.querySelectorAll('[data-export]')];
    const refresh=()=>{
      for(const b of buttons)b.disabled=$(b.dataset.export).disabled;
      $('mg-delivery-state').textContent=!$('b4cubaseZip').disabled?'편곡 트랙을 저장할 수 있습니다.':
        !$('b4midi').disabled?'MIDI 저장 가능 · 전체 ZIP은 트랙과 처리 상태를 확인하세요.':
        '아직 내보낼 반주가 없습니다. 편곡에서 프로젝트를 열거나 악보를 넣고 반주 만들기를 누르세요.';
    };
    const watcher=new MutationObserver(refresh);
    for(const b of buttons){
      const target=$(b.dataset.export);
      b.onclick=()=>target.click();
      watcher.observe(target,{attributes:true,attributeFilter:['disabled']});
    }
    refresh();
  }
  function selectView(key){
    closeDrawer();
    if(more)more.open=false;
    $('t4').dataset.view=key;
    for(const link of document.querySelectorAll('#mg-modes a')){
      if(link.hash===(key==='stems'?'#stems':'#arrange'))link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    if(key==='stems')$('stem-midi-web').open=true;
    for(const {node,marker} of slots){
      if(key==='cubase')delivery.append(node);
      else if(node.parentNode===delivery)marker.after(node);
    }
  }
  function show(){
    const {page,info,key,entry}=route(location.hash);
    selectView(key);
    if(key!==checking){attempt++;$('mg-retry').disabled=false;$('mg-retry').textContent='PC 작업실 연결하기';$('mg-check').textContent='';}
    document.body.classList.toggle('mg-front',!page);
    document.body.classList.toggle('mg-work',!!page);
    home.hidden=!!page;
    document.title=entry?entry+' | 멜로디공방':page?workTitle:title;
    $('mg-welcome').hidden=!!entry;
    $('mg-entry').hidden=!entry;
    for(const name of Object.keys(entries))$('mg-'+name).hidden=name!==key;
    $('mg-setup').open=false;
    $('mg-launch').hidden=key==='songs';
    $('mg-engine').hidden=key!=='compose';
    $('mg-training').hidden=key!=='voice';
    if(dialog.open&&!info)dialog.close();
    if(entry){
      $('mg-entry-title').textContent=entry;
      window.scrollTo(0,0);
      $('mg-entry-title').focus({preventScroll:true});
    }else if(info){
      $('mg-dialog-title').textContent=info[0];
      $('mg-desc').textContent=info[1];
      $('mg-start').hidden=key!=='help';
      if(!dialog.open)dialog.showModal();
      dialog.scrollTop=0;
    }else if(page){
      const tab=key==='workshop'?document.querySelector('#tabs .on')?.dataset.tab||'t1':page[0];
      if(typeof App!=='undefined')App.showTab(tab);
      else $(tab).classList.add('on');
      if(key==='workshop'){for(const group of groups)group.open=true;}
      if(key==='score'&&!$('o1lyrtext').value){if(scoreSettings)scoreSettings.open=false;if(lyrics)lyrics.open=false;}
      if(key==='mix'&&mixSettings)mixSettings.open=false;
      if(lyrics&&$('o1lyrtext').value)lyrics.open=true;
      step.textContent=page[1];
      if(key==='library'&&!$('shared-songs'))step.textContent='웹 보관함을 열 수 없습니다. 브라우저 저장소 권한을 확인하세요.';
      window.scrollTo(0,0);
      if(key==='library')$('shared-songs')?.focus({preventScroll:true});
      else $('mg-return').focus({preventScroll:true});
    }else{
      window.scrollTo(0,0);
      if(key==='home'&&location.hash)$('mg-tasks').focus({preventScroll:true});
    }
  }
  // Check only after an explicit PC action. No library, model or credential is requested.
  let attempt=0,checking='';
  // One shared connection probe for both entry points; never transmit song data or credentials.
  async function probeStudio(signal){
    const r=await fetch('http://127.0.0.1:8765/studio-ready',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal});
    return r.ok&&(await r.text())==='MelodyGongbang/1';
  }
  function studioStatus(connected){
    const nav=$('mg-unified-nav');
    if(!nav)return;
    let status=$('mg-studio-status');
    if(!status){status=document.createElement('small');status.id='mg-studio-status';status.setAttribute('role','status');nav.append(status);}
    if(more)more.querySelector('div').append(status);
    status.textContent=connected?'PC 작업실 응답 확인됨 (엔진·모델은 별도 확인)':'PC 작업실 연결 확인 실패';
  }
  async function enterPC(key){
    checking=key;const ticket=++attempt;
    if(!Object.hasOwn(entries,key))return;
    const report=$('mg-check');
    const retry=$('mg-retry');
    retry.disabled=true;
    retry.textContent='연결 확인 중…';
    report.textContent='이 PC에서 실행 중인 작업실을 확인합니다…';
    const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),6000);
    try{
      const ready=await probeStudio(stop.signal);
      if(ticket===attempt)studioStatus(ready);
      if(!ready){
        if(ticket===attempt)report.textContent='PC 작업실에 연결되지 않았습니다. 8765번에서 다른 응답이 왔습니다. 최신 설치판을 실행한 뒤 다시 연결하세요.';
        return;
      }
      if(ticket===attempt&&location.hash==='#'+key){
        report.textContent='';
        location.assign('http://127.0.0.1:8765/?engine=starting#'+key);
      }
    }catch{
      if(ticket===attempt)studioStatus(false);
      if(ticket===attempt)report.textContent=(stop.signal.aborted?'PC 응답이 늦습니다. ':'PC 작업실에 연결되지 않았습니다. ')+
        '설치판 실행 후 다시 연결하세요. 브라우저가 로컬 네트워크 접근을 물으면 이 사이트에 허용하세요.';
    }finally{
      clearTimeout(timer);
      if(ticket===attempt){retry.disabled=false;retry.textContent='PC 작업실 다시 연결';}
    }
  }
  $('mg-retry').onclick=()=>enterPC(route(location.hash).key);
  // Home big connect button: check PC studio, say next action in one line.
  const homeBtn=$('mg-connect-home'),homeStatus=$('mg-home-status');
  if(homeBtn&&homeStatus)homeBtn.onclick=async()=>{
    homeBtn.disabled=true;homeBtn.textContent='연결 확인 중…';homeStatus.className='';
    homeStatus.textContent='내 PC 작업실이 켜져 있는지 확인하고 있어요…';
    const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),6000);
    try{
      if(!await probeStudio(stop.signal))throw Error('bad');
      studioStatus(true);
      homeStatus.className='ok';
      homeStatus.innerHTML='✅ 연결됐어요! 아래에서 AI 작곡이나 목소리 대체 카드를 누르세요.';
      homeBtn.textContent='✅ PC 작업실 연결됨 (다시 확인)';
    }catch{
      studioStatus(false);
      homeStatus.textContent='❌ 아직 연결 안 됐어요 → 바탕화면 MelodyGongbang 아이콘을 두 번 클릭해 켠 뒤, 이 버튼을 다시 누르세요. (브라우저가 로컬 네트워크 접근을 물으면 허용)';
      homeBtn.textContent='🔴 PC 작업실 연결하기';
    }finally{clearTimeout(timer);homeBtn.disabled=false;}
  };
  for(const link of document.querySelectorAll('a[href="#compose"],a[href="#voice"],#mg-local-songs')){
    link.addEventListener('click',e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
      e.preventDefault();
      const key=link.getAttribute('href').slice(1);
      location.hash='#'+key;
      enterPC(key);
    });
  }
  window.addEventListener('pagehide',()=>{attempt++;$('mg-retry').disabled=false;$('mg-retry').textContent='PC 작업실 연결하기';$('mg-check').textContent='';});
  dialog.addEventListener('close',()=>{
    if(!dialog.open&&route(location.hash).info)history.replaceState(null,'','#home');
  });
  dialog.addEventListener('click',e=>{
    if(e.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    }
  });
  $('mg-open').disabled=false;
  $('mg-open').onclick=()=>{
    if($('f1n').textContent.trim()||$('f1xn').textContent.trim()){
      location.hash='score';return;
    }
    selected=true;$('f1').click();
  };
  $('f1').addEventListener('cancel',()=>{selected=false;});
  $('f1').addEventListener('change',()=>{
    if(selected&&$('f1').files.length&&!home.hidden)location.hash='score';
    selected=false;
  });
  function rememberTab(id){
    const entry=Object.entries(pages).find(([,v])=>v[0]===id);
    if(entry){selectView(entry[0]);step.textContent=entry[1][1];history.replaceState(null,'','#'+entry[0]);
      for(const link of document.querySelectorAll('#mg-unified-nav a[href^="#"]')){if(link.getAttribute('href')===location.hash)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}}
  }
  for(const b of document.querySelectorAll('#tabs button[data-tab]'))b.addEventListener('click',()=>rememberTab(b.dataset.tab));
  for(const [id,tab] of [['b1to3','t3'],['b1to4','t4']])$(id).addEventListener('click',()=>rememberTab(tab));
  $('firstUseAgain').addEventListener('click',e=>{e.preventDefault();$('firstUse').classList.add('mg-help');});
  $('firstUseOk').addEventListener('click',()=>$('firstUse').classList.remove('mg-help'));
  $('f1').addEventListener('change',()=>{
    if(lyrics&&$('o1lyrtext').value)lyrics.open=true;
    if(location.hash==='#library')step.textContent='파일을 확인한 뒤 악보 만들기를 누르세요.';
  });
  window.addEventListener('hashchange',show);
  window.addEventListener('DOMContentLoaded',show);
})();

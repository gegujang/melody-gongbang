// Sandboxed local copy. The parent transfers only one song via a private port.
window.addEventListener('DOMContentLoaded',()=>{
  const $=id=>document.getElementById(id);
  if(!window.__cham?.ready)return;
  $('firstUse').style.display='none';
  $('envNote').textContent='PC 연동 · 간이 분리와 입력 가사를 사용합니다. 악보 미리보기에는 인터넷이 필요합니다.';
  $('o1sep').value='simple';$('o1sep').disabled=true;
  $('o3sep').checked=false;$('o3sep').disabled=true;
  for(const id of ['o1lyr','o3lyr']){$(id).value='none';$(id).disabled=true;}
  $('o4synth').value='builtin';
  const {port1,port2}=new MessageChannel();
  let loaded=false;
  function showSelected(tab){
    App.showTab(tab==='t3'?'t3':'t1');
    if(tab==='t3'&&!App.state.t3&&!$('b3go').disabled)$('b3go').click();
    if(tab!=='t3')App.state.t3?.stop?.();
  }
  port1.onmessage=({data})=>{
    if(data.action==='pause'){App.state.t3?.stop?.();for(const a of document.querySelectorAll('audio'))a.pause();return;}
    if(data.action==='tab'){showSelected(data.tab);return;}
    if(loaded||!(data.file instanceof Blob))return;
    try{
      $('o1title').value=data.title;
      $('o1lyrtext').value=$('o3lyrtext').value=data.lyrics||'';
      for(const id of ['f1','f3']){
        const dt=new DataTransfer();
        dt.items.add(new File([data.file],data.filename,{type:data.file.type}));
        $(id).files=dt.files;
        $(id).dispatchEvent(new Event('change'));
      }
      loaded=true;
      showSelected(data.tab);
      port1.postMessage('loaded');
    }catch{port1.postMessage('failed');}
  };
  parent.postMessage('mg-classic-ready','http://127.0.0.1:8765',[port2]);
});

'use strict';
(()=>{
 const $=id=>document.getElementById('cloud-'+id), local=location.origin==='http://127.0.0.1:8765';
 let busy=false,id='',terminal=false,canceling=false,url='',title='',pollVersion=0;
 const say=t=>$('status').textContent=t;
 function refresh(){
   $('key').disabled=!local||busy||!!id&&!terminal;
   $('consent').disabled=!local||busy||!!id&&!terminal;
   $('run').disabled=!local||busy||canceling||!!id&&!terminal||!$('key').value.trim()||!$('consent').checked;
   $('cancel').disabled=!local||!id||terminal||canceling;
   $('check').disabled=!local||busy||!id||terminal||canceling;
 }
 const headers=()=>({'X-Melody-Cloud':'1',Authorization:'Bearer '+$('key').value.trim()});
 async function call(path,method='GET',data){
   const h=headers();if(data!==undefined)h['Content-Type']='application/json';
   const response=await fetch('/cloud-api/jobs'+path,{method,headers:h,body:data===undefined?undefined:JSON.stringify(data),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(path.endsWith('/audio')?100000:35000)});
   if(!response.ok)throw Error('HTTP '+response.status+' — Replicate 작업 기록을 확인하세요.');
   return response;
 }
 async function result(p){
   if(!p||!['starting','processing','succeeded','failed','canceled'].includes(p.status))throw Error('예상하지 못한 상태');
   if(!id){if(typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(p.id))throw Error('작업 번호를 받지 못했습니다.');id=p.id;const link=$('dashboard');link.href='https://replicate.com/p/'+id;link.hidden=false;}
   if(p.id!==id)throw Error('작업 번호 불일치');
   say('클라우드 작업 '+p.status+' · '+id);
   if(['failed','canceled'].includes(p.status)){terminal=true;say('작업 '+p.status+' · 발생 비용은 Replicate에서 확인하세요.');return;}
   if(p.status==='succeeded'){
     const blob=await (await call('/'+id+'/audio')).blob();
     if(!blob.size||blob.type!=='audio/mpeg')throw Error('MP3 저장에 실패했습니다.');
     if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);
     $('audio').src=url;$('download').textContent=(title||'새로운 노래')+' · MP3 저장';$('download').href=url;$('download').download=(title.replace(/[\\/:*?"<>|]/g,'_')||'MelodyGongbang')+'.mp3';$('download').hidden=false;
     terminal=true;say('클라우드 작곡 완료 · MP3를 저장하세요.');
   }
 }
 async function poll(){
   const version=++pollVersion;
   for(let n=0;n<220&&!terminal&&!canceling;n++){
     await new Promise(r=>setTimeout(r,3000));if(terminal||canceling||version!==pollVersion)return;
     const next=await (await call('/'+id)).json();
     if(version!==pollVersion)return;
     await result(next);
   }
   if(!terminal&&!canceling)say('대기 종료 · 서버 작업은 계속될 수 있습니다. 다시 확인 또는 취소하세요.');
 }
 $('key').addEventListener('input',refresh);$('consent').addEventListener('change',refresh);
 $('form').addEventListener('submit',async e=>{
   e.preventDefault();if($('run').disabled)return;
   if(!/^([A-G][#b]? (major|minor))?$/.test($('scale').value.trim())){say('조성을 G major 또는 F# minor 형식으로 입력하세요.');return;}
   if(!confirm('Replicate 클라우드에 가사와 프롬프트를 보내고 유료 작업 1건을 시작하시겠습니까?'))return;
   busy=true;terminal=false;id='';
   if(url)$('audio').pause();
   title=$('title').value;$('dashboard').hidden=true;$('consent').checked=false;refresh();
   try{say('작업 요청 중…');await result(await(await call('','POST',{prompt:$('prompt').value,lyrics:$('lyrics').value,duration:Number($('duration').value),bpm:Number($('bpm').value),key_scale:$('scale').value.trim(),consent:true})).json());refresh();await poll();}
   catch(e){say('확인 필요: '+e.message+' 중복 과금 방지를 위해 재실행 전에 작업 기록을 확인하세요.');if(!id)terminal=true;}
   finally{busy=false;refresh();}
 });
 $('check').addEventListener('click',async()=>{if($('check').disabled)return;busy=true;refresh();try{await result(await(await call('/'+id)).json());await poll();}catch(e){say('상태 확인 실패: '+e.message);}finally{busy=false;refresh();}});
 $('cancel').addEventListener('click',async()=>{if($('cancel').disabled)return;++pollVersion;canceling=true;refresh();try{await result(await(await call('/'+id+'/cancel','POST')).json());if(!terminal)say('취소 요청을 보냈습니다. 작업 상태를 다시 확인하세요.');}catch(e){say('취소 확인 실패: '+e.message);}finally{canceling=false;refresh();}});
 if(!local){$('key').value='';$('consent').checked=false;}
 if(local)say('API 키 입력 후 가사와 비용 동의를 확인하세요. 기본 로컬 모드는 별도입니다.');
 refresh();
})();

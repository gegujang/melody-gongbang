'use strict';
const MAX_FILE_BYTES=100*1024*1024;
const MAX_SECONDS=30*60;
const MAX_RECORD_SECONDS=300;
function encodeMonoWav(samples,sampleRate){
  if(!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>384000||!samples.length)throw Error('잘못된 음원 데이터');
  const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b);
  const str=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,b.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,samples.length*2,true);
  let peak=0,sum=0,clips=0;
  for(let i=0;i<samples.length;i++){
    const x=Number.isFinite(samples[i])?Math.max(-1,Math.min(1,samples[i])):0;
    peak=Math.max(peak,Math.abs(x));sum+=x*x;if(Math.abs(x)>=.999)clips++;
    v.setInt16(44+i*2,Math.round(x<0?x*32768:x*32767),true);
  }
  return {buffer:b,peak,rms:Math.sqrt(sum/samples.length),clippingRatio:clips/samples.length};
}
function monoFromChannels(channels){
  if(!channels.length||!channels[0].length||channels.some(x=>x.length!==channels[0].length))throw Error('잘못된 오디오 채널');
  const out=new Float32Array(channels[0].length);
  for(let i=0;i<out.length;i++){let sum=0;for(const c of channels)sum+=c[i];out[i]=sum/channels.length;}
  return out;
}
function qualityMessage(q){const warnings=[];if(q.rms<.003)warnings.push('음량이 매우 낮습니다.');if(q.clippingRatio>.001)warnings.push('클리핑 가능성이 있습니다.');return warnings.join(' ');}
function durationLabel(s){s=Math.floor(Math.max(0,s));return Math.floor(s/60)+'분 '+String(s%60).padStart(2,'0')+'초';}
if(typeof module!=='undefined')module.exports={encodeMonoWav,monoFromChannels,qualityMessage,durationLabel};
if(typeof document!=='undefined')(()=>{
  const $=id=>document.getElementById(id);
  let stream=null,recorder=null,chunks=[],recordStart=0,timer=null,busy=false,takes=[];
  const status=(msg,error=false)=>{$('status').textContent=msg;$('status').dataset.error=String(error);};
  function buttons(){const active=recorder&&recorder.state!=='inactive';$('record').disabled=!$('consent').checked||busy||!!active;$('stop').disabled=!active;$('files').disabled=!$('consent').checked||busy||!!active;$('consent').disabled=busy||!!active;}
  function stopStream(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;clearInterval(timer);timer=null;}
  function updateSummary(){$('summary').textContent=takes.length+'개 · '+durationLabel(takes.reduce((s,t)=>s+t.duration,0));$('empty').hidden=takes.length>0;}
  async function prepare(blob,name){
    if(!blob.size||blob.size>MAX_FILE_BYTES)throw Error('파일이 비었거나 100MB를 초과했습니다.');
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    if(!AudioCtx)throw Error('브라우저 오디오 변환을 지원하지 않습니다.');
    const ctx=new AudioCtx();
    try{
      const src=await ctx.decodeAudioData(await blob.arrayBuffer());
      if(!Number.isFinite(src.duration)||src.duration<.1||src.duration>MAX_SECONDS)throw Error('0.1초~30분 이내 음원만 등록할 수 있습니다.');
      const samples=monoFromChannels(Array.from({length:src.numberOfChannels},(_,i)=>src.getChannelData(i)));
      const q=encodeMonoWav(samples,src.sampleRate);
      return {blob:new Blob([q.buffer],{type:'audio/wav'}),name:name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|]/g,'_')||'vocal',duration:src.duration,rate:src.sampleRate,warning:qualityMessage(q)};
    }finally{await ctx.close().catch(()=>{});}
  }
  function addTake(t){
    t.url=URL.createObjectURL(t.blob);
    const card=document.createElement('article'),h=document.createElement('h3'),meta=document.createElement('p'),audio=document.createElement('audio'),
      controls=document.createElement('div'),download=document.createElement('a'),remove=document.createElement('button');
    card.className='take';h.textContent=t.name;meta.textContent=durationLabel(t.duration)+' · '+t.rate+' Hz · mono PCM16 WAV';
    audio.controls=true;audio.preload='metadata';audio.src=t.url;
    controls.className='controls';download.className='download';download.href=t.url;download.download=t.name+'.wav';download.textContent='WAV 저장';
    remove.type='button';remove.textContent='목록에서 제거';remove.addEventListener('click',()=>{audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(t.url);card.remove();takes=takes.filter(x=>x!==t);updateSummary();});
    controls.append(download,remove);card.append(h,meta,audio,controls);
    if(t.warning){const w=document.createElement('p');w.className='warn';w.textContent=t.warning;card.append(w);}
    takes.push(t);$('takes').append(card);updateSummary();
  }
  $('consent').addEventListener('change',buttons);
  $('record').addEventListener('click',async()=>{
    if(!$('consent').checked||busy||recorder?.state==='recording')return;
    busy=true;buttons();status('마이크 권한을 확인하는 중…');
    try{
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error('마이크 녹음을 지원하지 않는 환경입니다. 로컬 주소 또는 HTTPS에서 실행하세요.');
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
      recorder=new MediaRecorder(stream);chunks=[];
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      recorder.onerror=()=>{stopStream();chunks=[];recorder=null;busy=false;buttons();status('마이크 녹음 오류. 다시 시도하거나 WAV 파일을 등록하세요.',true);};
      recorder.onstop=async()=>{
        const mime=recorder?.mimeType||'audio/webm',blob=new Blob(chunks,{type:mime});stopStream();chunks=[];recorder=null;busy=true;buttons();
        try{status('학습용 WAV로 변환 중…');addTake(await prepare(blob,'보컬-'+new Date().toISOString().replace(/[:.]/g,'-')));status('녹음 준비 완료. WAV를 저장하세요.');}
        catch(e){status('녹음 변환 실패: '+e.message,true);}finally{busy=false;buttons();}
      };
      recorder.start(1000);recordStart=Date.now();$('timer').textContent='00:00';
      timer=setInterval(()=>{const sec=Math.floor((Date.now()-recordStart)/1000);$('timer').textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');if(sec>=MAX_RECORD_SECONDS&&recorder?.state==='recording')recorder.stop();},250);
      status('녹음 중 · 최대 5분');busy=false;buttons();
    }catch(e){stopStream();recorder=null;busy=false;buttons();status('녹음 시작 실패: '+e.message,true);}
  });
  $('stop').addEventListener('click',()=>{if(recorder?.state==='recording'){busy=true;recorder.stop();buttons();}});
  $('files').addEventListener('change',async()=>{
    if(!$('consent').checked||busy)return;const files=Array.from($('files').files);$('files').value='';busy=true;buttons();let done=0;const errors=[];
    for(const f of files){try{status(f.name+' 변환 중…');addTake(await prepare(f,f.name));done++;}catch(e){errors.push(f.name+': '+e.message);}}
    busy=false;buttons();status(done+'개 준비 완료'+(errors.length?' / 실패: '+errors.join(' / '):''),errors.length>0);
  });
  window.addEventListener('pagehide',()=>{stopStream();takes.forEach(t=>URL.revokeObjectURL(t.url));});
  updateSummary();buttons();
})();

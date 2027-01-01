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
// Retain the stereo separation cues when extracting a short local test excerpt.
function encodeVoiceExcerpt(channels,rate,startSeconds=0,seconds=20){
  if(!Number.isInteger(rate)||rate<8000||rate>192000||!Array.isArray(channels)||channels.length<1||channels.length>2||!channels[0].length||channels.some(c=>c.length!==channels[0].length))throw Error('잘못된 음원 채널');
  if(!Number.isFinite(startSeconds)||startSeconds<0||!Number.isFinite(seconds)||seconds<=0||seconds>20)throw Error('시험 위치 또는 길이 오류');
  const start=Math.floor(startSeconds*rate),n=Math.min(channels[0].length-start,Math.round(seconds*rate)),nc=channels.length;
  if(n<rate/2)throw Error('시험 위치를 곡의 앞부분으로 옮겨 주세요.');
  const b=new ArrayBuffer(44+n*nc*2),v=new DataView(b);
  const tag=(i,t)=>{for(const c of t)v.setUint8(i++,c.charCodeAt(0));};
  tag(0,'RIFF');v.setUint32(4,b.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,nc,true);v.setUint32(24,rate,true);v.setUint32(28,rate*nc*2,true);v.setUint16(32,nc*2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,n*nc*2,true);
  for(let i=0;i<n;i++)for(let c=0;c<nc;c++){
    const x=channels[c][start+i],z=Number.isFinite(x)?Math.max(-1,Math.min(1,x)):0;
    v.setInt16(44+2*(i*nc+c),Math.round(z*(z<0?32768:32767)),true);
  }
  return b;
}
function voiceInferenceSettings({indexRate,pitch,f0Method,embedderModel}){
  if(![0,.5,.75,.9].includes(indexRate)||!Number.isInteger(pitch)||Math.abs(pitch)>12||!['rmvpe','fcpe','crepe'].includes(f0Method)||!['contentvec','korean-hubert-base','japanese-hubert-base','chinese-hubert-base','spin','spin-v2'].includes(embedderModel))throw Error('목소리 변환 설정을 확인하세요.');
  return {indexRate,pitch,f0Method,embedderModel};
}
function durationLabel(s){s=Math.floor(Math.max(0,s));return Math.floor(s/60)+'분 '+String(s%60).padStart(2,'0')+'초';}
// Inspect decoded samples locally, without changing volume or the selected model.
function voiceSignalStats(channels,rate){
  if(!Number.isFinite(rate)||rate<=0||!channels.length||!channels[0].length)throw Error('잘못된 음원 데이터');
  const length=channels[0].length;let sum=0,clips=0;
  for(const ch of channels){
    if(ch.length!==length)throw Error('잘못된 채널 길이');
    for(const x of ch){
      if(!Number.isFinite(x))throw Error('잘못된 음원 샘플');
      sum+=x*x;if(Math.abs(x)>=.999)clips++;
    }
  }
  const count=length*channels.length;
  return {duration:length/rate,rms:Math.sqrt(sum/count),clipRatio:clips/count};
}
function voiceResultCheck(input,output){
  const warnings=[],delta=Math.abs(input.duration-output.duration);
  let fatal='';
  if(output.rms<.0001)fatal='변환 보컬이 거의 무음입니다. 모델과 입력 보컬을 확인하세요.';
  else if(delta>Math.max(1,input.duration*.05))fatal='변환 보컬의 길이가 원본과 크게 다릅니다. 자동 합성을 중단했습니다.';
  if(delta>Math.max(.2,input.duration*.01))warnings.push('길이 차이 '+delta.toFixed(2)+'초');
  if(output.rms<.003)warnings.push('보컬 음량이 매우 낮음');
  if(output.clipRatio>.001)warnings.push('클리핑 의심');
  return {fatal,warnings,label:'길이 '+output.duration.toFixed(2)+'초'+(warnings.length?' · '+warnings.join(' · '):' · 기본 신호 검사 정상')};
}
if(typeof module!=='undefined')module.exports={encodeMonoWav,monoFromChannels,qualityMessage,durationLabel,encodeVoiceExcerpt,voiceInferenceSettings,voiceSignalStats,voiceResultCheck};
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
    remove.type='button';remove.textContent='목록에서 제거';remove.addEventListener('click',()=>{for(const player of [audio,vocalPreview]){player.pause();player.removeAttribute('src');player.load();}URL.revokeObjectURL(t.url);card.remove();takes=takes.filter(x=>x!==t);updateSummary();});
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
  if(location.origin==='http://127.0.0.1:8765'&&$('training-local')){
    $('training-local').hidden=false;
    let polling=0;
    async function check(){
      clearTimeout(polling);
      const res=await fetch('/training',{headers:{'X-MG-Train':'1'}});
      const result=await res.json();
      $('training-status').textContent=result.message||result.error;
      $('train-start').disabled=!!result.running;
      if(result.running)polling=setTimeout(()=>check().catch(()=>{$('training-status').textContent='연결 확인 후 상태를 다시 조회하세요.';}),5000);
    }
    $('train-check').onclick=()=>check().catch(e=>{$('training-status').textContent=e.message;});
    $('train-start').onclick=async()=>{
      const name=$('train-name').value.trim(),mode=$('train-mode').value;
      try{
        if(!$('consent').checked||!$('train-rights').checked||!takes.length)throw Error('사용 권한을 확인하고 녹음하거나 WAV를 추가하세요.');
        if(!/^[A-Za-z][A-Za-z0-9_-]{2,39}$/.test(name))throw Error('영문으로 시작하는 모델명 3~40자를 입력하세요.');
        if(!confirm('현재 녹음 전체를 PC에 저장합니다. '+(mode==='train'?'호환 엔진이 있으면 GPU 학습도 시작합니다.':'데이터 폴더를 만듭니다.')+' 계속할까요?'))return;
        $('train-start').disabled=true;
        const list=takes.slice(),rate=40000,n=list.reduce((s,t)=>s+Math.ceil(t.duration*rate),0);
        if(n<rate*10||n>rate*1800)throw Error('전체 10초~30분을 선택하세요.');
        const x=new Float32Array(n);let at=0;
        for(const t of list){
          const c=new OfflineAudioContext(1,1,rate);
          const b=await c.decodeAudioData(await t.blob.arrayBuffer());
          const samples=b.getChannelData(0).subarray(0,n-at);x.set(samples,at);at+=samples.length;
        }
        const wav=encodeMonoWav(x.subarray(0,at),rate);
        if(wav.rms<.003)throw Error('녹음 음량이 너무 작습니다.');
        const r=await fetch('/training',{method:'POST',headers:{'Content-Type':'audio/wav','X-MG-Train':'1','X-MG-Mode':mode,'X-MG-Rights':'yes','X-MG-Model':name,'X-MG-Epochs':$('train-epochs').value},body:wav.buffer});
        if(!r.ok)throw Error((await r.json()).error);
        await check();
      }catch(e){$('training-status').textContent=e.message;$('train-start').disabled=false;}
    };
  }
  updateSummary();buttons();
})();


// Local, file-based voice comparison.
'use strict';
(() => {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('voiceCompare');
  if (!root) return;
  const $ = id => document.getElementById(id);
  const slots = ['original','a','b'].map(key => ({
    key, audio: $('vc-audio-'+key), input: $('vc-file-'+key),
    label: $('vc-name-'+key), info: $('vc-info-'+key), button: $('vc-select-'+key),
    url: null, file: null, ready: false
  }));
  const play = $('vc-play'), seek = $('vc-seek'), clock = $('vc-clock');
  const save = $('vc-save'), status = $('vc-status');
  let active = null, generation = 0;
  const stamp = n => {
    n = Number.isFinite(n) ? Math.floor(Math.max(0,n)) : 0;
    return Math.floor(n/60) + ':' + String(n%60).padStart(2,'0');
  };
  const name = s => s.key === 'original' ? '원본' : s.label.value.trim() || s.key.toUpperCase();
  const position = () => active ? active.audio.currentTime : 0;
  const show = message => { status.textContent = message; };
  function refresh() {
    for (const s of slots) {
      s.button.disabled = !s.ready;
      s.button.setAttribute('aria-pressed', String(s === active));
      s.button.classList.toggle('primary', s === active);
      s.button.textContent = name(s)+' 듣기';
    }
    play.disabled = seek.disabled = !active;
    save.disabled = !active || active.key === 'original';
    $('vc-mix').disabled = save.disabled;
    play.textContent = active && !active.audio.paused ? '일시정지' : '재생';
    seek.max = active ? active.audio.duration : 0;
    seek.value = position();
    clock.textContent = stamp(position()) + ' / ' + stamp(active ? active.audio.duration : 0);
  }
  async function start(s, token) {
    try {
      await s.audio.play();
      if (token !== generation || active !== s) {
        if (active !== s) s.audio.pause();
        return;
      }
      refresh();
    } catch (e) {
      if (token === generation && active === s) {
        show('재생할 수 없습니다. 파일 형식을 확인하거나 재생을 다시 누르세요.');
        refresh();
      }
    }
  }
  function select(s) {
    if (!s.ready || active === s) return;
    const t = position(), playing = active && !active.audio.paused;
    const token = ++generation;
    for (const item of slots) item.audio.pause();
    active = s;
    s.audio.currentTime = Math.min(t, Math.max(0,s.audio.duration-.001));
    show(name(s)+' 선택됨. 같은 시간 위치에서 비교합니다.');
    refresh();
    if (playing) start(s, token);
  }
  function clear(s) {
    if (active === s) { ++generation; active = null; }
    s.audio.pause();
    s.ready = false; s.file = null;
    s.audio.removeAttribute('src'); s.audio.load();
    if (s.url) URL.revokeObjectURL(s.url);
    s.url = null;
  }
  for (const s of slots) {
    s.input.addEventListener('change', () => {
      const file = s.input.files[0];
      if (!file) return;
      clear(s);
      if (file.size > 150*1024*1024 || !file.size) {
        s.info.textContent = '파일은 0바이트 초과, 최대 150MB까지 가능합니다.';
        s.input.value = ''; refresh(); return;
      }
      s.file = file; s.url = URL.createObjectURL(file);
      s.info.textContent = file.name+' · 읽는 중…';
      s.audio.src = s.url;
      refresh();
    });
    s.audio.addEventListener('loadedmetadata', () => {
      if (!s.file || !Number.isFinite(s.audio.duration) || s.audio.duration <= 0) return;
      s.ready = true;
      s.info.textContent = s.file.name+' · '+stamp(s.audio.duration);
      if (!active) select(s);
      const ready = slots.filter(item=>item.ready);
      if (ready.length > 1 && Math.max(...ready.map(x=>x.audio.duration))-Math.min(...ready.map(x=>x.audio.duration)) > 0.25) {
        show('파일 길이가 다릅니다. 같은 원본에서 변환했는지 확인하세요. 시간 위치만 맞춰 비교합니다.');
      }
      refresh();
    });
    s.audio.addEventListener('error', () => {
      if (!s.file) return;
      clear(s); s.info.textContent = '지원되지 않거나 손상된 오디오입니다.';
      s.input.value = ''; refresh();
    });
    for (const event of ['timeupdate','pause','playing','ended']) {
      s.audio.addEventListener(event, () => { if (active === s) refresh(); });
    }
    s.button.addEventListener('click', () => select(s));
    if (s.label) s.label.addEventListener('input', refresh);
  }
  play.addEventListener('click', () => {
    if (!active) return;
    if (!active.audio.paused) { ++generation; active.audio.pause(); }
    else {
      if (active.audio.ended) active.audio.currentTime = 0;
      start(active, ++generation);
    }
    refresh();
  });
  seek.addEventListener('input', () => {
    if (active) { active.audio.currentTime = Math.min(active.audio.duration, Number(seek.value)); refresh(); }
  });
  $('vc-mix').addEventListener('click', () => {
    if(active && active.ready && active.key !== 'original') $('voiceMix').dispatchEvent(new CustomEvent('voiceSelected',{detail:active.file}));
  });
  save.addEventListener('click', () => {
    if (!active || !active.ready || active.key === 'original') return;
    const a = document.createElement('a');
    a.href = active.url; a.download = active.file.name;
    a.click();
    show(name(active)+' 파일을 원본 형식 그대로 다운로드합니다. 믹스·마스터링에서 MR과 합쳐 주세요.');
  });
  document.addEventListener('voiceSourceReset',()=>{ for(const s of slots){clear(s);s.input.value='';s.info.textContent='파일 미선택';if(s.label)s.label.value='';}refresh();show('새 곡의 보컬을 등록합니다.'); });
  window.addEventListener('pagehide', e => { if (!e.persisted) for(const s of slots) clear(s); });
  refresh();
})();

// Warp a smooth spectral envelope, leaving the harmonic bins and phases in place.
// 50% overlapped sine windows have complementary squared weights, including at edges.
function shiftFormants(channels,rate,semitones,protect=false){
  if(![44100,48000].includes(rate)||!Number.isFinite(semitones)||Math.abs(semitones)>3)throw Error('포먼트 설정 오류');
  if(!semitones)return channels;
  const N=2048,H=N/2,ratio=2**(semitones/12);
  const win=new Float64Array(N),rev=new Uint16Array(N),cos=new Float64Array(H),sin=new Float64Array(H);
  const re=new Float64Array(N),im=new Float64Array(N);
  for(let i=0;i<N;i++){
    win[i]=Math.sin(Math.PI*(i+.5)/N);
    rev[i]=(rev[i>>1]>>1)|((i&1)*H);
    if(i<H){cos[i]=Math.cos(2*Math.PI*i/N);sin[i]=Math.sin(2*Math.PI*i/N);}
  }
  function fft(sign){
    for(let i=0;i<N;i++){
      const j=rev[i];if(j<=i)continue;
      const a=re[i],b=im[i];re[i]=re[j];im[i]=im[j];re[j]=a;im[j]=b;
    }
    for(let half=1;half<N;half*=2){
      const step=H/half;
      for(let base=0;base<N;base+=2*half)for(let k=0;k<half;k++){
        const i=base+k,j=i+half,c=cos[k*step],s=sign*sin[k*step];
        const x=re[j]*c-im[j]*s,y=re[j]*s+im[j]*c;
        re[j]=re[i]-x;im[j]=im[i]-y;re[i]+=x;im[i]+=y;
      }
    }
  }
  const env=new Float64Array(H+1),temp=new Float64Array(H+1),radius=Math.round(155*N/rate);
  function smooth(src,dst){
    let sum=0;
    for(let i=0;i<=H+radius;i++){
      if(i<=H)sum+=src[i];
      if(i>2*radius)sum-=src[i-2*radius-1];
      if(i>=radius)dst[i-radius]=sum/(Math.min(H,i)-Math.max(0,i-2*radius)+1);
    }
  }
  return channels.map(input=>{
    const out=new Float32Array(input.length);
    for(let start=-H;start<input.length;start+=H){
      re.fill(0);im.fill(0);
      const lo=Math.max(0,-start),end=Math.min(N,input.length-start);
      for(let i=lo;i<end;i++)re[i]=(Number.isFinite(input[start+i])?input[start+i]:0)*win[i];
      fft(-1);
      for(let k=0;k<=H;k++)env[k]=re[k]*re[k]+im[k]*im[k];
      // Preserve unvoiced consonants in treble-dominant frames, without retiming.
      let amount=1;
      if(protect){
        let total=0,high=0;
        for(let k=1;k<=H;k++){
          total+=env[k];
          if(k*rate>=3600*N)high+=env[k];
        }
        amount=1-.85*Math.max(0,Math.min(1,(high/(total+1e-12)-.22)/.48));
      }
      smooth(env,temp);for(let k=0;k<=H;k++)temp[k]=Math.log(temp[k]+1e-7);smooth(temp,env);
      for(let k=1;k<H;k++){
        const hz=k*rate/N;if(hz>=8000)break;
        const p=k/ratio,j=Math.floor(p),moved=env[j]+(p-j)*(env[j+1]-env[j]);
        const weight=amount*Math.min(1,hz/300,(8000-hz)/2800);
        const gain=1+weight*(Math.min(2.5,Math.max(.4,Math.exp((moved-env[k])*0.5)))-1);
        re[k]*=gain;im[k]*=gain;re[N-k]*=gain;im[N-k]*=gain;
      }
      fft(1);
      for(let i=lo;i<end;i++)out[start+i]+=re[i]*win[i]/N;
    }
    return out;
  });
}
function renderVoiceMix({vocal,backing,rate,formant,tone,strength,compression,deess,params,mastering},progress){
  progress('보컬 포먼트·음색 보정');
  const shifted=shiftFormants(vocal,rate,formant,tone==='husky');
  const dynamics=dynamicsVoiceTracks(toneVoiceTracks(shifted,rate,tone,strength),rate,compression,deess);
  progress('반주 믹싱·마스터링');
  const result=mixVoiceTracks(dynamics.channels,backing,rate,...params,mastering);
  return {...result,compressionDb:dynamics.compressionDb,deessDb:dynamics.deessDb};
}
if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  self.onmessage=({data})=>{
    try{
      const result=renderVoiceMix(data,progress=>self.postMessage({progress}));
      self.postMessage({result},[result.mix,result.vocal,result.backing]);
    }catch(e){self.postMessage({error:e.message});}
  };
}
function renderAsync(data,signal,progress){
  if(signal?.aborted)throw Error('중단');
  if(typeof Worker==='undefined')return Promise.resolve(renderVoiceMix(data,progress));
  return new Promise((resolve,reject)=>{
    const worker=new Worker('voice.js?v=2026122321');
    const finish=(err,result)=>{worker.terminate();signal?.removeEventListener('abort',cancel);err?reject(err):resolve(result);};
    const cancel=()=>finish(Error('렌더링 중단'));
    signal?.addEventListener('abort',cancel,{once:true});
    worker.onerror=()=>finish(Error('오디오 처리 모듈 로드 실패'));
    worker.onmessage=({data})=>{
      if(data.progress)progress(data.progress);
      else finish(data.error?Error(data.error):null,data.result);
    };
    try{worker.postMessage(data,[...data.vocal,...data.backing].map(a=>a.buffer));}catch(e){finish(e);}
  });
}

// Optional, pitch-preserving vocal tone EQ. This is not a formant shifter.
const VOICE_TONES=Object.freeze({
  original:[],
  husky:[[175,0.9,2.5],[430,1,-1],[2750,0.9,1.4]],
  warm:[[180,1.0,2],[4000,0.85,-1.5]],
  rock:[[160,0.9,3],[3500,1.0,-2],[6500,0.8,-1]]
});
function toneVoiceTracks(channels,rate,preset='original',strength=100){
  if(!Number.isInteger(rate)||rate<8000||rate>48000||!Object.hasOwn(VOICE_TONES,preset)||!Number.isFinite(strength)||strength<0||strength>100)throw Error('음색 설정 범위 오류');
  if(!VOICE_TONES[preset].length||strength===0)return channels;
  return channels.map(input=>{
    const out=Float32Array.from(input,x=>Number.isFinite(x)?x:0);
    for(const [frequency,q,db] of VOICE_TONES[preset]){
      if(frequency>=rate/2)continue;
      const A=10**(db*strength/100/40),w=2*Math.PI*frequency/rate,alpha=Math.sin(w)/(2*q),cos=Math.cos(w);
      const a0=1+alpha/A,b0=(1+alpha*A)/a0,b1=-2*cos/a0,b2=(1-alpha*A)/a0,a1=-2*cos/a0,a2=(1-alpha/A)/a0;
      let z1=0,z2=0;
      for(let i=0;i<out.length;i++){
        const x=out[i],y=b0*x+z1;
        z1=b1*x-a1*y+z2;z2=b2*x-a2*y;out[i]=y;
      }
    }
    return out;
  });
}
// Linked-channel compressor and adaptive high-band attenuation for vocal sibilance.
// Zero strength bypasses processing. No makeup gain, pitch shift or time-stretch.
function dynamicsVoiceTracks(channels,rate,compression=0,deess=0){
  if(!Number.isInteger(rate)||rate<8000||rate>48000||![compression,deess].every(x=>Number.isFinite(x)&&x>=0&&x<=100))throw Error('다이내믹 설정 범위 오류');
  if(!Array.isArray(channels)||channels.length<1||channels.length>2||!channels[0].length||channels.some(x=>x.length!==channels[0].length))throw Error('보컬 채널 오류');
  if(compression===0&&deess===0)return {channels,compressionDb:0,deessDb:0};
  const n=channels[0].length,c=channels.length;
  const out=Array.from({length:c},()=>new Float32Array(n)),low=new Float64Array(c),x=new Float64Array(c),hi=new Float64Array(c);
  const lc=1-Math.exp(-2*Math.PI*Math.min(4500,rate*.3)/rate);
  const smooth=(ms)=>Math.exp(-1000/(rate*ms));
  const ea=smooth(6),er=smooth(85),da=smooth(2),dr=smooth(65),ca=smooth(12),cr=smooth(110);
  const follow=(before,target,attack,release)=>target+(before-target)*(target>before?attack:release);
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  let energy=0,highEnergy=0,compEnvelope=0,compReduction=0,deessReduction=0,maxComp=0,maxDeess=0;
  for(let i=0;i<n;i++){
    let full=0,high=0;
    for(let j=0;j<c;j++){
      x[j]=Number.isFinite(channels[j][i])?channels[j][i]:0;
      low[j]+=lc*(x[j]-low[j]);hi[j]=x[j]-low[j];
      full=Math.max(full,x[j]*x[j]);high=Math.max(high,hi[j]*hi[j]);
    }
    if(deess){
      energy=follow(energy,full,ea,er);highEnergy=follow(highEnergy,high,ea,er);
      const fraction=Math.sqrt(highEnergy/Math.max(energy,1e-12));
      const level=Math.sqrt(highEnergy);
      const target=5*deess/100*clamp((fraction-.22)/.45,0,1)*clamp((level-.015)/.06,0,1);
      deessReduction=follow(deessReduction,target,da,dr);
      const g=10**(-deessReduction/20);
      full=0;for(let j=0;j<c;j++){x[j]-=(1-g)*hi[j];full=Math.max(full,x[j]*x[j]);}
      maxDeess=Math.max(maxDeess,deessReduction);
    }
    if(compression){
      compEnvelope=follow(compEnvelope,full,ea,er);
      const db=10*Math.log10(Math.max(compEnvelope,1e-12));
      const target=clamp((db+18)*(1-1/2.5),0,8)*compression/100;
      compReduction=follow(compReduction,target,ca,cr);
      const g=10**(-compReduction/20);
      for(let j=0;j<c;j++)x[j]*=g;
      maxComp=Math.max(maxComp,compReduction);
    }
    for(let j=0;j<c;j++)out[j][i]=x[j];
  }
  return {channels:out,compressionDb:maxComp,deessDb:maxDeess};
}
// Stereo BS.1770-style K-weighted, gated integrated loudness estimate.
 // Complete 400 ms windows at 100 ms intervals; no true-peak oversampling.
function loudnessBlocks(read,n,rate){
  if(![44100,48000].includes(rate))throw Error('LUFS 분석은 44.1/48kHz에서 지원합니다.');
  const k=Math.tan(Math.PI*1681.974450955532/rate),q=.7071752369554193,v=10**(3.99984385397/20),m=v**.499666774155,d=1+k/q+k*k;
  const shelf=[(v+m*k/q+k*k)/d,2*(k*k-v)/d,(v-m*k/q+k*k)/d,2*(k*k-1)/d,(1-k/q+k*k)/d];
  const h=Math.tan(Math.PI*38.13547087613982/rate),hq=.5003270373253953,hd=1+h/hq+h*h;
  const highpass=[1,-2,1,2*(h*h-1)/hd,(1-h/hq+h*h)/hd];
  const z=Array.from({length:2},()=>[0,0,0,0]);
  const hop=rate/10,parts=[],blocks=[];let sum=0;
  for(let i=0;i<n;i++){
    for(let c=0;c<2;c++){
      const state=z[c],raw=read(c,i),x=Number.isFinite(raw)?raw:0;
      const y=shelf[0]*x+state[0];
      state[0]=shelf[1]*x-shelf[3]*y+state[1];state[1]=shelf[2]*x-shelf[4]*y;
      const w=highpass[0]*y+state[2];
      state[2]=highpass[1]*y-highpass[3]*w+state[3];state[3]=highpass[2]*y-highpass[4]*w;
      sum+=w*w;
    }
    if((i+1)%hop===0){
      parts.push(sum/hop);sum=0;if(parts.length>4)parts.shift();
      if(parts.length===4)blocks.push(parts.reduce((a,b)=>a+b,0)/4);
    }
  }
  return blocks;
}
function gatedLoudness(blocks,gain=1){
  const g2=gain*gain,abs=10**((-70+.691)/10);
  const valid=blocks.map(x=>x*g2).filter(x=>Number.isFinite(x)&&x>abs);
  if(!valid.length)return null;
  const avg=valid.reduce((a,b)=>a+b,0)/valid.length;
  const selected=valid.filter(x=>x>avg/10);
  return selected.length?-.691+10*Math.log10(selected.reduce((a,b)=>a+b,0)/selected.length):null;
}
// Offline mixdown: one gain factor for both stems and the mix preserves balance.
function mixVoiceTracks(vocal, backing, sampleRate, vocalDb=0, backingDb=0, offsetMs=0, mastering={}) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 48000) throw Error('지원하지 않는 샘플레이트');
  if (![vocalDb,backingDb,offsetMs].every(Number.isFinite) || Math.abs(vocalDb)>12 || Math.abs(backingDb)>12 || Math.abs(offsetMs)>500) throw Error('설정 범위 오류');
  const valid=a=>a.length>=1 && a.length<=2 && a[0].length>0 && a.every(x=>x.length===a[0].length);
  if (!valid(vocal)||!valid(backing)) throw Error('모노 또는 스테레오 파일이 필요합니다.');
  const shift=Math.round(offsetMs*sampleRate/1000), n=Math.max(vocal[0].length+shift,backing[0].length);
  if(n>sampleRate*360)throw Error('최대 6분까지 믹싱할 수 있습니다.');
  const val=(track,c,i)=>{const x=track[c%track.length][i];return Number.isFinite(x)?x:0;};
  const autoBalance=mastering.autoBalance===true,target=mastering.target??null;
  if(target!==null&&![-18,-16,-14].includes(target))throw Error('마스터링 목표 범위 오류');
  let balanceDb=0;
  if(autoBalance){
    const vl=gatedLoudness(loudnessBlocks((c,i)=>val(vocal,c,i-shift),n,sampleRate));
    const bl=gatedLoudness(loudnessBlocks((c,i)=>val(backing,c,i),n,sampleRate));
    if(vl!==null&&bl!==null)balanceDb=Math.max(-6,Math.min(6,bl-vl+1));
  }
  const vg=10**((vocalDb+balanceDb)/20),bg=10**(backingDb/20);
  let peak=0;
  for(let i=0;i<n;i++)for(let c=0;c<2;c++){
    const a=val(vocal,c,i-shift)*vg,b=val(backing,c,i)*bg;
    peak=Math.max(peak,Math.abs(a+b),Math.abs(a),Math.abs(b));
  }
  const measure=target!==null||autoBalance;
  const blocks=measure?loudnessBlocks((c,i)=>val(vocal,c,i-shift)*vg+val(backing,c,i)*bg,n,sampleRate):[];
  const before=gatedLoudness(blocks);
  const desired=target!==null&&before!==null?10**(Math.max(-24,Math.min(12,target-before))/20):1;
  // Common gain keeps individual stem WAVs aligned and reconstructible.
  const gain=peak>0?Math.min(desired,10**(-1/20)/peak):1;
  const after=gatedLoudness(blocks,gain);
  const buffers=Array.from({length:3},()=>{
    const buf=new ArrayBuffer(44+n*4),v=new DataView(buf);
    const str=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
    str(0,'RIFF');v.setUint32(4,buf.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,n*4,true);
    return v;
  });
  for(let i=0;i<n;i++)for(let c=0;c<2;c++){
    const a=val(vocal,c,i-shift)*vg*gain,b=val(backing,c,i)*bg*gain;
    const pos=44+i*4+c*2;
    buffers[0].setInt16(pos,Math.round((a+b)*32767),true);
    buffers[1].setInt16(pos,Math.round(a*32767),true);
    buffers[2].setInt16(pos,Math.round(b*32767),true);
  }
  return {mix:buffers[0].buffer,vocal:buffers[1].buffer,backing:buffers[2].buffer,duration:n/sampleRate,attenuationDb:20*Math.log10(gain),balanceDb,loudnessBefore:before,loudnessAfter:after,targetLufs:target,samplePeakDb:peak>0?20*Math.log10(peak*gain):null};
}
if(typeof module!=='undefined')Object.assign(module.exports,{shiftFormants,renderVoiceMix,mixVoiceTracks,toneVoiceTracks,dynamicsVoiceTracks,loudnessBlocks,gatedLoudness});
if(typeof document!=='undefined')(()=>{
  const $=id=>document.getElementById(id);
  const root=$('voiceMix');if(!root)return;
  let vocal=null,backing=null,busy=false,urls=[],revision=0;
  const status=$('vm-status'), run=$('vm-run'), audio=$('vm-audio'), vocalPreview=$('vm-vocal-audio');
  const dry=$('vm-before'), compare=$('vm-compare'), note=$('vm-compare-note');
  const players=[audio,vocalPreview,dry];
  let delay=0;
  function showTake(before){
    dry.hidden=$('vm-before-label').hidden=!before;
    vocalPreview.hidden=$('vm-after-label').hidden=before;
    $('vm-dry').disabled=before;
    $('vm-wet').disabled=!before;
  }
  async function switchTake(before){
    if(compare.hidden||before===!dry.hidden)return;
    const from=before?vocalPreview:dry, to=before?dry:vocalPreview;
    const pos=from.currentTime+(before?-delay:delay);
    const playing=!from.paused;
    if(!Number.isFinite(to.duration)){note.textContent='음원을 준비하고 있습니다. 잠시 후 다시 누르세요.';return;}
    if(pos<0||pos>=to.duration){note.textContent='두 보컬이 겹치는 구간으로 이동하세요.';return;}
    from.pause();
    to.currentTime=pos;
    to.volume=from.volume;to.muted=from.muted;to.playbackRate=from.playbackRate;
    showTake(before);
    note.textContent=(before?'A · 보정 전':'B · 보정 후')+' · 음량 차이가 있을 수 있습니다.';
    if(playing)try{await to.play();}catch{if(!to.hidden)note.textContent='재생 버튼을 누르세요.';}
  }
  $('vm-dry').addEventListener('click',()=>switchTake(true));
  $('vm-wet').addEventListener('click',()=>switchTake(false));
  function clear(){
    compare.hidden=true;showTake(false);
    for(const player of players){player.pause();player.removeAttribute('src');player.load();}
    for(const u of urls)URL.revokeObjectURL(u);urls=[];
    for(const k of ['mix','vocal','backing']){$('vm-download-'+k).removeAttribute('href');$('vm-download-'+k).hidden=true;}
  }
  function refresh(){run.disabled=busy||!vocal||!backing;}
  function setFile(k,f){
    if(!f)return;
    if(f.size===0||f.size>100*1024*1024){
      ++revision;clear();if(k==='vocal')vocal=null;else backing=null;
      $('vm-file-'+k).value='';$('vm-info-'+k).textContent='미선택';refresh();
      status.textContent='빈 파일이거나 100MB를 초과했습니다. 파일을 다시 선택하세요.';return;
    }
    ++revision;clear();
    if(k==='vocal')vocal=f;else backing=f;
    $('vm-info-'+k).textContent=f.name;
    status.textContent='보컬과 반주를 선택하고 합성하세요.';refresh();
  }
  for(const k of ['vocal','backing'])$('vm-file-'+k).addEventListener('change',e=>{setFile(k,e.target.files[0]);});
  root.addEventListener('voiceSelected',e=>{if(!busy){$('vm-file-vocal').value='';setFile('vocal',e.detail);root.scrollIntoView({block:'start'});}});
  function applyTonePreset(warm,husky=false){
    const values=warm?{tone:'warm','tone-strength':'70',compress:'40',deess:'30',master:'-16'}
                      :{tone:'original','tone-strength':'100',compress:'0',deess:'0',master:''};
    if(husky)Object.assign(values,{tone:'husky',formant:'-0.8','tone-strength':'80',compress:'35',deess:'20'});
    for(const [k,v] of Object.entries(values))$('vm-'+k).value=v;
    $('vm-balance').checked=warm;
    if(!warm)$('vm-formant').value='0';
    $('vm-tone').dispatchEvent(new Event('input'));
    status.textContent=(husky?'허스키 중저음 적용':warm?'중저음 발라드 설정 적용':'음색·다이내믹·자동 균형·목표 음량 해제')+' · 합성 실행을 눌러 확인하세요.';
  }
  $('vm-warm').addEventListener('click',()=>applyTonePreset(true));
  $('vm-husky').addEventListener('click',()=>applyTonePreset(true,true));
  $('vm-bypass').addEventListener('click',()=>applyTonePreset(false));
  for(const player of players)player.addEventListener('play',()=>{for(const other of players)if(other!==player)other.pause();});
  for(const k of ['vg','bg','offset','tone','tone-strength','formant','compress','deess','balance','master'])$('vm-'+k).addEventListener('input',()=>{++revision;clear();status.textContent='설정이 변경되었습니다. 다시 합성하세요.';});
  root.mixReady=()=>!busy;
  run.addEventListener('click',()=>renderMix());
  root.renderMix=renderMix;
  async function renderMix(signal,notify=()=>{}){
    if(busy||!vocal||!backing)throw Error('보컬과 반주를 확인하세요.');
    const formant=Number($('vm-formant').value);
    const sourceVocal=vocal,sourceBacking=backing;
    busy=true;clear();refresh();const version=revision;
    const params=['vg','bg','offset'].map(k=>Number($('vm-'+k).value));
    const tone=$('vm-tone').value,strength=Number($('vm-tone-strength').value);
    const compression=Number($('vm-compress').value),deess=Number($('vm-deess').value);
    const mastering={autoBalance:$('vm-balance').checked,target:$('vm-master').value===''?null:Number($('vm-master').value)};
    status.textContent='로컬에서 WAV 합성 중…';
    let ctx;
    try{
      const Ctx=window.AudioContext||window.webkitAudioContext;
      if(!Ctx)throw Error('Web Audio 미지원');
      ctx=new Ctx({sampleRate:44100});
      const a=await ctx.decodeAudioData(await sourceVocal.arrayBuffer());
      const b=await ctx.decodeAudioData(await sourceBacking.arrayBuffer());
      if(a.duration>360||b.duration>360)throw Error('최대 6분 음원만 지원합니다.');
      if(a.numberOfChannels>2||b.numberOfChannels>2)throw Error('모노 또는 스테레오 파일이 필요합니다.');
      const channels=x=>Array.from({length:x.numberOfChannels},(_,i)=>x.getChannelData(i).slice());
      if(version!==revision||signal?.aborted)throw Error('입력 변경 또는 중단');
      const result=await renderAsync({vocal:channels(a),backing:channels(b),rate:ctx.sampleRate,formant,tone,strength,compression,deess,params,mastering},signal,msg=>{
        if(version===revision){status.textContent=msg+' 중…';notify(msg);}
      });
      if(version!==revision||signal?.aborted)throw Error('입력 변경 또는 중단');
      for(const k of ['mix','vocal','backing']){
        const u=URL.createObjectURL(new Blob([result[k]],{type:'audio/wav'}));urls.push(u);
        const link=$('vm-download-'+k);link.href=u;link.download='MelodyGongbang_'+k+'.wav';link.hidden=false;
        if(k==='mix')audio.src=u;
        if(k==='vocal')vocalPreview.src=u;
      }
      dry.src=URL.createObjectURL(sourceVocal);urls.push(dry.src);
      delay=params[2]/1000;
      showTake(false);compare.hidden=false;
      note.textContent='B · 보정 후 재생 중 A를 누르면 같은 구간을 비교합니다. 음량 차이가 있을 수 있습니다.';
      status.textContent='합성 완료 · 포먼트 '+formant+' st · '+({original:'원음',warm:'따뜻한 중저음 EQ',husky:'중저음과 자음 강조',rock:'묵직한 락발라드 EQ'}[tone])+' · '+result.duration.toFixed(1)+'초 · 컴프레서 최대 감쇠 '+result.compressionDb.toFixed(1)+' dB · 치찰음 대역 최대 감쇠 '+result.deessDb.toFixed(1)+' dB · 공통 출력 게인 '+result.attenuationDb.toFixed(1)+' dB'+(mastering.autoBalance?' · 보컬 자동 보정 '+result.balanceDb.toFixed(1)+' dB':'')+(mastering.target!==null||mastering.autoBalance?' · 예상 통합 음량 '+(result.loudnessAfter===null?'측정 불가':result.loudnessAfter.toFixed(1)+' LUFS')+' · 샘플 피크 '+(result.samplePeakDb===null?'무음':result.samplePeakDb.toFixed(1)+' dBFS'):'')+(mastering.target!==null&&result.loudnessAfter!==null&&Math.abs(result.loudnessAfter-mastering.target)>.5?' · 피크/게인 한도로 목표 음량 미달 또는 초과':'')+(Math.abs(a.duration-b.duration)>.25?' · 원본 파일 길이가 다릅니다. 싱크를 확인하세요.':'');
          return new Blob([result.mix],{type:'audio/wav'});
    }catch(e){if(version===revision)status.textContent='합성 실패: '+e.message;if(signal)throw e;}
    finally{if(ctx)try{await ctx.close();}catch{}busy=false;refresh();}
  }
  document.addEventListener('voiceSourceReset',()=>{++revision;clear();vocal=null;backing=null;for(const k of ['vocal','backing']){$('vm-file-'+k).value='';$('vm-info-'+k).textContent='미선택';}refresh();status.textContent='새 곡의 반주를 등록합니다.';});
  window.addEventListener('pagehide',e=>{if(!e.persisted)clear();});
  refresh();
})();

// Applio Desktop Workflow API, accessible only from the loopback Studio.
if(typeof document!=='undefined')(()=>{
  const $=id=>document.getElementById(id);
  if(!$('voiceAuto'))return;
  const local=location.origin==='http://127.0.0.1:8765';
  const status=$('va-status'), model=$('va-model'), index=$('va-index'), connect=$('va-connect'), run=$('va-run');
  let flow=null;
  let connected=false,busy=false,profiles=[],indices=[],separators=[];
  let savedAvailable=false,storeSupported=false,checkedPort='',keyStatusSeq=0;
  // Chromium masks a text field without creating a browser-password credential pair.
  // Use a password field only on browsers that cannot mask text with CSS.
  if(!globalThis.CSS?.supports('-webkit-text-security','disc'))$('va-key').type='password';
  $('va-key').value='';
  let permissionReady=false,permissionHint='Applio 연결 대기 중';
  const describe=s=>status.textContent=s;
  const baseName=p=>p.split(/[\\/]/).pop();
  const folder=p=>p.replace(/\\/g,'/').split('/').slice(0,-1).join('/');
  function refresh(){
    $('chain-run').disabled=!local||busy||!!flow||!connected||!model.value||!$('vs-model').value||!$('va-consent').checked||!$('vs-song').files.length;
    connect.disabled=!local||busy||!!flow?.quality;
    run.disabled=!local||busy||!!flow?.quality||!connected||!model.value||!$('va-consent').checked||!$('vc-file-original').files.length;
    for(const key of ['port','key','model','index','embedder','slot','consent'])$('va-'+key).disabled=busy||!local||!!flow?.quality;
    $('vs-load').disabled=!local||busy||!connected||!!flow?.quality;
    $('vs-run').disabled=!local||busy||!!flow?.quality||!connected||!$('vs-model').value||!$('vs-song').files.length||!$('va-consent').checked;
    for(const k of ['song','model','device'])$('vs-'+k).disabled=busy||!local||!!flow?.quality;
    if(selectedPipeline){
      const ready=connected&&separators.some(m=>m.id===$('vs-model').value)&&(keep()||profiles.includes(model.value));
      $('va-consent').disabled=busy||!!flow;
      permissionReady=ready;
      permissionHint=busy||flow?'작업 중입니다.':!connected?'먼저 Applio를 연결하세요.':!keep()&&!profiles.includes(model.value)?'내 목소리 모델을 선택하세요.':!ready?'보컬·반주 분리 모델을 확인하세요.':!$('va-consent').checked?'사용 권한을 확인하세요.':'시작할 수 있습니다.';
      const one=connected&&separators.length===1&&$('vs-model').value===separators[0].id;
      const section=$('voiceSeparate'),details=$('voice-separation-settings');
      if(one){
        if(details.parentElement!==$('voice-advanced-settings'))$('voice-advanced-settings').append(details);
        section.hidden=true;
      }else{
        if(details.parentElement!==section)section.append(details);
        section.hidden=false;
      }
      window.frameElement.dispatchEvent(new window.parent.Event('voice-permission'));
    }
    qualityRefresh();
    showKeyStatus();
    if(embedded && $('voice-connection-state')){
      $('voice-connection-state').textContent=busy?'처리 중…':connected?(savedForPort()&&!token()?'Applio 연결됨 · API 키 저장됨':'Applio 연결됨'):savedForPort()?'저장된 API 키 있음':'Applio 연결 필요';
      $('voice-connection-state').dataset.connected=String(connected);
    }
  }
  function opts(select,values,empty){
    select.replaceChildren();
    if(empty!==null)select.add(new Option(empty,''));
    for(const p of values)select.add(new Option(baseName(p)+' — '+folder(p),p));
  }
  // Accept either the raw key or a pasted Authorization value, exactly once.
  const token=()=>$('va-key').value.trim().replace(/^Bearer\s+/i,'').trim();
  const keyHelp='Applio의 API 및 워크플로에서 새 키 생성/회전 → 표시된 원문 키 복사 → 여기에 붙여넣기. 기존 키는 회전하면 무효가 됩니다. 설정 파일의 해시는 키가 아닙니다.';
  const keyHeaders=()=>({'X-Melody-Voice':'1','X-Applio-Port':$('va-port').value});
  const savedForPort=()=>savedAvailable&&checkedPort===$('va-port').value;
  const auth=(remember=false)=>{
    const key=token(),headers=keyHeaders();
    if(!key&&savedForPort())return {...headers,'X-Melody-Use-Saved':'1'};
    if(!/^[!-~]{1,128}$/.test(key))throw Error('API 키가 비어 있거나 형식이 잘못되었습니다. '+keyHelp);
    return {...headers,Authorization:'Bearer '+key,...(remember&&storeSupported&&$('va-remember').checked?{'X-Melody-Remember':'1'}:{})};
  };
  function showKeyStatus(){
    $('va-storage').hidden=!local||!storeSupported;
    $('va-key-actions').hidden=!local;
    $('va-use-saved').disabled=busy||!savedForPort();
    $('va-paste-key').disabled=busy||!local;
    $('va-forget').disabled=busy||!savedForPort();
    $('va-remember').disabled=busy||!storeSupported;
    $('va-key').placeholder=savedForPort()?'저장된 키 사용 · 새 키 입력 시 교체':'Applio API 키 입력';
    $('va-key-state').textContent=savedForPort()?'이 PC에 암호화 저장된 키가 있습니다.':'연결 성공 후 Windows에 암호화 저장합니다.';
  }
  async function readKeyStatus(){
    const seq=++keyStatusSeq,port=$('va-port').value;
    savedAvailable=false;storeSupported=false;checkedPort=port;showKeyStatus();
    if(!local)return;
    try{
      const r=await fetch('/voice-api/key-status',{headers:keyHeaders(),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!r.ok)return;
      const data=await r.json();
      if(seq!==keyStatusSeq)return;
      storeSupported=data.supported===true;savedAvailable=storeSupported&&data.saved===true;
    }catch{}finally{if(seq===keyStatusSeq)showKeyStatus();}
  }
  $('va-use-saved').addEventListener('click',()=>{
    if(busy||!local||!savedForPort())return;
    $('va-key').value='';
    connect.click();
  });
  $('va-paste-key').addEventListener('click',async()=>{
    if(busy||!local)return;
    const port=$('va-port').value;
    try{
      const text=await navigator.clipboard.readText();
      if(busy||port!==$('va-port').value)return;
      const key=text.trim().replace(/^Bearer\s+/i,'').trim();
      if(!/^[!-~]{1,128}$/.test(key))throw Error('invalid key');
      $('va-key').value=key;
      $('va-key').dispatchEvent(new Event('input'));
      await readKeyStatus();
      if(busy||port!==$('va-port').value||token()!==key)return;
      if(storeSupported)$('va-remember').checked=true;
      connect.click();
    }catch{
      $('va-key').value='';$('va-key').dispatchEvent(new Event('input'));$('va-key').focus();
      describe('새 API 키를 복사한 뒤 입력란에 Ctrl+V로 붙여넣고 연결 버튼을 누르세요.');
    }
  });
  $('va-forget').addEventListener('click',async()=>{
    if(!local||busy||!savedForPort())return;
    try{
      const r=await fetch('/voice-api/key-forget',{method:'POST',headers:keyHeaders(),cache:'no-store',redirect:'error'});
      if(!r.ok)throw Error();
      $('va-key').value='';$('va-key').dispatchEvent(new Event('input'));
      await readKeyStatus();describe('저장된 API 키를 삭제했습니다.');
    }catch{describe('저장된 키를 삭제하지 못했습니다.');}
  });
  const keyLink=$('va-key-help');
  function updateKeyLink(){
    const port=$('va-port').value;
    const valid=local&&/^\d{1,5}$/.test(port)&&Number(port)>=1024&&Number(port)<=65535&&![8765,8001].includes(Number(port));
    keyLink.hidden=!valid;
    if(valid)keyLink.href='http://127.0.0.1:'+Number(port)+'/api-access';
    else keyLink.removeAttribute?.('href');
  }
  $('va-port').addEventListener('input',updateKeyLink);
  updateKeyLink();
  async function call(path,headers,body){
    const timeout=AbortSignal.timeout(130000);
    const signal=flow?AbortSignal.any([flow.signal,timeout]):timeout;
    const r=await fetch('/voice-api/'+path,{method:body?'POST':'GET',headers,body,cache:'no-store',redirect:'error',signal});
    if(!r.ok){
      if(r.status===401)throw Error('HTTP 401 · Applio API 인증 실패. '+keyHelp);
      if(r.status===404)throw Error('HTTP 404 · Applio Workflow API 경로가 없습니다. Desktop 버전 및 포트를 확인하세요.');
      if(r.status===502)throw Error('HTTP 502 · 로컬 Applio 서버 연결 또는 응답 오류. 실행 상태와 포트를 확인하세요.');
      throw Error('HTTP '+r.status+' · Applio 실행, 포트 및 작업 로그를 확인하세요.');
    }
    return r;
  }
  function pickIndex(){
    const match=indices.filter(p=>folder(p)===folder(model.value));
    opts(index,match,'인덱스 없음');
    if(match.length===1)index.value=match[0];
  }
  for(const k of ['port','key'])$('va-'+k).addEventListener('input',()=>{connected=false;separators=[];opts($('vs-model'),[],'연결 필요');opts(model,[],'연결 필요');opts(index,[],'인덱스 없음');refresh();});
  function resetPermission(){
    $('va-consent').checked=false;
    const selected=separators.find(x=>x.id===$('vs-model').value);
    const names=[!keep()&&baseName(model.value),!(selectedPipeline&&separators.length===1)&&(selected?.name||selected?.id)].filter(Boolean);
    $('va-rights').textContent=(names.length?names.join(' · ')+' — ':'')+
      '모델별 이용 조건을 확인하세요.';
    refresh();
  }
  model.addEventListener('change',()=>{pickIndex();resetPermission();});
  index.addEventListener('change',resetPermission);
  $('keep-original').addEventListener('change',resetPermission);
  for(const k of ['port','key'])$('va-'+k).addEventListener('input',resetPermission);
  $('vc-file-original').addEventListener('change',refresh);
  $('va-consent').addEventListener('change',refresh);
  connect.addEventListener('click',async()=>{
    if(busy||!local)return;
    if(!token()&&!savedForPort()){describe('Applio의 API 키를 입력하세요. '+keyHelp);return;}
    busy=true;connected=false;resetPermission();describe('로컬 Applio 모델 조회 중…');
    try{
      await readKeyStatus();
      const data=await (await call('models',auth(true))).json();
      if(data.mgKeySaved===true){savedAvailable=true;checkedPort=$('va-port').value;$('va-key').value='';showKeyStatus();}
      if(!Array.isArray(data.models)||!Array.isArray(data.indexes))throw Error('이 Applio 버전의 모델 목록 형식이 다릅니다.');
      profiles=data.models.filter(p=>typeof p==='string'&&/\.pth$/i.test(p)&&!/^([GD])_/i.test(baseName(p)));
      indices=data.indexes.filter(p=>typeof p==='string'&&/\.index$/i.test(p));
      // Show ChamMuse first if present, but never select a voice model without the user.
      if(embedded){
        const rank=p=>/cham+m?us(?:e)?/i.test(p)?0:1;
        profiles.sort((a,b)=>rank(a)-rank(b)||baseName(a).localeCompare(baseName(b)));
      }
      opts(model,profiles,'목소리 모델 선택');
      // Prefer the user's approved model only when its name or numbered checkpoint is unique.
      const preferred=[]; // 상용판: 출처 미확인 음성 모델 자동 선택 없음
      if(preferred.length===1)model.value=preferred[0];
      pickIndex();connected=true;resetPermission();
      describe(profiles.length+'개 모델을 조회했습니다. '+(preferred.length===1
        ?'모델 및 학습 임베더를 확인하세요.'+(index.value?'':' 인덱스 없음: 검색 보정 없이 변환합니다.')
        :'직접 모델을 선택하세요.')+(data.mgKeySaved===true?' · API 키 암호화 저장 완료':data.mgKeySaved===false?' · API 키 저장 실패 (이번 연결만 사용)':''));
    }catch(e){describe('연결 실패: '+e.message);if(embedded)$('voice-key-settings').open=true;}
    finally{busy=false;refresh();}
    if(embedded&&connected){
      if(savedForPort()&&!token())$('voice-key-settings').open=false;
      await loadSeparators();
    }
  });
  run.addEventListener('click',()=>convert());
  const voiceInspection=new WeakMap();
  async function inspectVoiceResult(source,result){
    const ctx=new AudioContext();
    try{
      const read=async file=>{
        const b=await ctx.decodeAudioData(await file.arrayBuffer());
        return voiceSignalStats(Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i)),b.sampleRate);
      };
      const input=await read(source),output=await read(result);
      const check=voiceResultCheck(input,output);
      if(check.fatal)throw Error(check.fatal);
      voiceInspection.set(result,check);
      return check;
    }finally{await ctx.close().catch(()=>{});}
  }
  async function convert(testSource=null){
    if(!testSource&&(run.disabled||flow?.quality))return;
    if(testSource&&(!flow?.quality||busy||!local||!connected||!$('va-consent').checked))return;
    const source=testSource||$('vc-file-original').files[0], pth=model.value, idx=index.value, slot=$('va-slot').value;
    if(!profiles.includes(pth)||idx&&(!indices.includes(idx)||folder(idx)!==folder(pth))||!['a','b'].includes(slot))return;
    if(!source||source.size===0||source.size>100*1024*1024){describe('원본 파일 최대 100MB까지 지원합니다.');return;}
    busy=true;refresh();let jobId='';const started=Date.now();
    const elapsed=()=>Math.max(0,Math.round((Date.now()-started)/1000))+'초';
    try{
      const headers=auth(), fd=new FormData();
      fd.append('audio',source);fd.append('pthPath',pth);if(idx)fd.append('indexPath',idx);
      const cfg=inferenceConfig();
      fd.append('indexRate',idx?String(cfg.indexRate):'0');fd.append('pitch',String(cfg.pitch));fd.append('f0Method',cfg.f0Method);
      fd.append('embedderModel',cfg.embedderModel);fd.append('exportFormat','WAV');
      describe('Applio에 변환 요청 중…');
      const data=await (await call('convert',headers,fd)).json();
      if(typeof data.jobId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(data.jobId))throw Error('작업 ID를 받지 못했습니다.');
      jobId=data.jobId;
      let done=false;
      for(let n=0;n<600;n++){
        flow?.signal.throwIfAborted();
        await new Promise(r=>setTimeout(r,3000));
        const {job}=await (await call('jobs/'+jobId,headers)).json();
        if(!job||typeof job.status!=='string')throw Error('작업 응답 형식이 다릅니다.');
        if(job.status==='done'){done=true;break;}
        if(['error','cancelled','canceled','failed'].includes(job.status))throw Error('Applio 작업 실패/취소. Applio에서 작업 로그를 확인하세요.');
        describe('변환 진행 중 · '+job.status+' · 경과 '+elapsed()+' · 작업 '+jobId);
      }
      if(!done)throw Error('대기 시간이 초과되었습니다. Applio에서 작업 상태를 확인하세요.');
      const res=await call('jobs/'+jobId+'/content',headers);
      const blob=await res.blob();
      if(blob.size<12||blob.size>150*1024*1024)throw Error('변환 파일이 비어 있거나 너무 큽니다.');
      if(!testSource&&$('vc-file-original').files[0]!==source)throw Error('변환 중 원본 보컬이 변경되었습니다. Applio 작업 기록에서 결과를 확인하세요.');
      const result=new File([blob],baseName(pth).replace(/\.pth$/i,'')+'_converted.wav',{type:'audio/wav'});
      const inspection=await inspectVoiceResult(source,result);
      if(!testSource&&$('vc-file-original').files[0]!==source)throw Error('변환 중 원본 보컬이 변경되었습니다.');
      if(testSource)return result;
      const dt=new DataTransfer();dt.items.add(result);
      $('vc-name-'+slot).value=baseName(pth).replace(/\.pth$/i,'');
      $('vc-file-'+slot).files=dt.files;$('vc-file-'+slot).dispatchEvent(new Event('change'));
      describe('변환 완료 · '+elapsed()+' · 비교 슬롯 '+slot.toUpperCase()+'에 등록했습니다. '+inspection.label+' · 원본과 타이밍을 비교한 뒤 합성하세요.');
      return result;
    }catch(e){describe('변환 실패: '+e.message+(jobId?' · 작업 ID '+jobId:''));}
    finally{busy=false;refresh();}
  }
  const sepStatus=$('vs-status'), sepModel=$('vs-model');
  const norm=x=>String(x??'').toLowerCase().replace(/[^a-z]/g,'');
  const stemType=x=>({vocals:'vocal',vocal:'vocal',instrumental:'backing',novocals:'backing',accompaniment:'backing'})[norm(x)]||'';
  function registerFile(id,file){
    const dt=new DataTransfer();dt.items.add(file);
    $(id).files=dt.files;$(id).dispatchEvent(new Event('change'));
  }
  $('vs-song').addEventListener('change',refresh);sepModel.addEventListener('change',resetPermission);
  $('vs-load').addEventListener('click',loadSeparators);
  async function loadSeparators(){
    if($('vs-load').disabled)return;
    busy=true;separators=[];refresh();sepStatus.textContent='설치된 분리 모델 조회 중…';
    sepModel.replaceChildren(new Option('모델 선택',''));
    try{
      const data=await (await call('separation-models',auth())).json();
      if(!Array.isArray(data.models))throw Error('분리 모델 목록 형식이 다릅니다.');
      separators=data.models.filter(m=>m?.downloaded===true&&typeof m.id==='string'&&Array.isArray(m.stems)&&m.stems.length===2&&m.stems.some(x=>stemType(x)==='vocal')&&m.stems.some(x=>stemType(x)==='backing'));
      for(const m of separators)sepModel.add(new Option(String(m.name||m.id),m.id));
      if(separators.length===1)sepModel.value=separators[0].id;
      else if(embedded){
        const preferred=separators.filter(m=>/^mdx[- ]net main$/i.test(String(m.name||'').trim()));
        if(preferred.length===1)sepModel.value=preferred[0].id;
      }
      if(embedded)$('voice-separation-settings').open=!sepModel.value;
      sepStatus.textContent=separators.length?separators.length+'개 설치 모델을 찾았습니다.':'설치된 보컬/반주 2트랙 모델이 없습니다. Applio에서 먼저 설치하세요.';
    }catch(e){sepStatus.textContent='조회 실패: '+e.message;}
    finally{busy=false;resetPermission();}
  }
  $('vs-run').addEventListener('click',()=>separate());
  async function separate(testInput=null){
    if(!testInput&&($('vs-run').disabled||flow?.quality))return;
    if(testInput&&(!flow?.quality||busy||!local||!connected||!$('va-consent').checked))return;
    const input=testInput||$('vs-song').files[0], id=sepModel.value, device=$('vs-device').value;
    if(!input||input.size<=0||input.size>100*1024*1024){sepStatus.textContent='입력 파일은 최대 100MB입니다.';return;}
    if(!separators.some(m=>m.id===id)||!['cpu','auto'].includes(device))return;
    busy=true;refresh();let jobId='';
    try{
      const headers=auth(), fd=new FormData();
      fd.append('audio',input);fd.append('model',id);fd.append('outputFormat','WAV');fd.append('singleStem','all');fd.append('device',device);
      sepStatus.textContent='Applio 분리 요청 중…';
      const data=await (await call('separate',headers,fd)).json();
      if(typeof data.jobId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(data.jobId))throw Error('작업 ID를 받지 못했습니다.');
      jobId=data.jobId;let result=null;
      for(let n=0;n<600;n++){
        flow?.signal.throwIfAborted();
        await new Promise(r=>setTimeout(r,3000));
        const {job}=await (await call('jobs/'+jobId,headers)).json();
        if(!job||typeof job.status!=='string')throw Error('작업 응답 형식이 다릅니다.');
        if(job.status==='done'){result=job.result;break;}
        if(['error','cancelled','canceled','failed'].includes(job.status))throw Error('Applio 분리 실패/취소. 작업 로그를 확인하세요.');
        sepStatus.textContent='분리 진행 중 · '+job.status+' · 작업 '+jobId;
      }
      if(!result||!Array.isArray(result.stems))throw Error('분리 결과를 확인하지 못했습니다. Applio 작업 기록을 확인하세요.');
      const {artifacts}=await (await call('jobs/'+jobId+'/artifacts',headers)).json();
      if(!Array.isArray(artifacts))throw Error('다운로드 목록 형식이 다릅니다.');
      const files={};
      for(const type of ['vocal','backing']){
        const stem=result.stems.filter(x=>stemType(x.label)===type&&typeof x.file==='string');
        if(stem.length!==1)throw Error('보컬/반주 구분을 확정할 수 없습니다. 수동 파일 선택을 이용하세요.');
        const matches=artifacts.filter(x=>x.name===baseName(stem[0].file));
        if(matches.length!==1||typeof matches[0].url!=='string')throw Error('분리된 '+type+' 파일을 특정할 수 없습니다.');
        const prefix='/v1/jobs/'+jobId+'/artifacts/';
        if(!matches[0].url.startsWith(prefix)||!/^[0-9]{1,3}$/.test(matches[0].url.slice(prefix.length)))throw Error('다운로드 경로 형식 오류');
        const blob=await (await call('jobs/'+jobId+'/artifacts/'+matches[0].url.slice(prefix.length),headers)).blob();
        if(blob.size<12||blob.size>100*1024*1024)throw Error('분리된 파일이 비어 있거나 100MB를 초과합니다.');
        files[type]=new File([blob],type==='vocal'?'Lead_Vocals.wav':'Instrumental_MR.wav',{type:'audio/wav'});
      }
      if(testInput)return files;
      document.dispatchEvent(new Event('voiceSourceReset'));
      registerFile('vc-file-original',files.vocal);registerFile('vm-file-backing',files.backing);
      sepStatus.textContent='분리 완료 · 원본 보컬 및 반주 슬롯에 등록했습니다. 위에서 변환 모델을 선택하고 목소리를 변환하세요.';
      return files;
    }catch(e){sepStatus.textContent='분리 실패: '+e.message+(jobId?' · 작업 ID '+jobId:'');}
    finally{busy=false;refresh();}
  }
  const panel=$('voiceMix'),chain=$('chain-run'),cancel=$('chain-stop'),report=$('chain-status');
  const embedded=local&&location.search==='?pipeline'&&window.parent!==window;
  const selectedPipeline=embedded&&window.frameElement?.id==='voice-work';
  $('chain-box').hidden=!local;
  const keep=()=>embedded&&$('keep-original').checked;
  const quality=$('voice-quality'), qualityControls=['vq-start','vq-index-rate','vq-pitch','vq-f0','vq-save','vq-reset','vq-test','vq-use-a','vq-use-b'];
  let qualityCache=null,qualityResults={a:null,b:null},qualityNext='a',qualityKey='',qualityAbort=null,qualityUrls={};
  const configDefaults=()=>({indexRate:.75,pitch:0,f0Method:'rmvpe',embedderModel:$('va-embedder').value});
  function inferenceConfig(){
    return voiceInferenceSettings(selectedPipeline&&quality?{indexRate:Number($('vq-index-rate').value),pitch:$('vq-pitch').value===''?NaN:Number($('vq-pitch').value),f0Method:$('vq-f0').value,embedderModel:$('va-embedder').value}:configDefaults());
  }
  function configKey(){return 'mg-voice-quality-v1:'+String($('va-port').value)+':'+model.value;}
  function applyConfig(cfg){
    const v=voiceInferenceSettings(cfg);
    $('vq-index-rate').value=String(v.indexRate);$('vq-pitch').value=String(v.pitch);$('vq-f0').value=v.f0Method;$('va-embedder').value=v.embedderModel;
  }
  function restoreConfig(){
    if(!selectedPipeline||!quality)return;
    applyConfig({...configDefaults(),embedderModel:'contentvec'});
    try{const raw=localStorage.getItem(configKey());if(raw&&model.value)applyConfig(JSON.parse(raw));}catch{}
  }
  function qualityRefresh(){
    if(!selectedPipeline||!quality)return;
    const locked=busy||!!flow,enabled=connected&&!keep()&&profiles.includes(model.value)&&separators.some(x=>x.id===sepModel.value)&&$('va-consent').checked;
    quality.hidden=keep();
    for(const id of qualityControls)$(id).disabled=locked;
    $('vq-test').disabled=locked||!enabled;
    $('vq-save').disabled=locked||!connected||!model.value;
    $('vq-reset').disabled=locked||!model.value;
    $('vq-cancel').disabled=!qualityAbort;
    for(const slot of ['a','b'])$('vq-use-'+slot).disabled=locked||!qualityResults[slot]||qualityResults[slot].model!==model.value||qualityResults[slot].index!==index.value||qualityResults[slot].port!==$('va-port').value;
    $('vq-model-info').textContent=model.value?baseName(model.value)+' · '+(index.value?baseName(index.value):'인덱스 미선택 (RVC 검색 보정 없음)')+' · '+$('va-embedder').value+' — 학습 때 사용한 임베더인지 확인하세요.':'먼저 내 목소리 모델을 선택하세요.';
  }
  function setQualityAudio(id,blob){
    const el=$(id);el.pause();
    if(qualityUrls[id])URL.revokeObjectURL(qualityUrls[id]);
    if(blob){const url=URL.createObjectURL(blob);qualityUrls[id]=url;el.src=url;}
    else{delete qualityUrls[id];el.removeAttribute('src');el.load();}
  }
  function clearQuality(){
    for(const id of ['vq-original','vq-backing','vq-a','vq-b'])setQualityAudio(id,null);
    qualityResults={a:null,b:null};qualityNext='a';qualityCache=null;qualityKey='';
    for(const slot of ['a','b'])$('vq-'+slot+'-info').textContent='';
    $('vq-results').hidden=true;
  }
  async function excerpt(blob,start){
    if(!blob?.size||blob.size>MAX_FILE_BYTES)throw Error('100MB 이하의 선택곡을 사용하세요.');
    const ctx=new AudioContext();
    try{
      const b=await ctx.decodeAudioData(await blob.arrayBuffer());
      const channels=Array.from({length:Math.min(2,b.numberOfChannels)},(_,i)=>b.getChannelData(i));
      return new File([encodeVoiceExcerpt(channels,b.sampleRate,start,20)],'voice-quality-20s.wav',{type:'audio/wav'});
    }finally{await ctx.close().catch(()=>{});}
  }
  async function qualityTest(){
    if($('vq-test').disabled||!selectedPipeline||!local||flow||busy)return;
    const track=window.parent.getDawSong?.();
    if(!track?.blob){$('vq-status').textContent='먼저 곡을 선택하세요.';return;}
    let cfg,start;
    try{
      cfg=inferenceConfig();start=Number($('vq-start').value);
      if($('vq-start').value===''||!Number.isInteger(start)||start<0||start>1800)throw Error('시험 시작 위치를 확인하세요.');
    }catch(e){$('vq-status').textContent=e.message;return;}
    const clipKey=JSON.stringify([track.id,start,sepModel.value,$('vs-device').value]), modelKey=JSON.stringify([clipKey,$('va-port').value,model.value,index.value]);
    if(qualityKey!==modelKey){clearQuality();qualityKey=modelKey;}
    const controller=qualityAbort=new AbortController(),state={quality:true,signal:controller.signal};
    flow=state;qualityRefresh();refresh();
    try{
      if(!qualityCache){
        $('vq-status').textContent='20초 구간 추출 및 보컬·반주 분리 중…';
        const clip=await excerpt(track.blob,start);controller.signal.throwIfAborted();
        qualityCache=await separate(clip);
        controller.signal.throwIfAborted();
        if(!qualityCache)throw Error(sepStatus.textContent);
        setQualityAudio('vq-original',qualityCache.vocal);setQualityAudio('vq-backing',qualityCache.backing);
      }
      $('vq-song').textContent=track.name+' · '+start+'초부터 최대 20초';
      $('vq-status').textContent='ChamMuse 등 선택한 모델로 시험 변환 중…';
      $('vq-results').hidden=false;
      const result=await convert(qualityCache.vocal);
      controller.signal.throwIfAborted();
      if(!result)throw Error(status.textContent);
      const slot=qualityNext;qualityNext=slot==='a'?'b':'a';
      qualityResults[slot]={cfg,model:model.value,index:index.value,port:$('va-port').value};
      setQualityAudio('vq-'+slot,result);
      $('vq-'+slot+'-info').textContent=baseName(model.value)+' · 인덱스 '+(index.value?cfg.indexRate:0)+' · 피치 '+cfg.pitch+' · '+cfg.f0Method+' · '+cfg.embedderModel+' · '+voiceInspection.get(result).label;
      $('vq-status').textContent='시험 완료 · '+slot.toUpperCase()+' 보컬을 비교하세요. 전체 곡은 아직 변경하지 않았습니다.';
    }catch(e){if(!qualityCache)qualityKey='';$('vq-status').textContent=controller.signal.aborted?'시험 중단 · 이미 시작한 Applio 작업은 계속될 수 있습니다.':'시험 실패: '+e.message;}
    finally{if(flow===state)flow=null;qualityAbort=null;refresh();}
  }

  if(embedded){
    $('keep-wrap').hidden=false;
    if(selectedPipeline)$('keep-original').checked=false;
    function makeDetails(id,title){
      const el=document.createElement('details'),summary=document.createElement('summary');
      el.id=id;summary.textContent=title;el.append(summary);return el;
    }
    const auto=$('voiceAuto'),keySettings=makeDetails('voice-key-settings','API 키 설정 · 변경 / 삭제');
    const keyLayout=$('va-port').closest('.layout'),keyControls=connect.closest('.controls'),keyNote=keyControls.nextElementSibling;
    auto.querySelector('h2').textContent='Applio 연결 및 목소리 선택';
    auto.querySelector('p').hidden=true;
    const connectionState=document.createElement('strong');
    connectionState.id='voice-connection-state';connectionState.setAttribute('role','status');
    auto.insertBefore(connectionState,keyLayout);
    auto.insertBefore(keySettings,keyLayout);
    keySettings.append(keyLayout,$('va-key-actions'),$('va-storage'),$('va-key-help'),keyNote);
    // The main connect button remains visible even when key settings close.
    keyControls.append(connect);
    connect.textContent='Applio 연결 / 모델 새로고침';
    keySettings.open=true;
    const settings=$('conversion-settings'),voiceLabel=model.closest('label');
    auto.insertBefore(voiceLabel,settings);
    voiceLabel.id='voice-model-label';
    voiceLabel.firstChild.textContent='내 목소리 모델 (ChamMuse 등)';
    auto.insertBefore($('keep-wrap'),settings);
    $('keep-wrap').lastChild.textContent='원곡 보컬 그대로 사용 (목소리 대체 안 함)';
    const advanced=makeDetails('voice-model-settings','모델 세부 설정 · 인덱스 / 임베더');
    settings.replaceWith(advanced);advanced.append(settings);
    const separation=$('voiceSeparate'),sepDetails=makeDetails('voice-separation-settings','분리 세부 설정 · 연산 장치 / 모델 새로고침');
    separation.querySelector('h2').textContent='보컬·반주 분리';
    const sepLayout=sepModel.closest('.layout'),sepLabel=sepModel.closest('label');
    separation.insertBefore(sepLabel,sepLayout);
    sepLayout.replaceWith(sepDetails);sepDetails.append(sepLayout,$('vs-load').closest('.controls'),sepStatus,separation.querySelector('small'));
    const consent=$('va-consent').closest('label');
    auto.insertBefore(status,voiceLabel);
    // Keep the actual permission checkbox visible in the main workflow.
    auto.insertBefore(consent,advanced);
    if(selectedPipeline&&quality){
      auto.append(quality);quality.hidden=false;
      // The trained embedder belongs beside the inference settings, not inside nested menus.
      quality.querySelector('.layout').append($('va-embedder').closest('label'));
      $('vq-test').onclick=qualityTest;
      $('vq-cancel').onclick=()=>qualityAbort?.abort();
      $('vq-save').onclick=()=>{try{localStorage.setItem(configKey(),JSON.stringify(inferenceConfig()));$('vq-status').textContent='이 모델의 품질 설정이 PC에 저장되었습니다. (API 키는 저장하지 않음)';}catch(e){$('vq-status').textContent='설정 저장 실패: '+e.message;}};
      $('vq-reset').onclick=()=>{applyConfig({...configDefaults(),embedderModel:'contentvec'});refresh();};
      for(const slot of ['a','b'])$('vq-use-'+slot).onclick=()=>{const r=qualityResults[slot];if(!r||r.model!==model.value||r.index!==index.value||r.port!==$('va-port').value)return;applyConfig(r.cfg);$('vq-status').textContent=slot.toUpperCase()+' 설정을 전체 곡 변환에 적용했습니다. 원하면 설정 저장을 누르세요.';refresh();};
      for(const id of ['vq-original','vq-backing','vq-a','vq-b'])$(id).addEventListener('play',()=>{for(const other of ['vq-original','vq-backing','vq-a','vq-b'])if(other!==id)$(other).pause();});
      model.addEventListener('change',()=>{restoreConfig();refresh();});
      $('va-embedder').addEventListener('change',qualityRefresh);
    }
    if(selectedPipeline){
      consent.hidden=true;
      const extra=makeDetails('voice-advanced-settings','고급 설정');
      advanced.replaceWith(extra);extra.append(advanced);
      window.voicePermission={
        get:()=>({checked:$('va-consent').checked,disabled:$('va-consent').disabled,ready:permissionReady,hint:permissionHint}),
        set:value=>{
          if(value&&$('va-consent').disabled)return;
          $('va-consent').checked=!!value;
          $('va-consent').dispatchEvent(new Event('change'));
        }
      };
    }
    function changeMode(){
      $('voice-model-label').style.opacity=keep()?'.65':'1';
      advanced.hidden=keep();
      if(connected)describe(keep()?'원곡 보컬 유지 · 분리와 믹싱만 진행합니다.':'보컬 모델과 학습 임베더를 확인하세요.');
      if(panel.querySelector){
        $('vm-formant').value='0';
        $('vm-formant').dispatchEvent(new Event('input'));
        panel.querySelector('p').textContent=keep()?'원곡 보컬 · 포먼트 0 · 믹싱 적용':'변환 보컬 원음 · 포먼트 0 · 믹싱 적용';
      }
    }
    $('keep-original').addEventListener('change',changeMode);
    model.addEventListener('change',()=>{if(model.value&&keep()){$('keep-original').checked=false;changeMode();resetPermission();}});
    document.body.classList.add('pipeline');
    if(panel.querySelector){
      const details=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent='믹싱 세부 설정 · 포먼트, 음량, EQ, 마스터링';
      details.append(summary);
      const first=$('vm-vg').closest('.vc-grid');
      panel.insertBefore(details,first);
      while(details.nextElementSibling&&details.nextElementSibling!==$('vm-status'))details.append(details.nextElementSibling);
      panel.querySelector('h2').textContent='믹싱과 마스터링';
      const preset=panel.querySelector('p');
      preset.textContent='학습 목소리 원음 유지 · 목표 −16 LUFS';
      $('vm-bypass').click();
      $('vm-master').value='-16';
      $('vm-balance').checked=true;
      $('vm-status').textContent='작곡 후 보컬과 반주가 자동으로 들어옵니다.';
      details.addEventListener('input',()=>{preset.textContent='직접 조정한 설정으로 합성합니다.';});
      $('vm-husky').addEventListener('click',()=>{preset.textContent='허스키 중저음 · 포먼트 −0.8 · 목표 −16 LUFS';});
      $('va-connect').textContent='Applio 연결 / 모델 새로고침';
      changeMode();
      $('vm-status').textContent='작곡 후 보컬과 반주가 자동으로 들어옵니다.';
    }
  }
  function preflight(){
    if(!local||busy||flow||!panel.mixReady())throw Error('PC 작업실에서 진행 중인 작업을 먼저 마치세요.');
    if(!connected||(!keep()&&!profiles.includes(model.value)))throw Error('Applio 연결 후 보컬 모델을 선택하세요.');
    if(!$('va-consent').checked)throw Error('음원과 모델의 사용 권한을 확인하세요.');
    if(!separators.some(x=>x.id===sepModel.value))throw Error('설치된 보컬·반주 분리 모델을 선택하세요.');
    if(!['a','b'].includes($('va-slot').value)||!['cpu','auto'].includes($('vs-device').value))throw Error('작업 설정을 확인하세요.');
    if(!keep()&&index.value&&(!indices.includes(index.value)||folder(index.value)!==folder(model.value)))throw Error('보컬 모델과 인덱스를 확인하세요.');
    for(const k of ['vg','bg','offset','formant','tone-strength','compress','deess']){
      const el=$('vm-'+k);
      if(el.value===''||!el.checkValidity())throw Error('보컬 합성 설정 범위를 확인하세요.');
    }
    if(!keep())inferenceConfig();
    if(!$('vm-master').value)throw Error('일괄 제작용 목표 음량을 선택하거나 중저음 발라드 설정을 적용하세요.');
  }
  function reserve(signal,notify){
    try{preflight();}catch(e){
      if(!panel.querySelector)throw e;
      const target=!connected||(!keep()&&!profiles.includes(model.value))||!$('va-consent').checked?$('voiceAuto'):!sepModel.value?$('voiceSeparate'):panel;
      if(target===panel)panel.querySelector('details').open=true;
      target.scrollIntoView({block:'center'});
      throw e;
    }
    const state={signal,keep:keep(),stage:'작곡',done:false};
    flow=state;
    const sections=['voiceAuto','voiceSeparate','voiceCompare','voiceMix'].map($);
    for(const section of sections)section.inert=true;
    chain.disabled=true;
    function update(msg){report.textContent=msg;notify(msg);}
    function release(){
      if(flow!==state)return;
      flow=null;
      for(const section of sections)section.inert=false;
      refresh();
    }
    async function process(song){
      if(flow!==state||state.done)throw Error('이미 종료된 작업입니다.');
      state.done=true;
      try{
        signal.throwIfAborted();
        if(!song||!song.size||song.size>100*1024*1024)throw Error('곡 파일은 최대 100MB입니다.');
        registerFile('vs-song',song);
        state.stage='보컬·반주 분리';update('2/5 · '+state.stage);
        const pair=await separate();
        signal.throwIfAborted();
        if(!pair)throw Error(sepStatus.textContent);
        state.stage=state.keep?'원곡 보컬 유지':'목소리 대체';
        update('3/5 · '+state.stage+(state.keep?'':' · '+baseName(model.value)));
        const converted=state.keep?pair.vocal:await convert();
        signal.throwIfAborted();
        if(!converted)throw Error(status.textContent);
        if(converted.size>100*1024*1024)throw Error('변환 결과가 합성 한도 100MB를 초과했습니다.');
        registerFile('vm-file-vocal',converted);
        state.stage='보컬 믹싱';update('4/5 · '+state.stage);
        const master=await panel.renderMix(signal,msg=>{
          if(msg.includes('마스터링'))state.stage='마스터링';
          update((state.stage==='마스터링'?'5/5':'4/5')+' · '+msg);
        });
        signal.throwIfAborted();
        update('제작 완료 · 완성곡, 보컬, 반주 WAV를 아래에서 저장하세요.');
        panel.scrollIntoView({block:'start'});
        return master;
      }catch(e){
        const message=signal.aborted?'일괄 처리 중단 · 서버에서 이미 시작한 작업은 계속될 수 있습니다.':state.stage+' 단계 중단 · '+e.message;
        update(message);throw Error(message);
      }finally{release();}
    }
    return {process,release};
  }
  let manualController=null;
  chain.addEventListener('click',async()=>{
    if(chain.disabled||manualController)return;
    manualController=new AbortController();
    cancel.disabled=false;
    try{
      const task=reserve(manualController.signal,()=>{});
      await task.process($('vs-song').files[0]);
    }catch(e){report.textContent=e.message;}
    finally{manualController=null;cancel.disabled=true;refresh();}
  });
  cancel.addEventListener('click',()=>manualController?.abort());
  if(embedded)window.reserveLocalMix=reserve;
  if(selectedPipeline)window.voiceQualityBusy=()=>!!qualityAbort;

  $('va-port').addEventListener('input',readKeyStatus);
  if(!local)describe('자동 연결은 PC 작업실에서만 가능합니다. 공개 웹에서는 「확인」 탭의 수동 비교 기능을 이용하세요.');
  readKeyStatus().then(()=>{
    if(embedded&&savedForPort()&&!token()&&!busy){
      $('voice-key-settings').open=false;
      $('va-use-saved').click();
    }
    refresh();
  });
  refresh();
})();

// Simple 3-step voice conversion front-end (web port of the PC layout):
// proxies the existing controls below. No PC-only key save / key auto-find here.
if(typeof document!=='undefined')(()=>{
  const $=id=>document.getElementById(id);
  const simple=$('mg-simple');
  if(!simple||typeof MutationObserver==='undefined'||typeof document.querySelector!=='function')return;
  // Embedded pipeline mode keeps its own flow: open the advanced block, hide simple UI via CSS.
  if(location.search==='?pipeline'&&window.parent!==window){
    const adv=document.querySelector('details.mg-advanced');
    if(adv)adv.open=true;
    return;
  }
  const fileIn=$('mg-simple-file'), fileName=$('mg-simple-filename');
  const modelSel=$('mg-simple-model'), consent=$('mg-simple-consent');
  const connectBtn=$('mg-simple-connect');
  const runBtn=$('mg-simple-run'), statusEl=$('mg-simple-status');
  const resultBox=$('mg-simple-result'), resultAudio=$('mg-simple-audio'), download=$('mg-simple-download');
  let resultUrl='';

  fileIn.addEventListener('change',()=>{
    const f=fileIn.files[0];
    if(!f)return;
    const dt=new DataTransfer();dt.items.add(f);
    const orig=$('vc-file-original');
    orig.files=dt.files;orig.dispatchEvent(new Event('change'));
    fileName.textContent='선택됨: '+f.name;
    resultBox.style.display='none';
  });

  function syncModels(){
    const src=$('va-model');
    const cur=modelSel.value;
    modelSel.replaceChildren();
    for(const o of src.options)modelSel.add(new Option(o.text,o.value));
    modelSel.value=src.value||cur;
    if(!modelSel.value&&src.value)modelSel.value=src.value;
  }
  new MutationObserver(syncModels).observe($('va-model'),{childList:true});
  modelSel.addEventListener('change',()=>{
    const src=$('va-model');
    src.value=modelSel.value;
    src.dispatchEvent(new Event('change'));
  });

  connectBtn.addEventListener('click',()=>{
    if(!$('va-key').value.trim()){
      const details=$('voiceAuto').closest('details');
      if(details)details.open=true;
      if(!$('va-use-saved').disabled){$('va-use-saved').click();return;}
      $('va-key').focus();
    }
    $('va-connect').click();
  });

  consent.addEventListener('change',()=>{
    const c=$('va-consent');
    c.checked=consent.checked;
    c.dispatchEvent(new Event('change'));
  });
  $('va-consent').addEventListener('change',()=>{consent.checked=$('va-consent').checked;});

  runBtn.addEventListener('click',()=>$('va-run').click());

  function syncStatus(){
    const t=$('va-status').textContent;
    const newStatus=t&&t!==statusEl.textContent;
    if(t)statusEl.textContent=t;
    if(newStatus&&t.includes('HTTP 401')){
      const details=$('voiceAuto').closest('details');
      if(details)details.open=true;
    }
    runBtn.disabled=$('va-run').disabled;
    // 공개 웹에서는 자동 연결 버튼이 꺼진 상태로 보이게 맞춘다 (안내는 ② 아래 문구).
    connectBtn.disabled=$('va-connect').disabled;
    modelSel.disabled=$('va-model').disabled;
    // 모델·인덱스를 바꾸면 권한 체크가 풀리는 웹판 동작(resetPermission)을 그대로 비춘다.
    if(consent.checked!==$('va-consent').checked)consent.checked=$('va-consent').checked;
    if($('va-model').value!==modelSel.value)syncModels();
  }
  new MutationObserver(syncStatus).observe($('va-status'),{childList:true,characterData:true,subtree:true});
  setInterval(syncStatus,700);
  syncModels();syncStatus();

  function showResult(){
    const slot=($('va-slot')&&$('va-slot').value)||'a';
    const f=$('vc-file-'+slot).files[0]||$('vc-file-a').files[0];
    if(!f)return;
    if(resultUrl)URL.revokeObjectURL(resultUrl);
    resultUrl=URL.createObjectURL(f);
    resultAudio.src=resultUrl;
    download.href=resultUrl;
    download.download=f.name||'converted.wav';
    resultBox.style.display='block';
  }
  for(const slot of ['a','b'])$('vc-file-'+slot).addEventListener('change',showResult);
})();


// Simple 3-step record & train front-end (web port): proxies the existing
// controls in the advanced block. Training itself starts only in the PC app.
if(typeof document!=='undefined')(()=>{
  const $=id=>document.getElementById(id);
  const box=$('mg-train-simple');
  if(!box||typeof MutationObserver==='undefined')return;
  if(location.search==='?pipeline'&&window.parent!==window)return;
  const consent=$('mg-train-consent'), recBtn=$('mg-train-record'), timerEl=$('mg-train-timer');
  const summaryEl=$('mg-train-summary'), statusEl=$('mg-train-status'), filesIn=$('mg-train-files');
  const nameIn=$('mg-train-name'), startBtn=$('mg-train-start'), resultEl=$('mg-train-result');

  consent.addEventListener('change',()=>{
    // 먼저 값을 잡아 둔다: 아래 change 전파가 이 체크를 되돌려 놓을 수 있다.
    const target=consent.checked;
    for(const id of ['consent','train-rights']){
      const c=$(id);
      if(c&&c.checked!==target){c.checked=target;c.dispatchEvent(new Event('change'));}
    }
    consent.checked=target;
  });
  for(const id of ['consent','train-rights']){
    const c=$(id);
    if(c)c.addEventListener('change',()=>{consent.checked=$('consent').checked&&(!$('train-rights')||$('train-rights').checked);});
  }

  recBtn.addEventListener('click',()=>{
    if(!$('stop').disabled)$('stop').click();
    else $('record').click();
  });
  filesIn.addEventListener('change',()=>{
    if(!filesIn.files.length)return;
    const dt=new DataTransfer();
    for(const f of filesIn.files)dt.items.add(f);
    const orig=$('files');
    orig.files=dt.files;orig.dispatchEvent(new Event('change'));
    filesIn.value='';
  });

  nameIn.addEventListener('input',()=>{$('train-name').value=nameIn.value;});
  $('train-name').addEventListener('input',()=>{nameIn.value=$('train-name').value;});

  startBtn.addEventListener('click',()=>{
    if($('training-local').hidden){
      resultEl.textContent='훈련은 PC판(바탕화면 MelodyGongbang)에서만 시작할 수 있어요. 웹에서는 녹음한 WAV를 저장해 PC판에서 훈련하세요.';
      return;
    }
    $('train-name').value=nameIn.value;
    $('train-start').click();
  });
  $('mg-train-check').addEventListener('click',()=>{
    if($('training-local').hidden){resultEl.textContent='PC판을 켜고 이 화면을 열면 상태를 확인할 수 있어요.';return;}
    $('train-check').click();
  });
  $('mg-train-models').addEventListener('click',()=>{
    if($('va-connect').disabled){resultEl.textContent='모델 목록 새로고침은 PC 작업실에서만 됩니다. 공개 웹에서는 「확인」 탭에서 변환 파일을 직접 넣어 비교하세요.';return;}
    $('va-connect').click();
  });

  function sync(){
    const recording=!$('stop').disabled;
    recBtn.textContent=recording?'■ 녹음 종료':'● 녹음 시작';
    recBtn.disabled=recording?false:$('record').disabled;
    filesIn.disabled=$('files').disabled;
    timerEl.textContent=$('timer').textContent;
    const s=$('summary').textContent;
    summaryEl.textContent=s&&!s.startsWith('0개')?('준비된 녹음: '+s):'아직 녹음이 없어요. 반주 없이 조용한 곳에서 노래하세요 (최대 5분).';
    const st=$('status').textContent;
    if(st)statusEl.textContent=st;
    statusEl.dataset.error=$('status').dataset.error||'false';
    const ts=$('training-status').textContent;
    if(ts)resultEl.textContent=ts;
    startBtn.disabled=$('train-start').disabled;
    if(document.activeElement!==nameIn&&$('train-name').value!==nameIn.value)nameIn.value=$('train-name').value;
  }
  for(const id of ['status','summary','timer','training-status']){
    const el=$(id);
    if(el)new MutationObserver(sync).observe(el,{childList:true,characterData:true,subtree:true});
  }
  setInterval(sync,500);
  sync();
})();


// 4-tab layout: 보컬 대체 / 확인 / 저장 / 목소리 훈련 — one tab at a time.
// Existing panels are moved (not copied), so every control and listener keeps
// working, including web-only vm-compare / vm-husky / va-rights.
if(typeof document!=='undefined')(()=>{
  if(location.search==='?pipeline'&&window.parent!==window)return; // embedded flow unchanged
  if(typeof document.querySelector!=='function'||typeof MutationObserver==='undefined')return;
  const $=id=>document.getElementById(id);
  const main=document.querySelector('main');
  const adv=document.querySelector('details.mg-advanced');
  if(!main||!adv||$('mg-tabs'))return;

  const tabs=[
    ['convert','🎤 보컬 대체','① 원음 불러오기 ② 내 목소리 모델 ③ 변환하기'],
    ['check','🎧 확인','변환 결과를 듣고, 원본·A·B를 비교하세요.'],
    ['save','💾 저장','변환 파일과 완성곡을 저장하세요.'],
    ['train','🎙️ 목소리 훈련','① 녹음 ② 훈련 시작 ③ 완성 확인'],
  ];
  const bar=document.createElement('div');bar.id='mg-tabs';bar.setAttribute('role','tablist');
  const panels={};
  for(const [key,label,line] of tabs){
    const b=document.createElement('button');b.type='button';b.id='mg-tab-'+key;
    b.textContent=label;b.setAttribute('role','tab');b.dataset.tab=key;
    b.setAttribute('aria-controls','mg-panel-'+key);
    bar.appendChild(b);
    const p=document.createElement('section');p.className='mg-tabpanel';p.id='mg-panel-'+key;
    p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby','mg-tab-'+key);
    const h=document.createElement('h2');h.textContent=label;p.appendChild(h);
    const s=document.createElement('p');s.className='mg-oneline';s.textContent=line;p.appendChild(s);
    panels[key]=p;
  }
  main.prepend(bar);
  for(const [key] of tabs)main.appendChild(panels[key]);

  const advBox=title=>{
    const d=document.createElement('details');d.className='mg-advanced';
    const s=document.createElement('summary');s.textContent=title;d.appendChild(s);
    return d;
  };
  // Classify the old advanced block's children by heading / id.
  const kids=[...adv.children].filter(el=>el.tagName!=='SUMMARY');
  const heading=el=>{const h=el.querySelector('h2');return h?h.textContent:'';};
  const pick=(...tests)=>kids.filter(el=>tests.some(t=>t(el)));
  const byId=id=>el=>el.id===id;
  const byHead=t=>el=>heading(el).includes(t);

  const convertAdv=advBox('연결 · 분리 · 세부 설정');
  for(const el of pick(el=>el.classList.contains('mg-easy'),byHead('AI 작곡 결과의 목소리 대체'),byId('voiceAuto'),byId('voiceSeparate'),byId('chain-box')))convertAdv.appendChild(el);

  const trainAdv=advBox('학습 세부 설정 · 녹음 목록');
  for(const el of pick(byHead('학습용 보컬 준비'),byId('training-local'),byHead('개인 보컬 모델 학습')))trainAdv.appendChild(el);
  const recLayout=kids.find(el=>el.classList.contains('layout')); // 마이크 녹음 + 보컬 데이터 목록
  if(recLayout)trainAdv.appendChild(recLayout);

  const saveAdv=advBox('반주와 합치기 · 믹싱 세부 설정');
  for(const el of pick(byId('voiceMix')))saveAdv.appendChild(el);
  const compare=$('voiceCompare'); // grab before removing the old block
  adv.remove();

  // --- 보컬 대체 tab: simple 3-step only (+ advanced 펼치기)
  panels.convert.appendChild($('mg-simple'));
  panels.convert.appendChild(convertAdv);

  // --- 확인 tab: result player + A/B compare only
  const checkBox=document.createElement('div');checkBox.id='mg-check-result';
  const checkTitle=document.createElement('b');checkTitle.textContent='변환 결과 듣기';
  const checkHint=document.createElement('p');checkHint.id='mg-check-hint';
  checkHint.textContent='아직 변환 결과가 없어요. 「보컬 대체」 탭에서 변환하면 여기에 나타납니다.';
  checkBox.append(checkTitle,checkHint);
  const resultBox=$('mg-simple-result');let savedDl=null;
  if(resultBox){
    savedDl=$('mg-simple-download'); // download moves to 저장 tab below
    checkBox.appendChild(resultBox);
    resultBox.querySelector('b').textContent='✅ 변환 완료 — 들어보세요';
    if(savedDl)savedDl.remove();
  }
  panels.check.appendChild(checkBox);
  if(compare){const stray=compare.querySelector('a.download');if(stray)stray.remove();panels.check.appendChild(compare);}

  // --- 저장 tab: save buttons only (+ mix advanced 펼치기)
  const saveBox=document.createElement('div');saveBox.id='mg-save-simple';
  const saveHint=document.createElement('p');saveHint.id='mg-save-hint';
  saveHint.textContent='변환이 끝나면 아래 버튼으로 저장할 수 있어요.';
  saveBox.appendChild(saveHint);
  const dl=savedDl;
  if(dl){dl.classList.add('mg-bigbtn');dl.textContent='변환 파일 저장';saveBox.appendChild(dl);}
  for(const id of ['vc-save','vc-mix']){
    const el=$(id);if(el){el.classList.add('mg-bigbtn');saveBox.appendChild(el);}
  }
  for(const id of ['vm-download-mix','vm-download-vocal','vm-download-backing']){
    const el=$(id);if(el){el.classList.add('mg-bigbtn');saveBox.appendChild(el);}
  }
  const mixLink=document.createElement('a');mixLink.className='download mg-bigbtn';
  mixLink.href='../';mixLink.textContent='믹스·마스터링 작업실 열기';saveBox.appendChild(mixLink);
  panels.save.appendChild(saveBox);
  panels.save.appendChild(saveAdv);

  // --- 목소리 훈련 tab: simple record/train only (+ advanced 펼치기)
  panels.train.appendChild($('mg-train-simple'));
  panels.train.appendChild(trainAdv);

  function show(key,focus){
    if(!panels[key])key='convert';
    for(const [k] of tabs){
      panels[k].classList.toggle('mg-on',k===key);
      $('mg-tab-'+k).setAttribute('aria-selected',k===key?'true':'false');
    }
    try{history.replaceState(null,'','#'+key);}catch(e){}
    if(focus)window.scrollTo({top:0});
  }
  bar.addEventListener('click',e=>{
    const b=e.target.closest('button[data-tab]');if(b)show(b.dataset.tab,true);
  });
  // Deep links: #convert/#check/#save/#train, or an element id inside a tab.
  const hash=location.hash.slice(1);
  let start=tabs.some(([k])=>k===hash)?hash:'convert';
  if(start==='convert'&&hash){
    const target=$(hash);
    if(target)for(const [k] of tabs)if(panels[k].contains(target))start=k;
  }
  show(start,false);

  // When a conversion result appears, jump to 확인 and enable the save hint.
  if(resultBox){
    new MutationObserver(()=>{
      if(resultBox.style.display==='block'){
        checkHint.textContent='변환이 끝났어요. 아래에서 듣고, 마음에 들면 「저장」 탭에서 저장하세요.';
        saveHint.textContent='변환 파일이 준비됐어요. 아래 버튼으로 저장하세요.';
        show('check',true);
      }
    }).observe(resultBox,{attributes:true,attributeFilter:['style']});
  }
  window.mgShowVoiceTab=show;
})();


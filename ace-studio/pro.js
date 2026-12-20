'use strict';
const ProAudio=(()=>{
  const sr=44100;
  const defaults=()=>({level:-6,pan:0,low:0,mid:0,high:0,compress:0,send:0,mute:false,solo:false});
  function audible(rows,item){return !item.mute&&(!rows.some(r=>r.solo)||item.solo);}
  function impulse(ctx){
    const b=ctx.createBuffer(2,Math.round(ctx.sampleRate*1.45),ctx.sampleRate);
    let seed=4285;
    for(let c=0;c<2;c++){
      const x=b.getChannelData(c);
      for(let i=Math.round(ctx.sampleRate*.021);i<x.length;i++){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        x[i]=(seed/2147483648-1)*(1-i/x.length)**3;
      }
    }
    return b;
  }
  function graph(ctx,rows,destination,offset,live){
    const bus=ctx.createGain(),verb=ctx.createConvolver();
    verb.buffer=impulse(ctx);verb.connect(bus);bus.connect(destination);
    const strips=rows.map(row=>{
      const src=ctx.createBufferSource();src.buffer=row.audio;
      let tail=src;
      function link(node){tail.connect(node);tail=node;return node;}
      function eq(type,hz){
        const node=link(ctx.createBiquadFilter());node.type=type;node.frequency.value=hz;
        return node.gain;
      }
      const low=eq('lowshelf',150),mid=eq('peaking',1500),high=eq('highshelf',7500);
      const comp=link(ctx.createDynamicsCompressor());comp.threshold.value=-22;comp.knee.value=10;
      comp.attack.value=.012;comp.release.value=.21;
      const gain=link(ctx.createGain()),pan=link(ctx.createStereoPanner());
      pan.connect(bus);
      const send=ctx.createGain();pan.connect(send);send.connect(verb);
      return {src,row,low,mid,high,comp,gain,pan,send};
    });
    function update(initial=false){
      const set=(p,x)=>{if(initial||!live)p.value=x;else p.setTargetAtTime(x,ctx.currentTime,.012);};
      for(const s of strips){
        const r=s.row;
        set(s.low,r.low);set(s.mid,r.mid);set(s.high,r.high);
        set(s.comp.ratio,1+r.compress*.05);
        set(s.gain.gain,audible(rows,r)?10**(r.level/20):0);
        set(s.pan.pan,r.pan/100);set(s.send.gain,r.send/100);
      }
    }
    update(true);
    const start=live?ctx.currentTime+.045:0;
    for(const {src,row} of strips)if(offset<row.audio.duration)src.start(start,offset);
    return {start,update,stop(){
      for(const {src} of strips){try{src.stop();}catch{}src.disconnect();}
      verb.disconnect();bus.disconnect();
    }};
  }
  function toScore(part,duration){
    const score={dur:duration,ev:[],drum:[]};
    for(const n of part.notes){
      if(part.channel===9)score.drum.push({t:n.on,k:({35:'kick',36:'kick',37:'rim',38:'snare',39:'snare',40:'snare',42:'hat',49:'hat'})[n.pitch]||'hat',v:n.velocity/100});
      else score.ev.push({inst:part.inst||part.name.toLowerCase(),p:n.pitch,t:n.on,d:n.off-n.on,v:n.velocity});
    }
    return score;
  }
  // MGP1: little-endian header size, header SHA-256, UTF-8 JSON, planar Float32 PCM.
  const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const ranges={level:[-48,6],pan:[-100,100],low:[-12,12],mid:[-12,12],high:[-12,12],compress:[0,100],send:[0,60]};
  function check(ok){if(!ok)throw Error('손상되었거나 지원하지 않는 프로젝트입니다.');}
  function settings(r){
    check(typeof r.name==='string'&&r.name.length<=1024&&typeof r.mute==='boolean'&&typeof r.solo==='boolean');
    const clean={name:r.name,mute:r.mute,solo:r.solo};
    for(const [k,[lo,hi]] of Object.entries(ranges)){
      check(Number.isInteger(r[k])&&r[k]>=lo&&r[k]<=hi);
      clean[k]=r[k];
    }
    if(r.lead!==undefined){
      check(Number.isInteger(r.lead)&&r.lead>=0&&r.lead<(r.audio?.length??r.frames));
      clean.lead=r.lead;
    }
    return clean;
  }
  function validate(meta,size){
    check(meta&&meta.rate===sr&&typeof meta.title==='string'&&meta.title.length<=4096&&[-16,-14,-18].includes(meta.target));
    check(Array.isArray(meta.tracks)&&meta.tracks.length>=1&&meta.tracks.length<=8);
    let bytes=0;
    for(const t of meta.tracks){
      check(t&&Number.isInteger(t.frames)&&t.frames>0&&t.frames<=360.2*sr);
      check(Array.isArray(t.hashes)&&[1,2].includes(t.hashes.length));
      settings(t);
      bytes+=4*t.frames*t.hashes.length;
    }
    check(bytes===size);
  }
  async function pack(title,rows,target,progress=()=>{}){
    const tracks=[],chunks=[];
    for(const r of rows){
      progress(r.name);
      const a=r.audio,hashes=[];
      check(a.sampleRate===sr);
      for(let c=0;c<a.numberOfChannels;c++){
        const data=a.getChannelData(c);
        hashes.push(await hash(data));
        chunks.push(new Blob([data]));
      }
      tracks.push({...settings(r),frames:a.length,hashes});
    }
    const meta={title,target,rate:sr,tracks};
    validate(meta,chunks.reduce((n,b)=>n+b.size,0));
    const body=new TextEncoder().encode(JSON.stringify(meta)),prefix=new DataView(new ArrayBuffer(8));
    check(body.length<=131072);
    prefix.setUint32(0,0x4d475031);
    prefix.setUint32(4,body.length,true);
    return new Blob([prefix,await hash(body),body,...chunks],{type:'application/octet-stream'});
  }
  async function unpack(file,progress=()=>{}){
    check(file.size>=72);
    const prefix=new DataView(await file.slice(0,8).arrayBuffer()),len=prefix.getUint32(4,true);
    check(prefix.getUint32(0)===0x4d475031&&len<=131072&&72+len<file.size);
    let offset=72+len;
    const body=await file.slice(72,offset).arrayBuffer();
    check(await hash(body)===await file.slice(8,72).text());
    const meta=JSON.parse(new TextDecoder().decode(body));
    validate(meta,file.size-offset);
    const tracks=[];
    for(const t of meta.tracks){
      progress(t.name);
      const audio=new AudioBuffer({sampleRate:sr,length:t.frames,numberOfChannels:t.hashes.length});
      for(const [c,digest] of t.hashes.entries()){
        const data=new Float32Array(await file.slice(offset,offset+4*t.frames).arrayBuffer());
        check(await hash(data)===digest);
        for(let i=0;i<data.length;i++)check(Number.isFinite(data[i]));
        for(let i=0;i<(t.lead||0);i++)check(data[i]===0);
        audio.copyToChannel(data,c);
        offset+=data.byteLength;
      }
      tracks.push({...settings(t),audio});
    }
    return {title:meta.title,target:meta.target,tracks};
  }
  // Compare three independent, high-energy vocal windows with the source mix.
  // Positive lag means the stem arrived late. Ambiguity or drift keeps sample zero.
  function lag(mix,lead){
    const n=Math.min(mix.length,lead.length),margin=1654,width=2048;
    const votes=[];
    for(let band=0;band<3;band++){
      let at=-1,energy=0;
      for(let i=Math.max(margin,Math.floor(n*band/3));i+width<Math.min(n-margin,n*(band+1)/3);i+=width){
        let e=0;for(let k=0;k<width;k++)e+=lead[i+k]**2;
        if(e>energy){energy=e;at=i;}
      }
      if(energy<.002)continue;
      let best=0,offset=0;
      const scores=new Float32Array(2*margin+1);
      for(let d=-margin;d<=margin;d++){
        let xy=0,xx=0;
        for(let k=0;k<width;k++){
          const x=mix[at+k-d];xy+=lead[at+k]*x;xx+=x*x;
        }
        const score=xy/Math.sqrt(energy*xx+1e-20);
        scores[d+margin]=score;
        if(score>best){best=score;offset=d;}
      }
      if(best>.38&&!scores.some((v,i)=>Math.abs(i-margin-offset)>12&&v>best-.055))votes.push(offset);
    }
    if(votes.length<2||Math.max(...votes)-Math.min(...votes)>6)return null;
    return Math.round(votes.reduce((a,b)=>a+b,0)/votes.length);
  }
  function fit(audio,n,skip){
    if(audio.length===n&&!skip)return audio;
    const out=new AudioBuffer({length:n,sampleRate:sr,numberOfChannels:audio.numberOfChannels});
    const from=Math.max(skip,0),to=Math.max(-skip,0);
    for(let c=0;c<audio.numberOfChannels;c++)
      out.getChannelData(c).set(audio.getChannelData(c).subarray(from,from+n-to),to);
    return out;
  }
  function polish(audio,inst){
    // Short decorrelated early reflections, with the original attack at sample zero.
    const settings={strings:[.17,617,971],guitar:[.09,389,571],eguitar:[.13,751,1031],piano:[.065,313,499]};
    if(!settings[inst]||audio.numberOfChannels!==2)return;
    const [amount,a,b]=settings[inst],l=audio.getChannelData(0),r=audio.getChannelData(1);
    for(let i=l.length-1;i>=b;i--){
      l[i]=(l[i]+amount*r[i-a])/(1+amount);
      r[i]=(r[i]+amount*l[i-b])/(1+amount);
    }
  }
  function autoMix(rows,rock,baseline){
    const hasVoice=rows.some(r=>r.name==='Vocals');
    rows.forEach((r,i)=>{
      Object.assign(r,baseline[i]);
      if(r.name==='Strings')Object.assign(r,{level:Math.max(-48,r.level-3),send:15,low:-3});
      if(r.name==='Bass')Object.assign(r,{pan:0,compress:38});
      if(hasVoice&&/Piano|Guitar|Strings/.test(r.name))r.mid=-2;
      if(r.name==='Electric Guitar')r.send=rock?11:15;
    });
  }
  async function complete(job,encode,report,signal){
    const {parts,seconds,voice,offset,style,mode,target}=job;
    const n=Math.ceil(seconds*sr),tracks=[],sources={},entries=job.midi.slice();
    const step=msg=>{signal.throwIfAborted();report(msg);};
    const budget=(parts.length+Number(!!voice)+1)*(44+4*n);
    if(budget>510*1024*1024)throw Error('ZIP 용량 초과 · 4악기 편곡이나 더 짧은 곡을 선택하세요.');
    let vocalScale=1;
    if(voice){
      step('보컬 시작점 맞추기');
      const audio=await DSP.decodeFile(voice.data,sr);
      if(Math.abs(audio.length-n)>.21*sr)throw Error('원곡과 보컬 길이가 다릅니다.');
      const aligned=fit(audio,n,4*(offset||0));
      let peak=0;
      for(let c=0;c<aligned.numberOfChannels;c++){
        const data=aligned.getChannelData(c);
        for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(data[i]));
      }
      if(!Number.isFinite(peak)||peak<.00001)throw Error('분리된 보컬이 비어 있거나 손상됐습니다. 분리 모델을 확인하세요.');
      if(peak>1){
        vocalScale=.99/peak;
        for(let c=0;c<aligned.numberOfChannels;c++){
          const data=aligned.getChannelData(c);
          for(let i=0;i<n;i++)data[i]*=vocalScale;
        }
      }
      tracks.push({...defaults(),name:'Vocals',audio:aligned});
    }
    for(const p of parts){
      step(p.name+' 연주 · '+(tracks.length+1)+' / '+(parts.length+Number(!!voice)));
      const score=toScore(p,seconds),inst=score.ev[0]?.inst||'drums';
      let source='builtin',audio;
      if(mode==='auto'&&inst!=='drums'&&!(await Synth.loadInstrument(inst,null,'auto')).builtin)source='auto';
      const render=(s,gain)=>Synth.renderAccompFast(score,{dry:true,synthMode:s,vol:{[inst]:gain}});
      try{audio=await render(source,1);}
      catch(err){
        signal.throwIfAborted();
        if(source==='builtin'&&!/Dry/.test(err.message))throw err;
        source='builtin';audio=await render(source,.45);
      }
      sources[p.name]=source==='auto'?'FluidR3 GM':'내장 악기';
      polish(audio,inst);
      tracks.push({...defaults(),name:p.name,audio:fit(audio,n,0),pan:Math.round((p.pan-64)*100/64)});
    }
    step('악기별 음량과 보컬 공간 조절');
    const rock=['band','rock'].includes(style);
    autoMix(tracks,rock,Production.balance(tracks,rock?'rock':'soft'));
    const ctx=new OfflineAudioContext(2,n,sr);
    graph(ctx,tracks,ctx.destination,0,false);
    step('마스터링 · '+target+' LUFS 목표');
    const master=await encode(await ctx.startRendering(),target,signal);
    entries.push({name:'Master.wav',data:master.blob});
    for(const [i,r] of tracks.entries()){
      step('개별 WAV · '+r.name);
      const wav=await encode(r.audio,null,signal);
      entries.push({name:'stems/'+(i+1)+'_'+r.name.replace(/[^a-zA-Z0-9_-]/g,'_')+'.wav',data:wav.blob});
    }
    const ms=voice&&offset!=null?Math.round(-offset/11.025):null;
    const sync=!voice?'반주 전용':ms===null?'보컬 원위치 유지 · 지연 추정 불확실':'보컬 보정 '+ms+' ms';
    const stats={title:job.title,bpm:job.bpm,style,samples:n,sampleRate:sr,sync,vocalScale,sources,target,
      lufs:master.lufs,estimatedPeak:master.peak,tracks:tracks.map(({audio,...r})=>r)};
    entries.push({name:'mix.json',data:JSON.stringify(stats,null,2)},{name:'START.txt',data:'\uFEFF'+
      sync+'\r\nMaster.wav는 감상용입니다. Cubase에는 stems 폴더의 무효과 WAV를 모두 0초에 놓으세요.\r\n'+
      '편집용 Arrangement.mid와 WAV를 동시에 재생하면 반주가 겹칩니다. 음색과 측정값은 mix.json에 기록됩니다.'});
    step('완성 ZIP 묶는 중');
    const archive=await StudioTracks.zipStore(entries);
    signal.throwIfAborted();
    return {archive,tracks,master,stats};
  }
  function stereo(buffer){
    return [0,1].map(c=>buffer.getChannelData(Math.min(buffer.numberOfChannels-1,c)).slice());
  }
  return {stereo,lag,fit,autoMix,complete,pack,unpack,sr,defaults,audible,graph,toScore};
})();

if(typeof module!=='undefined')module.exports=ProAudio;
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  const root=self.location?.pathname.includes('/ace-studio/')?'../':'';
  importScripts(root+'dsp.js',root+'mix.js');
  self.onmessage=async({data})=>{
    try{
      let y=data.channels;
      if(data.target){
        if(!Number.isFinite(Mix.lufs(y)))throw Error('측정 가능한 소리가 없습니다. 솔로와 음소거를 확인하세요.');
        y=await Mix.normalizeLimit(y,data.target,-1,p=>self.postMessage({progress:Math.round(100*p)}));
      }else{
        const peak=Mix.samplePeakDb(y);
        if(peak>0)throw Error('원본 트랙의 피크가 0 dBFS를 넘습니다. 원본 레벨을 확인하세요.');
      }
      self.postMessage({blob:Mix.wavBlob(y),lufs:data.target?Mix.lufs(y):0,peak:data.target?Mix.truePeakDb(y):0});
    }catch(e){self.postMessage({error:e.message});}
  };
}

if(typeof document!=='undefined'&&(location.origin==='http://127.0.0.1:8765'||document.documentElement?.dataset?.edition==='preview'))(()=>{
  const preview=document.documentElement?.dataset?.edition==='preview';
  const $=id=>document.getElementById('pro-'+id),panel=document.getElementById('pro');
  if(!panel)return;
  panel.hidden=false;
  const {sr,defaults,audible,graph,toScore}=ProAudio;
  const say=text=>{$('info').textContent=text;};
  const safe=s=>s.replace(/[^가-힣a-z0-9_-]/gi,'_').slice(0,70)||'Studio';
  const clock=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
  let sourceSong=null,masterFile=null,masterTitle='',rows=[],name='',offer=null,busy=false,ctx,meter,transport=null,pos=0,raf=0;
  const length=()=>Math.max(0,...rows.map(r=>r.audio.length));
  const duration=()=>length()/sr;
  const playingAt=()=>transport?Math.min(duration(),pos+Math.max(0,ctx.currentTime-transport.start)):pos;
  const samples=new Float32Array(2048);
  function clearFile(id){
    const a=$(id);
    if(a.hasAttribute('href'))URL.revokeObjectURL(a.href);
    a.removeAttribute('href');a.hidden=true;
    if(id==='link'){
      masterFile=null;
      $('preview').pause();$('preview').removeAttribute('src');$('preview').load();$('output').hidden=true;
    }
  }
  function save(id,blob,file){
    clearFile(id);const a=$(id);
    a.href=URL.createObjectURL(blob);a.download=file;a.hidden=false;
    if(id==='link'){masterFile=blob;masterTitle=name;$('preview').src=a.href;$('output').hidden=false;}
  }
  let timeline,monitor;
  const levels=new WeakMap();
  $('monitor').oninput=()=>{
    const percent=Number($('monitor').value);
    $('percent').textContent=percent+'%';
    monitor?.gain.setTargetAtTime(percent/100,ctx.currentTime,.012);
  };
  if(typeof StudioTimeline!=='undefined'){
    timeline=StudioTimeline.mount({
      get:()=>rows,locked:()=>busy,stop:()=>{pause();$('preview').pause();},
      seek:t=>{pos=t;showTime();},change:changed,
      onLevel:r=>{levels.get(r)?.();changed();}
    });
    document.getElementById('tl-panel').hidden=false;
  }
  function showTime(){
    const t=playingAt();timeline?.update(t);
    $('seek').max=duration();$('seek').value=t;
    $('time').textContent=clock(t)+' / '+clock(duration());
  }
  function pause(reset=false){
    if(transport){
      pos=playingAt();transport.stop();transport=null;
      cancelAnimationFrame(raf);$('meter').value=0;
    }
    if(reset)pos=0;
    $('play').textContent='▶ 재생';showTime();
  }
  function tick(){
    if(!transport)return;
    if(playingAt()>=duration()){pause(true);return;}
    meter.getFloatTimeDomainData(samples);
    let peak=0;for(const x of samples)peak=Math.max(peak,Math.abs(x));
    $('meter').value=peak;
    showTime();raf=requestAnimationFrame(tick);
  }
  function start(){
    if(pos>=duration())pos=0;
    transport=graph(ctx,rows,meter,pos,true);$('play').textContent='Ⅱ 일시정지';tick();
  }
  $('play').onclick=async()=>{
    if(transport){pause();return;}
    if(busy||!rows.length)return;
    try{
      if(!ctx){
        ctx=new AudioContext({sampleRate:sr});meter=ctx.createAnalyser();
        const safety=ctx.createDynamicsCompressor();safety.threshold.value=-3;safety.ratio.value=16;safety.knee.value=1;
        monitor=ctx.createGain();monitor.gain.value=Number($('monitor').value)/100;
        meter.connect(safety);safety.connect(monitor);monitor.connect(ctx.destination);
      }
      await ctx.resume();
      if(transport||busy||!rows.length)return;
      for(const a of document.querySelectorAll('audio'))a.pause();
      start();
    }catch(e){say('재생 실패 · '+e.message);}
  };
  document.addEventListener('play',e=>{if(e.target.tagName==='AUDIO'&&transport)pause();},true);
  // Follow the rendered master as well as the live mixer transport.
  const masterPlayer=$('preview');
  let masterFrame=0;
  function followMaster(){
    cancelAnimationFrame(masterFrame);masterFrame=0;
    if(transport||!masterPlayer.src||!rows.length)return;
    pos=Math.min(duration(),masterPlayer.currentTime||0);showTime();
    if(!masterPlayer.paused&&!masterPlayer.ended)masterFrame=requestAnimationFrame(followMaster);
  }
  masterPlayer.onplaying=masterPlayer.onseeked=masterPlayer.onpause=masterPlayer.onended=followMaster;
  $('stop').onclick=()=>{
    if(masterPlayer.src){masterPlayer.pause();masterPlayer.currentTime=0;}
    pause(true);
  };
  $('seek').oninput=()=>{const t=Number($('seek').value),resume=!!transport;if(masterPlayer.src&&!masterPlayer.paused){masterPlayer.currentTime=t;return;}pause();pos=t;showTime();if(resume)start();};
  function changed(){
    if(!$("zip").hidden)clearFile("zip");
    transport?.update();
    if(!$('output').hidden){clearFile('link');say('설정이 바뀌었습니다. 마스터를 다시 만들어 주세요.');}
  }
  $('target').onchange=changed;
  let production;
  function draw(){
    production?.refresh();
    $('session').hidden=!rows.length;
    $('title').textContent=name+' · '+rows.length+'트랙';
    const holder=$('strips');holder.replaceChildren();
    rows.forEach((r,index)=>{
      const el=document.createElement('section');el.className='pro-strip';
      const title=document.createElement('strong');title.textContent=(index+1)+' · '+r.name;el.append(title);
      const controls=document.createElement('div');controls.className='row';el.append(controls);
      for(const [key,label] of [['mute','음소거'],['solo','솔로'],['remove','제거']]){
        const b=document.createElement('button');b.textContent=label;b.type='button';
        if(key!=='remove')b.setAttribute('aria-pressed',String(r[key]));
        b.onclick=()=>{
          if(key==='remove'){
            if(!confirm('믹서에서 이 트랙을 뺄까요? 원본 파일은 유지됩니다.'))return;
            pause(true);rows.splice(index,1);clearFile('zip');draw();timeline?.reset();showTime();
          }else{r[key]=!r[key];b.setAttribute('aria-pressed',String(r[key]));}
          changed();
        };controls.append(b);
      }
      function slider(parent,key,label,min,max,unit){
        const l=document.createElement('label'),input=document.createElement('input'),o=document.createElement('output');
        l.textContent=label;input.type='range';input.min=min;input.max=max;input.value=r[key];
        input.setAttribute('aria-label',r.name+' '+label);
        const paint=()=>{o.textContent=key==='pan'?(r.pan===0?'중앙':(r.pan<0?'L ':'R ')+Math.abs(r.pan)):r[key]+unit;};
        if(key==='level')levels.set(r,()=>{input.value=r.level;paint();});
        input.oninput=()=>{r[key]=Number(input.value);paint();if(key==='level')timeline?.syncLevel();changed();};
        paint();l.append(o,input);parent.append(l);
      }
      slider(el,'level','음량',-48,6,' dB');slider(el,'pan','팬',-100,100,'');
      const more=document.createElement('details'),caption=document.createElement('summary');
      caption.textContent='EQ · 컴프레서 · 리버브';more.append(caption);el.append(more);
      for(const [key,label] of [['low','저음 150 Hz'],['mid','중음 1.5 kHz'],['high','고음 7.5 kHz']])slider(more,key,label,-12,12,' dB');
      slider(more,'compress','컴프레서',0,100,'%');slider(more,'send','리버브',0,60,'%');
      holder.append(el);
    });
  }
  function install(label,items,source=null){
    if(!items.length||items.length>8)throw Error('1~8개 트랙을 선택하세요.');
    if(items.some(t=>t.audio.duration>360.2||!t.audio.length||t.audio.sampleRate!==sr||t.audio.numberOfChannels>2))throw Error('6분 이내 모노 또는 스테레오 파일만 지원합니다.');
    sourceSong=source;rows=items;name=label;pos=0;clearFile('link');clearFile('zip');draw();timeline?.reset();showTime();
    say('준비 완료 · 재생하면서 조절하세요. 트랙 길이가 다르면 짧은 트랙 뒤는 무음입니다.');
  }
  async function task(fn,replace=false){
    if(busy||replace&&rows.length&&!confirm('현재 믹서를 교체할까요? 필요한 결과는 먼저 저장하세요.'))return;
    busy=true;pause();$('controls').disabled=true;
    try{await fn();}catch(e){say('작업 중단 · '+e.message);}
    finally{busy=false;$('controls').disabled=false;}
  }
  async function decode(items){
    const next=[];
    for(const f of items){
      if(f.data.size>160*1024*1024)throw Error('파일당 160MB 이하만 지원합니다.');
      say(f.name+' 읽는 중…');
      const audio=await DSP.decodeFile(f.data,sr);
      if(audio.duration>360.2)throw Error('최대 길이는 6분입니다.');
      next.push({...defaults(),name:f.name,audio});
    }
    return next;
  }
  const performancePart=p=>typeof Production!=='undefined'&&$('expression').checked?Production.expression(p):p;
  const midiRows=new WeakSet();
  const piano=typeof StudioPiano==='undefined'?null:StudioPiano.mount({
    busy:()=>busy,
    async apply(s,title,mode,report){
      if(busy)return;
      const vocal=offer?.files.find(f=>f.name==='Vocals');
      if(mode==='vocal'&&!vocal)throw Error('먼저 보컬을 분리하세요.');
      const keep=mode==='keep'?rows.filter(r=>!midiRows.has(r)):[];
      if(keep.length+s.parts.length+Number(mode==='vocal')>8)throw Error('합계 8트랙을 넘습니다. 불필요한 트랙을 제거하세요.');
      if(rows.length&&!confirm('기존 오디오 '+keep.length+'개를 유지합니다. 이전 MIDI 연주와 파형 편집 기록은 교체됩니다. 계속할까요?'))return;
      await task(async()=>{
        try{
          const next=mode==='vocal'?await decode([vocal]):keep;
          if(s.parts.some(p=>p.notes.reduce((n,e)=>n+e.off-e.on,0)>7200))
            throw Error('한 파트에 겹치는 음표가 너무 많습니다. 음표 길이나 수를 줄여 주세요.');
          const seconds=Math.min(360.05,Math.max(.5,s.seconds));
          for(const p of s.parts){
            report(p.name+' 연주 만드는 중…');
            const audio=await Synth.renderAccompFast(toScore(performancePart(p),seconds),{dry:true,synthMode:$('mode').value});
            const r={...defaults(),name:p.name,audio,level:Math.max(-48,Math.round(20*Math.log10(Math.max(1,p.volume)/127))-3),
              mute:p.volume===0,pan:Math.round((p.pan-64)*100/64),send:Math.min(60,Math.round(p.reverb/2))};
            midiRows.add(r);next.push(r);
          }
          install(title,next);
          report('믹서 적용 완료 · '+next.length+'트랙 · 아래 재생 버튼을 누르세요.');
          $('play').scrollIntoView({block:'center'});
        }catch(e){report(e.message);throw e;}
      });
    }
  });
  if(typeof Production!=='undefined')production=Production.connect({rows:()=>rows,name:()=>name,install,task,draw,change:changed,piano});
  window.proMixer={master:()=>masterFile&&{blob:masterFile,title:masterTitle,source:sourceSong},hasTracks:()=>!!rows.length,
    pause:()=>{pause();$('preview').pause();},async finish(job,signal,progress){
    if(busy)throw Error('믹서 작업이 끝난 뒤 다시 시도하세요.');
    if(rows.length&&!confirm('완성되면 현재 믹서가 교체됩니다. 필요한 작업을 저장하셨나요?'))throw Error('믹서 교체 취소');
    busy=true;pause();$('controls').disabled=true;
    try{
      const result=await ProAudio.complete(job,encode,msg=>{say(msg);progress(msg);},signal);
      install(job.title,result.tracks,job.source);
      for(const r of result.tracks)if(r.name!=='Vocals')midiRows.add(r);
      $('target').value=String(job.target);
      save('link',result.master.blob,safe(job.title)+'_Master.wav');
      const info=result.stats.sync+' · '+result.master.lufs.toFixed(1)+' LUFS · '+result.master.peak.toFixed(1)+' dBTP 추정';
      say(info);
      return {archive:result.archive,info};
    }catch(e){say('제작 중단 · '+e.message);throw e;}
    finally{busy=false;$('controls').disabled=false;}
  },offer(title,files,parts,seconds,bpm=70){
    piano?.offer(title,parts,seconds,bpm,files.some(f=>f.name==='Vocals'));
    offer={title,files,parts,seconds};
    $('vocal-band').disabled=!parts.length||!files.some(f=>f.name==='Vocals');
    $('stems').disabled=!files.length;$('band').disabled=!parts.length;
    $('ready').textContent=title+' · 분리 WAV '+files.length+'개 · 새 반주 '+parts.length+'개';
    if(files.length||parts.length){
      const jump=document.createElement('button');jump.textContent='전문 믹싱 작업실로 이동';
      jump.onclick=()=>{window.showMixer?.();panel.open=true;panel.scrollIntoView({block:'start'});};
      document.getElementById('daw-out').append(jump);
    }
  }};
  $('stems').onclick=()=>task(async()=>{
    const s=offer;
    install(s.title,await decode(s.files));
  },true);
  function loadBand(withVocal){return task(async()=>{
    const s=offer,mode=$('mode').value;
    const next=withVocal?await decode([s.files.find(f=>f.name==='Vocals')]):[];
    for(const part of s.parts){
      say(part.name+' 연주 만드는 중…');
      const audio=await Synth.renderAccompFast(toScore(performancePart(part),s.seconds),{dry:true,synthMode:mode});
      next.push({...defaults(),name:part.name,audio,level:Math.round(20*Math.log10(part.volume/127))-3,
        pan:Math.round((part.pan-64)*100/64),send:Math.round(part.reverb/2)});
    }
    next.slice(withVocal?1:0).forEach(r=>midiRows.add(r));
    install(s.title+(withVocal?' 보컬과 새 반주':' 반주'),next);
    $('play').scrollIntoView({block:'center'});
  },true);}
  $('band').onclick=()=>loadBand(false);
  $('vocal-band').onclick=()=>loadBand(true);
  $('song').onclick=()=>task(async()=>{
    const t=window.getDawSong?.();if(!t)throw Error('생성 결과에서 곡을 선택하세요.');
    install(t.name,await decode([{name:t.name,data:t.blob}]),t);
  },true);
  $('add').onclick=()=>$('files').click();
  $('files').onchange=()=>task(async()=>{
    const items=Array.from($('files').files,data=>({name:data.name,data}));$('files').value='';
    if(!items.length)return;
    if(items.length+rows.length>8)throw Error('최대 8트랙입니다.');
    install(rows.length?name:'내 믹스',[...rows,...await decode(items)]);
  });
  if(preview)window.previewMixer={
    store:fn=>task(async()=>{
      if(!rows.length)throw Error('먼저 트랙을 추가하세요.');
      const file=await ProAudio.pack(name,rows,Number($('target').value),n=>say('작업 보관 중 · '+n));
      await fn(file,name);
    }),
    recall:file=>task(async()=>{
      const data=await ProAudio.unpack(file,n=>say('트랙 검사 중 · '+n));
      install(data.title,data.tracks);$('target').value=String(data.target);
      say('보관한 믹스를 열었습니다.');panel.scrollIntoView();
    },true)
  };
  $('project-save').onclick=()=>task(async()=>{
    const file=await ProAudio.pack(name,rows,Number($('target').value),n=>say('프로젝트 묶는 중 · '+n));
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);
    link.download=safe(name)+'.mgp';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    say('프로젝트 다운로드를 요청했습니다. 다운로드 목록에서 '+link.download+' 파일을 확인하세요.');
  });
  $('project-open').onclick=()=>$('project-file').click();
  $('project-file').onchange=()=>{
    const file=$('project-file').files[0];
    $('project-file').value='';
    if(!file)return;
    task(async()=>{
      const data=await ProAudio.unpack(file,n=>say('트랙 검사 중 · '+n));
      install(data.title,data.tracks);
      $('target').value=String(data.target);
      say('프로젝트를 열었습니다. '+rows.length+'개 트랙과 믹서 설정을 복원했습니다.');
    },true);
  };
  $('reset').onclick=()=>{for(const r of rows)Object.assign(r,defaults());draw();changed();};
  async function encode(buffer,target,signal){
    signal?.throwIfAborted();
    const channels=ProAudio.stereo(buffer);
    const worker=new Worker(preview?'../ace-studio/pro.js':'pro.js');
    let stop;
    try{
      return await new Promise((resolve,reject)=>{
        stop=()=>reject(Error('중단했습니다.'));
        signal?.addEventListener('abort',stop,{once:true});
        worker.onerror=()=>reject(Error('WAV 모듈을 확인하세요.'));
        worker.onmessage=({data})=>{
          if(data.error)reject(Error(data.error));
          else if(data.blob)resolve(data);
          else say('마스터 음량 조정 '+data.progress+'%');
        };
        worker.postMessage({channels,target},channels.map(a=>a.buffer));
      });
    }finally{signal?.removeEventListener('abort',stop);worker.terminate();}
  }
  $('export').onclick=()=>task(async()=>{
    if(!rows.some(t=>audible(rows,t)))throw Error('들을 수 있는 트랙을 하나 이상 선택하세요.');
    say('믹싱 중…');
    const offline=new OfflineAudioContext(2,length(),sr);
    graph(offline,rows,offline.destination,0,false);
    const file=await encode(await offline.startRendering(),Number($('target').value));
    save('link',file.blob,safe(name)+'_Master.wav');
    say('마스터 완료 · '+file.lufs.toFixed(1)+' LUFS · 추정 피크 '+file.peak.toFixed(1)+' dBTP · 44.1 kHz / 16비트 스테레오');
  });
  $('dry').onclick=()=>task(async()=>{
    if(rows.reduce((n,r)=>n+4*r.audio.length,0)>510*1024*1024)throw Error('ZIP 한도 510MB를 넘었습니다. 트랙을 줄이세요.');
    const entries=[];
    for(const [i,r] of rows.entries()){
      say('보정 전 WAV 저장 중 · '+r.name);
      const data=(await encode(r.audio,null)).blob;
      entries.push({name:(i+1)+'_'+r.name.replace(/[^A-Za-z0-9_-]/g,'_').slice(0,60)+'.wav',data});
    }
    entries.push({name:'tracks.json',data:JSON.stringify(rows.map(({audio,...values})=>values),null,2)});
    save('zip',await StudioTracks.zipStore(entries),safe(name)+'_Tracks.zip');
    say('편집 트랙 WAV와 믹서 설정 기록을 묶었습니다. 44.1 kHz / 16비트 스테레오');
  });
  window.addEventListener('pagehide',()=>pause());
})();

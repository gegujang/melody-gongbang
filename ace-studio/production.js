'use strict';
const Production=(()=>{
  const sr=44100,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const download=(blob,name)=>{
    const link=document.createElement('a');link.href=URL.createObjectURL(blob);
    link.download=name.replace(/[\\/:*?"<>|]/g,'_');document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  };
  function drumNotes(x,rate){
    const notes=[],hop=Math.round(rate*.012);
    let prev=0,last=-1,low=0;
    for(let i=0;i+hop<=x.length;i+=hop){
      let energy=0,bass=0,bright=0;
      for(let j=i;j<i+hop;j++){
        low+=.095*(x[j]-low);bass+=low*low;energy+=x[j]*x[j];bright+=(x[j]-(x[j-1]||0))**2;
      }
      const on=i/rate;
      if(energy>Math.max(.00008*hop,prev*2.6)&&on-last>.064){
        notes.push({on,off:Math.min(x.length/rate,on+.06),pitch:bass>energy*.31?36:bright>energy*1.35?42:38,
          velocity:clamp(Math.round(32+Math.sqrt(energy/hop)*300),32,122)});last=on;
      }
      prev=.66*prev+.34*energy;
    }
    return notes;
  }
  function role(name){
    if(/drum|드럼|타악/i.test(name))return 'drums';
    if(/bass|베이스/i.test(name))return 'bass';
    if(/기타|guitar/i.test(name))return 'guitar';
    if(/piano|피아노|건반/i.test(name))return 'piano';
    return 'melody';
  }
  async function transcribe(row,type,bpm,channel){
    const x=await DSP.resampleMono(row.audio,11025);
    let notes;
    if(type==='drums')notes=drumNotes(x,11025);
    else if(['piano','guitar'].includes(type)){
      const a=await CubaseExport.analyze(x,null,row.audio.duration,bpm);
      notes=a.parts[0].notes.map(n=>({...n,velocity:74}));
    }else{
      const bass=type==='bass',rate=bass?5512.5:11025;
      const samples=bass?Float32Array.from({length:Math.floor(x.length/2)},(_,i)=>(x[i*2]+x[i*2+1])*.5):x;
      const contour=await DSP.yinPitch(samples,rate,64,null,{centered:true,fmin:bass?32:65,fmax:bass?260:1000});
      if(bass)for(let i=0;i<contour.f0.length;i++)contour.f0[i]*=2;
      notes=DSP.segmentNotes(contour,{preserve:true,gate:.065}).notes.map(n=>({...n,pitch:n.pitch-(bass?12:0),velocity:86}));
    }
    const inst=type==='melody'?'piano':type;
    return {name:row.name,inst,channel:type==='drums'?9:channel,program:({piano:0,bass:32,guitar:25,drums:0})[inst],volume:96,pan:64,reverb:12,notes};
  }
  function score(song,index){
    const p=song.parts[index];
    if(p.inst==='drums'||!p.notes.length)throw Error('음표가 있는 멜로디 파트를 선택하세요.');
    const top=new Map(),factor=song.bpm/15;
    for(const n of p.notes){
      const u0=Math.round(n.on*factor),u1=Math.max(u0+1,Math.round(n.off*factor));
      if(!top.has(u0)||top.get(u0).pitch<n.pitch)top.set(u0,{u0,u1,pitch:n.pitch});
    }
    const notes=Array.from(top.values()).sort((a,b)=>a.u0-b.u0);
    for(let i=1;i<notes.length;i++)notes[i-1].u1=Math.min(notes[i-1].u1,notes[i].u0);
    return {title:song.title+' · '+p.name,bpm:song.bpm,meter:4,notes,chords:[],mode:'major',fifths:0,nBars:Math.ceil(notes.at(-1).u1/16)};
  }
  function printSheet(s){
    const page=document.createElement('article');page.id='pc-print';
    const heading=document.createElement('h1');heading.textContent=s.title+' · 4/4 · ♩ '+Math.round(s.bpm);page.append(heading);
    for(let m=0;m<s.nBars;m+=2){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 840 186');svg.style.width='100%';svg.style.breakInside='avoid';
      let body='<text x="5" y="23" font-size="14">'+(m+1)+'</text><text x="5" y="104" font-size="46">𝄞</text>';
      const line=(x,y,x2,y2)=>'<path d="M'+x+' '+y+'L'+x2+' '+y2+'" stroke="black"/>';
      for(let j=0;j<5;j++)body+=line(5,64+j*11,828,64+j*11);
      for(let bar=m;bar<m+2;bar++){
        const left=44+392*(bar-m);body+=line(left-8,64,left-8,108)+line(left+384,64,left+384,108);
        if(bar>=s.nBars)continue;
        const segment=s.notes.filter(n=>n.u0<(bar+1)*16&&n.u1>bar*16);
        let from=0;
        function symbols(a,b,n){
          while(a<b){
            const d=[16,12,8,6,4,3,2,1].find(v=>v<=b-a),x=left+12+23*a;
            let dotY=89;
            if(!n){
              const rest=d>=8?'𝄼':d>=4?'𝄽':d>=2?'𝄾':'𝄿';
              body+='<text x="'+x+'" y="94" font-size="22">'+rest+'</text>';
            }else{
              const sp=Score.spell(n.pitch,0);
              let k=(sp.octave-4)*7+'CDEFGAB'.indexOf(sp.step)-2,oct=0;
              while(k>16){k-=7;oct++;}while(k< -8){k+=7;oct--;}
              const y=108-k*5.5;dotY=y-2;
              if(oct)body+='<text x="'+x+'" y="16" font-size="10">'+(oct>0?'+':'')+oct+'옥</text>';
              for(let l=10;l<=k;l+=2)body+=line(x-9,108-l*5.5,x+9,108-l*5.5);
              for(let l=-2;l>=k;l-=2)body+=line(x-9,108-l*5.5,x+9,108-l*5.5);
              if(sp.alter)body+='<text x="'+(x-17)+'" y="'+(y+5)+'">♯</text>';
              body+='<ellipse cx="'+x+'" cy="'+y+'" rx="6" ry="4" stroke="black" fill="'+(d>=8?'white':'black')+'"/>';
              const dir=k>=4?1:-1,stem=x-6*dir;
              if(d<16)body+=line(stem,y,stem,y+dir*28);
              for(let f=0;f<(d===1?2:d<=3?1:0);f++)body+=line(stem,y+dir*(28-5*f),stem+8,y+dir*(21-5*f));
              if(a+d+bar*16<n.u1)body+='<path d="M'+x+' '+(y+7)+'q'+(d*10)+' 11 '+(d*20)+' 0" fill="none" stroke="black"/>';
            }
            if([3,6,12].includes(d))body+='<circle cx="'+(x+10)+'" cy="'+dotY+'" r="1.6"/>';
            a+=d;
          }
        }
        for(const n of segment){
          const a=Math.max(0,n.u0-bar*16),b=Math.min(16,n.u1-bar*16);
          symbols(from,a);symbols(a,b,n);from=b;
        }
        symbols(from,16);svg.innerHTML=body;
      }
      page.append(svg);
    }
    document.body.append(page);try{window.print();}finally{page.remove();}
  }
  // Pitch synchronous overlap-add with a soft offset towards each note's tempered pitch.
  // Move isolated phrases, including their leading consonants, at low-energy boundaries.
  function alignPhrases(dst,contour,bpm){
    const {f0,conf,hop,sr:rate}=contour,step=sr*hop/rate,phrases=[];
    const length=dst[0].length,quantum=sr*30/bpm;
    for(let i=0;i<f0.length;i++){
      if(conf[i]<.72||f0[i]<63||f0[i]>990)continue;
      const frame=Math.round(i*step),prev=phrases.at(-1);
      if(prev&&frame-prev.b<.24*sr)prev.b=frame;
      else phrases.push({a:frame,b:frame});
    }
    let moved=0;
    for(const {a,b} of phrases){
      if(b-a<sr*.105)continue;
      const start=Math.max(0,a-3528),end=Math.min(length,b+3528);
      const shift=clamp(Math.round(Math.round(a/quantum)*quantum-a),-1544,1544);
      if(!shift||start===0||end===length)continue;
      for(const data of dst){
        const original=data.slice(start,end);
        for(let i=0;i<original.length;i++){
          const j=i-shift,w=Math.min(1,i/480,(original.length-i-1)/480);
          data[start+i]=original[i]*(1-w)+(original[j]||0)*w;
        }
      }
      moved++;
    }
    return moved;
  }
  function tune(audio,contour,bpm,amount,grid){
    const {f0,conf,hop,sr:rate}=contour,step=sr*hop/rate;
    const out=new AudioBuffer({length:audio.length,numberOfChannels:audio.numberOfChannels,sampleRate:sr});
    const data=[],dst=[];
    for(let c=0;c<audio.numberOfChannels;c++){data.push(audio.getChannelData(c));dst.push(out.getChannelData(c));dst[c].set(data[c]);}
    let count=0;
    const good=i=>i<f0.length&&conf[i]>.72&&f0[i]>63&&f0[i]<990;
    for(let i=0;i<f0.length;){
      if(!good(i)){i++;continue;}
      const start=i;
      while(good(i)&&Math.abs(12*Math.log2(f0[i]/f0[start]))<.85)i++;
      const a=Math.round(start*step),b=Math.min(audio.length,Math.round(i*step));
      if(b-a<sr*.105)continue;
      const hz=DSP.median(Array.from(f0.subarray(start,i)));
      const midi=69+12*Math.log2(hz/440),ratio=2**((Math.round(midi)-midi)*amount/12);

      if(Math.abs(1-ratio)<.0001)continue;
      const period=sr/hz,size=b-a,weights=new Float32Array(size),sum=data.map(()=>new Float32Array(size));
      for(let t=0;t<size+period;t+=period/ratio){

        const source=Math.round(t/period)*period;
        for(let j=Math.max(0,Math.ceil(t-period));j<Math.min(size,t+period);j++){
          const k=a+Math.round(source+j-t);if(k<a||k>=b)continue;
          const w=.5+.5*Math.cos(Math.PI*(j-t)/period);weights[j]+=w;
          for(let c=0;c<data.length;c++)sum[c][j]+=w*data[c][k];
        }
      }
      for(let j=0;j<size;j++){
        if(weights[j]<.05)continue;
        const w=Math.min(1,j/600,(size-1-j)/600);
        for(let c=0;c<data.length;c++)dst[c][a+j]=(1-w)*data[c][a+j]+w*sum[c][j]/weights[j];
      }
      count++;
    }
    if(grid)count+=alignPhrases(dst,contour,bpm);
    if(!count)throw Error('보정할 안정적인 유성음이 없습니다. 보컬만 있는 트랙을 선택하세요.');
    return out;
  }
  function balance(rows,style){
    const values=[];
    for(const r of rows){
      const v=r.audio,x=v.getChannelData(0),y=v.getChannelData(v.numberOfChannels-1);
      let sum=0,n=0;
      for(let i=0;i<x.length;i+=8){const sq=(x[i]**2+y[i]**2)/2;if(sq>.000001){sum+=sq;n++;}}
      const type=role(r.name),lead=/vocal|보컬|voice|목소리/i.test(r.name),rock=style==='rock';
      const target=lead?-19:type==='bass'?-24:type==='drums'?(rock?-22:-25):-26;
      values.push(n?{level:clamp(Math.round(target-10*Math.log10(sum/n)),-24,6),low:lead?-2:0,mid:lead?2:0,high:lead?1:0,
        send:lead?12:type==='bass'||type==='drums'?0:8,compress:lead?42:rock?32:18}:{});
    }
    return values;
  }
  async function plan(song,index,style,kind,first,last){
    const notes=song.parts[index].notes;
    if(!notes.length)throw Error('음표가 필요합니다.');
    const bar=240/song.bpm;
    if(kind==='chords'){first=1;last=Math.ceil(Math.max(song.seconds,...notes.map(n=>n.off))/bar);}
    if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>451)throw Error('마디 범위를 확인하세요.');
    const values=[];
    for(let j=first-1;j<last;j+=64){
      const bars=Array.from({length:Math.min(64,last-j)},(_,i)=>notes.filter(n=>n.off>(j+i)*bar&&n.on<(j+i+1)*bar).slice(0,32).map(n=>n.pitch));
      const result=await fetch('/music-plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,style,bars})});
      const data=await result.json();if(!result.ok)throw Error(data.error||'AI 편곡 오류');
      values.push(...data);
    }
    return values;
  }
  function backing(song,index,style,values){
    const melody=song.parts[index],beat=60/song.bpm;
    if(!melody.notes.length||melody.inst==='drums')throw Error('먼저 멜로디 파트를 선택하세요.');
    const seconds=Math.max(song.seconds,...melody.notes.map(n=>n.off));
    const key=DSP.keyFromNotes(melody.notes);
    const changes=Score.chordsFromMelody({notes:melody.notes.map(n=>({...n,q0:n.on/beat,q1:n.off/beat})),lengthQ:seconds/beat,
      meter:4,mode:key.mode,fifths:DSP.keyFifths(key)}).map(c=>({on:c.q4*beat,off:Math.min(seconds,(c.q4+4)*beat),root:c.root,q:c.q}));
    if(values)changes.forEach((c,i)=>{c.root=values[i]%12;c.q=values[i]>=12?"m":"";});
    const parts=CubaseExport.arrange({seconds,bpm:song.bpm,changes,parts:[{},melody],vocalSeparated:true},style);
    if(!parts.length)throw Error('음표가 더 필요합니다.');
    return {seconds,bpm:song.bpm,parts:[structuredClone(melody),...parts]};
  }
  function rewrite(song,index,first,last,values){
    const p=song.parts[index],beat=60/song.bpm,a=(first-1)*4*beat,b=Math.min(360,last*4*beat);
    if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||a>=b||p.inst==='drums')throw Error('마디 번호와 멜로디 파트를 확인하세요.');
    const src=p.notes.filter(n=>n.on>=a&&n.off<=b).sort((u,v)=>u.on-v.on);
    if(src.length<3)throw Error('선택 마디 안에 음표가 3개 이상 필요합니다.');
    const key=DSP.keyFromNotes(p.notes),steps=key.mode==='major'?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,10];
    const scale=Array.from({length:128},(_,i)=>i).filter(x=>steps.includes((x-key.tonic+12)%12));
    const dir=Math.random()<.5?1:-1;
    const edits=new Map();
    src.slice(1,-1).forEach((n,i)=>{
      const j=scale.reduce((k,v,h)=>Math.abs(v-n.pitch)<Math.abs(scale[k]-n.pitch)?h:k,0);
      const shift=values?(values[Math.floor(n.on/(4*beat))-first+1]||1)*(i%2?-1:1):dir*[1,2,-1,1,-2,1][i%6];
      edits.set(n,scale[j+shift]??scale[j-shift]??n.pitch);
    });
    return p.notes.map(n=>edits.has(n)?{...n,pitch:edits.get(n)}:n);
  }
  function expression(p){
    const notes=p.notes.map(n=>({...n})).sort((a,b)=>a.on-b.on);
    let prior=-1,i=0;
    for(const n of notes){
      i=prior===n.on?i+1:0;prior=n.on;
      const length=n.off-n.on;
      const delay=Math.min(length*.16,(p.channel===9?0:.0025*i)+.002*(1+Math.sin(n.pitch+n.on*4)));
      n.velocity=clamp(Math.round((n.velocity||76)*(1+.045*Math.cos(n.on*2)+.035*Math.sin(n.on*.72))),1,127);
      n.on+=delay;
      if(p.channel!==9)n.off-=Math.min(length*.08,.017);
    }
    return {...p,notes};
  }
  function connect({rows,install,name,task,draw,change,piano}){
    const el=k=>document.getElementById('pc-'+k),say=t=>el('status').textContent=t;
    const bpm=()=>clamp(el('tempo').valueAsNumber||70,30,300);
    let previous=null;
    function refresh(){
      const select=el('source'),saved=select.value;
      select.replaceChildren();
      rows().forEach((r,i)=>select.add(new Option((i+1)+' · '+r.name,i)));
      if(Number(saved)<rows().length&&saved!=='')select.value=saved;
    }
    function perform(fn){return task(async()=>{try{await fn();}catch(e){say(e.message);throw e;}});}
    el('read').onclick=()=>perform(async()=>{
      const all=el('kind').value==='all',items=all?rows():[rows()[Number(el('source').value)]],parts=[];
      for(const r of items){
        say(r.name+' 분석 중…');
        const type=all?role(r.name):el('kind').value;
        const p=await transcribe(r,type,bpm(),parts.length);if(p.notes.length)parts.push(p);
      }
      if(!parts.length)throw Error('인식한 음표가 없습니다. 분리 음원을 사용하세요.');
      const song={bpm:bpm(),seconds:Math.max(...items.map(r=>r.audio.duration)),parts};
      if(piano.load(song,name()+' 채보')===false)return;
      document.getElementById('pr-panel').open=true;document.getElementById('pr-panel').scrollIntoView();
      say(parts.length+'파트 추정 완료 · 피아노롤에서 음표를 확인하세요.');
    });
    el('correct').onclick=()=>perform(async()=>{
      const r=rows()[Number(el('source').value)];
      if(rows().length>=8)throw Error('보정본용 트랙 하나를 비워 주세요.');
      say('보컬 음정과 타이밍 분석 중…');
      const x=await DSP.resampleMono(r.audio,11025),f=await DSP.yinPitch(x,11025,96,null,{centered:true,fmin:63,fmax:990});
      const audio=tune(r.audio,f,bpm(),Number(el('amount').value)/100,el('timing').checked?1:0);
      const corrected={...r,audio,name:r.name+' 보정',mute:false};delete corrected.lead;
      r.mute=true;r.solo=false;install(name(),[...rows(),corrected]);
      say('원본은 음소거했습니다. 마지막 트랙의 보정본과 번갈아 들어보세요.');
    });
    el('balance').onclick=()=>perform(async()=>{
      const current=rows(),style=el('style').value;
      const adjustments=balance(current,style);
      previous={current,target:document.getElementById('pro-target').value,values:current.map(({level,low,mid,high,send,compress})=>({level,low,mid,high,send,compress}))};
      current.forEach((r,i)=>Object.assign(r,adjustments[i]));
      document.getElementById('pro-target').value=style==='rock'?'-14':'-16';
      change();draw();say('음량과 음색을 맞췄습니다. 확인 후 마스터 WAV 만들기를 누르세요.');
    });
    el('back').onclick=()=>perform(async()=>{
      if(previous?.current!==rows()||previous.values.length!==rows().length)throw Error('현재 작업에 되돌릴 자동 믹스가 없습니다.');
      rows().forEach((r,i)=>Object.assign(r,previous.values[i]));
      document.getElementById('pro-target').value=previous.target;previous=null;change();draw();say('자동 믹스 이전 상태입니다.');
    });
    return {refresh};
  }
  return {alignPhrases,plan,connect,expression,rewrite,backing,transcribe,drumNotes,role,score,printSheet,tune,balance,download};
})();
if(typeof module!=='undefined')module.exports=Production;

if(typeof document!=='undefined'&&location.origin==='http://127.0.0.1:8765'){
  window.addEventListener('DOMContentLoaded',()=>{
    const get=id=>document.getElementById(id);
    get('pc-nav').hidden=false;
    function mode(simple){
      for(const id of ['pro','daw'])get(id).hidden=simple;
      get('pc-easy').setAttribute('aria-pressed',String(simple));
      get('pc-full').setAttribute('aria-pressed',String(!simple));
      get('pc-hint').textContent=simple?'가사와 스타일을 입력하세요. 편집은 전문 작업에서 열 수 있습니다.':'기존 음원은 전문 믹싱 작업실에서 내 파일 추가를 누르세요.';
      if(simple){get('options').open=false;get('engine-options').open=get('generate').disabled;}
      try{localStorage.setItem('mg-mode',simple?'easy':'full');}catch{}
    }
    get('pc-easy').onclick=()=>mode(true);
    get('pc-full').onclick=()=>{mode(false);get('pro').open=true;get('pro').scrollIntoView();};
    get('pc-lyrics').onclick=()=>{get('writer').open=true;};
    let simple=true;try{simple=localStorage.getItem('mg-mode')!=='full';}catch{}
    mode(simple);
    get('bpm').addEventListener('change',()=>{get('pc-tempo').value=get('bpm').value;});
  });
}

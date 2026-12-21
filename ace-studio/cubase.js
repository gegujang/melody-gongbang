'use strict';
const CubaseExport=(()=>{
  const enc=new TextEncoder(),encode=s=>Array.from(enc.encode(s));
  function vlq(n){
    const a=[n&127];
    while(n>>>=7)a.unshift(128|(n&127));
    return a;
  }
  function midi(bpm,parts,duration){
    const tempo=Math.round(60000000/bpm),ticks=s=>Math.round(s*480000000/tempo);
    const bytes=[...encode('MThd'),0,0,0,6,0,1,0,parts.length+1,1,224];
    function chunk(events){
      const out=[];let last=0;
      for(const [t,...data] of events){
        out.push(...vlq(t-last),...data);last=t;
      }
      out.push(...vlq(Math.max(0,ticks(duration)-last)),255,47,0);
      const n=out.length;bytes.push(...encode('MTrk'),n>>>24,n>>>16&255,n>>>8&255,n&255);
      for(const v of out)bytes.push(v);
    }
    chunk([[0,255,81,3,tempo>>>16,tempo>>>8&255,tempo&255]]);
    parts.forEach(({name,notes,channel,program,pan,volume,reverb},index)=>{
      const ch=channel??index;
      const text=encode(name),events=[[0,255,3,...vlq(text.length),...text]];
      const byPitch=new Map();
      for(const {on,off,pitch,velocity=76} of notes){
        if(!Number.isFinite(on+off+pitch)||pitch<0||pitch>127||off<=on||on>=duration)continue;
        const a=ticks(Math.max(0,on)),b=ticks(Math.min(duration,off));
        if(b<=a)continue;
        const key=Math.round(pitch);
        if(!byPitch.has(key))byPitch.set(key,[]);
        byPitch.get(key).push({a,b,v:Number.isFinite(velocity)?Math.max(1,Math.min(127,Math.round(velocity))):76});
      }
      // Finish an earlier note before retriggering the same key in a DAW.
      for(const [key,group] of byPitch){
        group.sort((x,y)=>x.a-y.a);
        for(let i=0;i<group.length;i++){
          const note=group[i];
          while(group[i+1]?.a===note.a){
            const other=group[++i];note.v=Math.max(note.v,other.v);note.b=Math.max(note.b,other.b);
          }
          events.push([note.a,144+ch,key,note.v],[Math.min(note.b,group[i+1]?.a??note.b),128+ch,key,0]);
        }
      }
      // Track name precedes time-zero notes.
      const first=events.shift();events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const setup=[];
      if(program!==undefined)setup.push([0,192+ch,program]);
      for(const [cc,value] of [[7,volume],[10,pan],[91,reverb]])if(value!==undefined)setup.push([0,176+ch,cc,value]);
      events.unshift(first,...setup);
      chunk(events);
    });
    return new Uint8Array(bytes);
  }
  // Use interpolated spectral peaks so low bass notes do not snap to coarse FFT bins.
  async function harmony(x,bpm,progress){
    const n=8192,sr=11025,re=new Float64Array(n),im=new Float64Array(n),power=new Float64Array(1500);
    const win=Float32Array.from({length:4096},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/4096));
    const sum=new Float64Array(12),rows=[],step=Math.min(.45,30/bpm);
    for(let t=0;t<x.length/sr;t+=step){
      const c=new Float64Array(12),bass=new Float64Array(12);
      for(const u of [.25,.75]){
        const start=Math.round((t+u*step)*sr)-2048;
        im.fill(0);re.fill(0);
        for(let i=0;i<4096;i++)re[i]=win[i]*(x[i+start]||0);
        DSP.fft(re,im);
        for(let k=0;k<power.length;k++)power[k]=Math.hypot(re[k],im[k]);
        for(let k=29;k<power.length-1;k++){
          const a=power[k-1],b=power[k],d=power[k+1];
          if(b<=a||b<=d||b<.01)continue;
          const f=(k+.5*(a-d)/(a-2*b+d))*sr/n;
          const mid=69+12*Math.log2(f/440),pc=Math.round(mid)%12;
          const weight=(1-Math.abs(mid-Math.round(mid)))*Math.pow(b,.85);
          if(f<150)bass[pc]+=weight;
          if(f>70)c[pc]+=weight;
        }
      }
      const level=Math.hypot(...c),low=Math.hypot(...bass);
      for(let k=0;k<12;k++){
        c[k]/=level||1;bass[k]/=low||1;sum[k]+=c[k]+.5*bass[k];
      }
      rows.push({c,bass,level,t});
      if(rows.length%48===0){progress('코드 분석 '+Math.floor(t*sr/x.length*100)+'%');await DSP.sleep0();}
    }
    const key=DSP.detectKey(sum),fifths=DSP.keyFifths(key);
    const candidates=[];
    for(let r=0;r<12;r++)for(const q of ['','m']){
      const degree=(r-key.tonic+(key.mode==='minor'?9:12))%12;
      const fit=(q==='m'?[2,4,9]:[0,5,7]).includes(degree);
      candidates.push({root:r,q,name:DSP.pcName(r,fifths)+q,fit});
    }
    const high=Math.max(...rows.map(r=>r.level));
    if(high<.1)throw Error('분석할 소리가 없습니다.');
    candidates.push({name:'N.C.'});
    let totals=candidates.map(()=>0);
    const best=v=>v.indexOf(Math.max(...v));
    for(const row of rows){
      const {c,bass,level}=row,j=best(totals);
      row.prev=[];
      totals=candidates.map(({root:r,q,fit},i)=>{
        const k=totals[i]+.32>=totals[j]?i:j;
        row.prev.push(k);
        const score=r===undefined?(level<high*.008?2:-1):c[r]+.78*c[(r+(q?3:4))%12]+.74*c[(r+7)%12]+.65*bass[r]+(fit ? .095 : 0);
        return totals[k]+(k===i ? .32 : 0)+score;
      });
    }
    let j=best(totals);
    for(let i=rows.length-1;i>=0;i--){rows[i].chord=candidates[j];j=rows[i].prev[j];}
    return {keyName:DSP.keyName(key),beats:rows.map(r=>r.t),chordsBeat:rows.map(r=>r.chord)};
  }
  async function analyze(mix,lead,seconds,bpm,progress=()=>{}){

    bpm=Number(bpm);
    
    if(!Number.isFinite(bpm)||bpm<30||bpm>300)throw Error('곡의 BPM을 확인하세요.');
    const h=await harmony(mix,bpm,progress);
    const changes=[];
    h.chordsBeat.forEach((ch,i)=>{
      const on=Math.max(0,h.beats[i]);
      if(on>=seconds||changes.at(-1)?.name===ch.name)return;
      if(changes.length)changes.at(-1).off=on;
      changes.push({...ch,on,off:seconds});
    });
    const notes=[];
    for(const ch of changes){
      if(ch.root===undefined)continue;
      const iv=ch.q==='m'?[0,3,7]:[0,4,7];
      for(const d of iv)notes.push({pitch:48+ch.root+d,on:ch.on,off:ch.off});
    }
    const parts=[{name:'Chord Guide',notes}];
    if(lead){
      progress('멜로디 추정');
      const pitch=await DSP.yinPitch(lead,11025,128,null,{centered:true,fmin:70,fmax:950});
      const melody=DSP.segmentNotes(pitch,{smooth:.055,gate:.09,range:19,minDur:.12}).notes.filter(note=>note.off-note.on>=.09);
      if(melody.length)parts.push({name:'Melody Estimate',notes:melody});
    }
    const csv='start_seconds,end_seconds,chord\r\n'+changes.map(c=>[c.on.toFixed(3),c.off.toFixed(3),c.name].join(',')).join('\r\n');
    return {bpm,seconds,changes,parts,key:h.keyName,csv,mid:midi(bpm,parts,seconds)};
  }
  const styles={band:'락발라드 앙상블',unplugged:'포크 앙상블',cinema:'시네마틱 발라드',rock:'락발라드',folk:'어쿠스틱 포크',piano:'피아노 발라드'};
  const ensembles={band:'rock',unplugged:'folk',cinema:'piano'};
  // Keep absolute song time. Prefer actual pauses in the separated lead.
  function sections(a){
    const beat=60/a.bpm,d=a.seconds;
    const lead=a.vocalSeparated?a.parts?.[1]?.notes||[]:[];
    const occupied=lead.map(n=>[Math.max(0,n.on-.12),Math.min(d,n.off+.16)]).sort((u,v)=>u[0]-v[0]);
    const gaps=[];let pos=0;
    for(const [on,off] of occupied){
      if(on>pos)gaps.push([pos,on]);
      pos=Math.max(off,pos);
    }
    if(pos<d)gaps.push([pos,d]);
    const intro=Math.min(beat*16,d*.12,occupied[0]?.[0]??d);
    const end=Math.max(d-Math.min(beat*12,d*.1),occupied.length?pos:0);
    const mid=gaps.map(([u,v])=>[Math.max(u,d*.32),Math.min(v,d*.78)])
      .filter(([u,v])=>v-u>=beat*2).sort(([u,v],[x,y])=>(y-x)-(v-u))[0];
    let solo=null;
    if(mid){
      const len=Math.min(mid[1]-mid[0],beat*24,d*.13);
      const start=Math.max(mid[0],Math.min(d*.48,mid[1]-len));
      solo=[start,start+len];
    }
    return {intro,end,solo,gaps,guarded:occupied.length>0};
  }
  function expand(a,style,parts,harmonic,step,phase){
    const {intro,end,solo,gaps,guarded}=sections(a);
    const acoustic=style==='unplugged',cinema=style==='cinema';
    const pad={name:'Strings',inst:'strings',channel:3,program:48,pan:45,volume:76,reverb:44,notes:[]};
    const lead={name:'Electric Guitar',inst:'eguitar',channel:4,program:27,pan:71,volume:89,reverb:32,notes:[]};
    parts.push(pad,lead);
    const strong=t=>t/a.seconds>.72||(t/a.seconds>.23&&t/a.seconds<.36);
    const inter=t=>solo&&t>=solo[0]&&t<solo[1];
    // Clear room for the solo and thin out the opening and cadence.
    for(const p of parts.slice(0,4)){
      p.notes=p.notes.filter(n=>!(n.on<intro&&p.channel>=2)&&!(n.on>=end&&p.channel===9));
      for(const n of p.notes){
        if(inter(n.on)&&p.channel<=1)n.velocity=Math.round(n.velocity*.7);
        if(n.on>=end)n.velocity=Math.round(n.velocity*.8);
      }
    }
    let lastPitch=69;
    for(const c of harmonic){
      const tones=[0,c.q==='m'?3:4,7].map(v=>(c.root+v)%12);
      const pitches=Array.from({length:32},(_,i)=>i+50).filter(n=>tones.includes(n%12));
      const put=(p,pitch,t,len,v)=>{
        const off=Math.min(a.seconds,c.off,t+len);
        if(t>=c.on&&off-t>.025)p.notes.push({pitch,on:t,off,velocity:v});
      };
      const first=Math.ceil(c.on/step-1e-6);
      for(let k=first;k*step<c.off;k++){
        const t=Math.max(c.on,k*step),b=(k-phase+8)%8,bar=Math.floor((k-phase)/8);
        const accent=strong(t),closing=t>=end;
        if((k===first||b===0)&&(cinema||accent||inter(t)||closing)){
          const until=Math.min(c.off-t,(8-b)*step);
          if(until>.22)pitches.slice(1,acoustic?3:4).forEach((n,i)=>
            put(pad,n,t+.015*i,until-.055,closing?35:accent?57:44));
        }
        if(t<intro&&b%2===0)put(parts[0],pitches[4+(b/2)%3],t,step*1.75,47+b);
        if(closing&&(b===0||k===first)){
          pitches.slice(0,4).forEach((n,i)=>put(parts[0],n,t+i*.026,step*6,54-i*3));
        }
        const fill=bar>=0&&(bar+1)%(acoustic?8:4)===0&&b>=6;
        if(!closing&&t>=intro&&fill){
          put(parts[3],acoustic?37:38,t+step*.5,step*.25,b===7?83:60);
          if(b===7&&!cinema)put(parts[3],36,t+step*.75,step*.19,69);
        }
        const gap=gaps.find(([u,v])=>t>=u&&t<v);
        if(!gap)continue;
        const soloing=inter(t);
        const answer=t>=intro&&!closing&&b>=5&&(bar%4===3||guarded&&gap[1]-gap[0]>=step*3);
        if(!soloing&&!answer&&!(closing&&b%4===0))continue;
        const shape=acoustic?[0,2,-1,4,2,0,-3,0]:cinema?[0,-1,3,-1,5,-1,2,-1]:[0,2,4,-1,5,4,2,0];
        const delta=shape[b];if(delta===-1)continue;
        const goal=65+delta+(bar%2===0?4:0);
        const pitch=pitches.filter(n=>n>=60&&n<=81).sort((x,y)=>
          Math.abs(x-goal)-Math.abs(y-goal)+.3*(Math.abs(x-lastPitch)-Math.abs(y-lastPitch)))[0];
        const duration=step*(closing?3.4:cinema||b===2?1.65:.86);
        const stop=Math.min(gap[1],soloing?solo[1]:a.seconds);
        put(lead,pitch,t,Math.min(duration,stop-t),soloing?83:58);lastPitch=pitch;
      }
    }
    // Repeatable microtiming keeps the MIDI export and the mixer in sync.
    let seed=1847;
    const noise=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
    for(const p of parts)for(const n of p.notes){
      const delay=noise()*(p.channel===9 ? .004 : acoustic ? .014 : .009);
      n.on+=Math.min(delay,(n.off-n.on)*.2);
      n.velocity=Math.max(10,Math.min(118,n.velocity+Math.round((noise()-.5)*9)));
    }
  }
  // 4/4, eight slots per bar. Infer a likely downbeat from sustained chord changes.
  function arrange(a,style){
    if(!Object.hasOwn(styles,style))throw Error('편곡 스타일을 선택하세요.');
    const ensemble=Object.hasOwn(ensembles,style)?style:null;
    if(ensemble)style=ensembles[ensemble];
    const step=30/a.bpm, votes=Array(8).fill(0);
    const harmonic=a.changes.filter(c=>Number.isInteger(c.root));
    if(!harmonic.length)return [];
    for(const c of harmonic)votes[Math.round(c.on/step)%8]+=Math.min(4,(c.off-c.on)/step);
    const phase=harmonic.length<4?0:votes.indexOf(Math.max(...votes));
    const parts=[
      {name:'Piano',channel:0,program:0,pan:53,volume:94,reverb:30,notes:[]},
      {name:'Guitar',channel:1,program:25,pan:83,volume:87,reverb:22,notes:[]},
      {name:'Bass',channel:2,program:33,pan:64,volume:98,reverb:4,notes:[]},
      {name:'Drums',channel:9,pan:64,volume:90,reverb:13,notes:[]}
    ];
    const rock=style==='rock',folk=style==='folk';
    const first=harmonic[0].on,last=harmonic.at(-1).off;
    let previous=[55,60,64];
    for(const [chordIndex,c] of harmonic.entries()){
      const nextChord=harmonic[chordIndex+1];
      const root=c.root,third=c.q==='m'?3:4;
      const chord=[root,root+third,root+7].map(n=>n%12);
      const pitches=Array.from({length:24},(_,i)=>i+49).filter(n=>chord.includes(n%12));
      const choices=pitches.slice(0,-2).map((_,i)=>pitches.slice(i,i+3));
      const cost=v=>v.reduce((s,n,i)=>s+Math.abs(n-previous[i]),0)+Math.abs(v[1]-61)*.6;
      const keys=previous=choices.sort((x,y)=>cost(x)-cost(y))[0];
      const strings=Array.from({length:26},(_,i)=>i+45).filter(n=>chord.includes(n%12));
      const low=28+(root+8)%12;
      const start=Math.round(c.on/step),finish=Math.round(c.off/step);
      for(let k=start;k<finish;k++){
        const at=k===start?c.on:k*step;
        const beat=(k-phase+8)%8,bar=Math.floor((k-phase)/8);
        const pos=(at-first)/(last-first),intro=pos<.085,end=pos>.94;
        const strong=(pos>.23&&pos<.36)||(pos>.54&&pos<.67)||(pos>.76&&!end);
        const accent=beat===0?9:beat===4?5:0;
        const dyn=accent+(strong?9:0)-(intro||end?12:0);
        function add(track,pitch,vel,length,delay=0){
          const on=at+delay,off=Math.min(c.off,on+length*step,a.seconds);
          if(off-on>.018)parts[track].notes.push({pitch,on,off,velocity:Math.max(12,Math.min(115,vel+dyn))});
        }
        const change=k===start,anchor=change||beat%4===0;
        if(style==='piano'||intro||end){
          const figure=[0,1,2,1,0,2,1,2];
          add(0,keys[figure[beat]],63,.94);
          if(anchor)add(0,low+12,54,3.6);
          if(strong&&anchor)add(0,keys[2]+12,50,2.4);
        }else if(anchor){
          keys.forEach((n,i)=>add(0,n,folk?44:58,Math.min(3.7,4-beat%4),.008*i));
        }
        if(folk||(!strong&&rock)){
          add(1,strings[[0,2,4,3,1,3,5,2][beat]],folk?66:53,.92);
        }else if((rock&&(anchor||[3,6,7].includes(beat)))||(!rock&&strong&&anchor)){
          const up=beat%2===1;
          const voicing=up?strings.slice(-3).reverse():strings.slice(0,5);
          voicing.forEach((n,i)=>add(1,n,up?44:55,up ? .61 : .87,i*.008));
        }
        if(!intro&&(anchor||(rock&&strong&&beat===6))){
          const fifth=low+(low>35?-5:7);
          const pickup=rock&&strong&&beat===6&&!change&&nextChord&&nextChord.root!==root&&
            Math.abs(c.off-nextChord.on)<.001&&Math.abs(c.off-at-2*step)<.01;
          const main=!change&&beat===4&&bar%2===1?fifth:low;
          add(2,main,72,beat===6?(pickup ? .84:1.7):Math.min(3.7,4-beat%4));
          if(pickup){
            const target=28+(nextChord.root+8)%12;
            const tones=[low+third,low+third-12,low+7,low-5].filter(n=>n>=28&&n<=43);
            tones.sort((x,y)=>Math.abs(x-target)-Math.abs(y-target));
            add(2,tones[0],57,.84,step);
          }
        }
        if(!intro&&!end){
          if(rock||beat%2===0)add(3,42,beat%2===0?48:34,.22);
          if(beat===0||beat===4||(rock&&strong&&beat===3))add(3,36,rock?82:59,.32);
          if(beat===2||beat===6)add(3,rock?38:37,rock?74:50,.28);
          if(strong&&rock&&beat===0&&bar%4===0)add(3,49,65,.75);
          if(strong&&rock&&beat===7&&bar%4===3&&c.off-at>=step-.001){
            add(3,47,57,.31);add(3,45,65,.32,.5*step);
          }
        }
      }
    }
    if(ensemble)expand(a,ensemble,parts,harmonic,step,phase);
    // Close repeated pitches before the next attack, including at chord boundaries.
    for(const part of parts){
      const prior=new Map();
      part.notes.sort((a,b)=>a.on-b.on);
      for(const n of part.notes){
        const p=prior.get(n.pitch);
        if(p&&p.off>n.on)p.off=n.on;
        prior.set(n.pitch,n);
      }
      part.notes=part.notes.filter(n=>n.off-n.on>.015);
    }
    return parts.filter(p=>p.notes.length);
  }
  function arrangementFiles(a,style){
    if(!style||style==='none')return [];
    const parts=arrange(a,style);
    if(!parts.length)return [];
    let cues='';
    if(Object.hasOwn(ensembles,style)){
      const {intro,end,solo,guarded}=sections(a);
      cues=['',guarded?'분리 보컬의 추정 음표를 기준으로 기타 연주 공간을 찾았습니다.':'분리 보컬이 없어 곡 길이로 연주 구간을 추정했습니다.',
        '전주 '+intro.toFixed(2)+'초까지',solo?'간주 '+solo.map(v=>v.toFixed(2)).join(' ~ ')+'초':'간주 생략 · 보컬 여백 부족',
        '엔딩 '+end.toFixed(2)+'초부터',''].join('\r\n');
    }
    return [{name:'Arrangement.mid',data:midi(a.bpm,parts,a.seconds)},
      ...parts.map(p=>({name:'midi/'+p.name.replace(/ /g,'_')+'.mid',data:midi(a.bpm,[p],a.seconds)})),
      {name:'Arrangement.txt',data:'\uFEFF'+styles[style]+' · 4/4 · '+a.bpm+' BPM'+cues+'\r\n추정 코드로 만든 새 반주입니다. Arrangement.mid 또는 midi 폴더의 개별 파일 중 한 쪽만 불러오세요.\r\n곡의 시작점에 맞추고 guide.mid의 코드 가이드와 원곡 반주는 음소거하세요. 첫 박은 추정값이므로 필요하면 정렬하세요.\r\n'+parts.map(p=>p.name+' · CH '+(p.channel+1)+' · '+p.notes.length+' notes').join('\r\n')}];
  }
  function guides(a,title,source){
    const guide=[title,'Cubase 12 가져오기 안내','',
      '프로젝트 템포 '+a.bpm+' BPM · 추정 조성 '+a.key,
      'WAV를 서로 다른 트랙의 같은 시작점 0초에 놓습니다. 오디오의 자동 템포 추종은 끕니다.',
      'guide.mid를 같은 시작점에 불러옵니다. MIDI는 편집용이므로 WAV 재생 중에는 음소거하세요.',
      'chords.csv는 초 단위 추정 코드표입니다. 코드 반주는 추정 화음을 길게 누르는 가이드입니다.',
      '멜로디 분석 소스 · '+source+' · 악기 혼입, 옥타브와 리듬 오차를 귀로 확인하세요.',
      a.parts.length===1?'멜로디를 검출하지 못해 코드 트랙만 저장했습니다.':'',
      '이 파일은 Cubase 프로젝트(.cpr)가 아닙니다.'].join('\r\n');
    return [{name:'README.txt',data:'\uFEFF'+guide},{name:'chords.csv',data:a.csv},{name:'guide.mid',data:a.mid}];
  }
  const norm=x=>String(x).toLowerCase().replace(/[^a-z]/g,'');
  function role(label){
    const k=norm(label);
    return ({vocals:'Vocals',vocal:'Vocals',bass:'Bass',drums:'Drums',guitar:'Guitar',piano:'Piano',other:'Other',instrumental:'Instrumental',novocals:'Instrumental',accompaniment:'Instrumental'})[k]||'';
  }
  function eligible(m){
    if(m?.downloaded!==true||typeof m.id!=='string'||!m.id||!Array.isArray(m.stems))return false;
    const names=m.stems.map(role);
    return [2,4,6].includes(names.length)&&new Set(names).size===names.length&&names.every(Boolean)&&names.includes('Vocals')&&
      (names.length===2?names.includes('Instrumental'):names.includes('Bass')&&names.includes('Drums')&&!names.includes('Instrumental'));
  }
  function manifest(model,jobId,stems,artifacts){
    if(!eligible(model)||!Array.isArray(stems)||!Array.isArray(artifacts)||!/^[-_a-zA-Z0-9]{1,128}$/.test(jobId))throw Error('분리 결과 형식을 확인하세요.');
    const used=new Set();
    return model.stems.map(label=>{
      const name=role(label),matches=stems.filter(s=>role(s.label)===name);
      if(matches.length!==1||typeof matches[0].file!=='string')throw Error(name+' 트랙을 확인할 수 없습니다.');
      const files=artifacts.filter(a=>a.name===matches[0].file.split(/[\\/]/).pop());
      const prefix='/v1/jobs/'+jobId+'/artifacts/';
      const url=files[0]?.url;
      if(files.length!==1||typeof url!=='string'||!url.startsWith(prefix)||!/^\d{1,3}$/.test(url.slice(prefix.length))||used.has(url))throw Error('분리 파일 목록 오류');
      used.add(url);return {name,path:'jobs/'+jobId+'/artifacts/'+url.slice(prefix.length)};
    });
  }
  return {midi,analyze,guides,sections,arrange,arrangementFiles,eligible,manifest};
})();
if(typeof module!=='undefined')module.exports=CubaseExport;

if(typeof document!=='undefined')(()=>{
  const $=id=>document.getElementById(id),local=location.origin==='http://127.0.0.1:8765';
  if(!local)return;
  const panel=$('daw'),model=$('daw-model'),button=$('daw-run'),connect=$('daw-connect'),out=$('daw-out');
  let models=[],active=null,urls=[];
  panel.hidden=false;
  const say=message=>{$('daw-status').textContent=message;};
  function headers(){
    const token=$('daw-key').value.trim(),port=$('daw-port').value;
    if(!token)throw Error('Applio API 키를 입력하세요.');
    return {'X-Melody-Voice':'1','X-Applio-Port':port,Authorization:'Bearer '+token};
  }
  const finish=$('daw-finish'),retry=$('daw-retry');
  let pending=null;
  $('pc-finish').onclick=()=>{
    if(!window.getDawSong?.()){$('find-songs').click();return;}
    $('pc-full').click();
    panel.open=true;panel.scrollIntoView({block:'start'});

  };
  function label(){
    finish.disabled=$('daw-band').value==='none';
    finish.textContent=model.value?'보컬 + 반주 완성 ZIP 만들기':'반주 완성 ZIP 만들기';
    $('daw-hint').textContent=finish.disabled?'완성 ZIP에는 새 반주가 필요합니다. 편곡을 선택하세요.':
      (model.value?'원곡 보컬 싱크 확인 · ':'보컬 제외 · ')+ '마스터 WAV · 악기별 WAV · MIDI · 믹스 설정';
  }
  model.addEventListener('change',label);$('daw-band').addEventListener('change',label);label();
  function reset(){
    model.replaceChildren(new Option('새 반주만 · Applio 불필요',''));models=[];label();
  }
  for(const key of ['key','port'])$('daw-'+key).addEventListener('input',reset);
  async function call(path,auth,signal,body){
    const r=await fetch('/voice-api/'+path,{method:body?'POST':'GET',headers:auth,redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(130000)]),body});
    if(!r.ok)throw Error('Applio 연결 오류 HTTP '+r.status+' · 포트와 API 키를 확인하세요.');
    return r;
  }
  async function task(fn){
    if(active)return;
    active=new AbortController();
    $('daw-fields').disabled=true;$('daw-stop').disabled=false;
    try{await fn(active.signal);}
    catch(e){say(active.signal.aborted?'대기 중단 · 이미 시작된 Applio 작업은 계속될 수 있습니다.':e.message);}
    finally{active=null;$('daw-fields').disabled=false;$('daw-stop').disabled=true;}
  }
  $('daw-stop').onclick=()=>active?.abort();
  connect.onclick=()=>task(async signal=>{
    reset();say('설치된 모델 조회 중…');
    const r=await (await call('separation-models',headers(),signal)).json();
    models=r.models.filter(CubaseExport.eligible).sort((a,b)=>b.stems.length-a.stems.length);
    for(const m of models)model.add(new Option(m.stems.length+'트랙 · '+(m.name||m.id)+' · '+m.stems.join(', '),m.id));
    if(models.length===1)model.value=models[0].id;
    label();
    say(models.length?'사용할 분리 모델을 확인하세요.':'Applio에서 보컬 포함 2·4·6트랙 모델을 설치하거나 MIDI만 만드세요.');
  });
  async function split(t,m,signal){
    const auth=headers(),fd=new FormData();
    fd.append('audio',t.blob,'song.'+t.request.audio_format);fd.append('model',m.id);
    fd.append('outputFormat','WAV');fd.append('singleStem','all');fd.append('device','cpu');
    const {jobId}=await (await call('separate',auth,signal,fd)).json();
    if(typeof jobId!=='string'||!/^[-_a-zA-Z0-9]{1,128}$/.test(jobId))throw Error('작업 번호 오류');
    const jobPath='jobs/'+jobId;
    for(let i=0;i<600;i++){
      await new Promise(done=>setTimeout(done,3000));signal.throwIfAborted();
      const {job}=await (await call(jobPath,auth,signal)).json();
      if(!job||['failed','error','cancelled','canceled'].includes(job.status))throw Error('분리 실패 · Applio 작업 기록을 확인하세요.');
      if(job.status!=='done'){say(t.name+' · CPU 분리 중 '+(i+1)*3+'초');continue;}
      const {artifacts}=await (await call(jobPath+'/artifacts',auth,signal)).json();
      const files=CubaseExport.manifest(m,jobId,job.result?.stems,artifacts);
      for(const f of files){
        say(f.name+' WAV 확인 중…');
        f.data=await (await call(f.path,auth,signal)).blob();
        if(f.data.size<=44)throw Error('빈 WAV · '+f.name);
      }
      return files;
    }
    throw Error('분리 대기 30분 초과 · Applio 작업 기록을 확인하세요.');
  }
  function deliver(t,entries,info){
    const box=document.createElement('div'),next=[];
    const title=document.createElement('p');title.textContent=t.name+' · '+info;box.append(title);
    for(const e of entries){
      const a=document.createElement('a');
      a.download=t.name.replace(/[^가-힣A-Za-z0-9_-]/g,'_').slice(0,80)+'_'+e.name.split('/').pop();
      a.href=URL.createObjectURL(e.data instanceof Blob?e.data:new Blob([e.data]));next.push(a.href);
      a.textContent=e.name.split('/').pop();a.className='linkbtn';box.append(a);
    }
    out.replaceChildren(box);urls.forEach(u=>URL.revokeObjectURL(u));urls=next;
  }
  async function produce(job,signal){
    pending=job;
    retry.hidden=true;
    try{
      if(!window.proMixer?.finish)throw Error('작업실을 다시 열어 업데이트를 확인하세요.');
      if(job.voice&&!$('daw-consent').checked)throw Error('보컬 사용 권한을 확인하세요.');
      const result=await window.proMixer.finish({...job,mode:$('daw-samples').checked?'auto':'builtin',
        target:Number($('daw-level').value)||-16},signal,msg=>say(job.title+' · '+msg));
      const archive=URL.createObjectURL(result.archive);
      urls.push(archive);
      const link=document.createElement('a');
      link.download=(job.title.replace(/[^가-힣A-Za-z0-9_-]/g,'_').slice(0,70)||'Song')+'_Complete.zip';
      link.href=archive;link.className='linkbtn primary';link.textContent='완성 ZIP 저장';
      out.prepend(link);
      say('제작 완료 · '+result.info+' · 완성 ZIP 저장을 누르세요.');
      pending=null;
    }finally{
      if(pending){
        retry.hidden=false;
        retry.textContent=job.title+' · 분리와 분석 없이 다시 시도';
      }
    }
  }
  retry.onclick=()=>task(signal=>{
    if(!pending)return;
    if(window.getDawSong?.()?.id!==pending.id)throw Error('다시 시도하려면 이전 작업의 곡을 선택하세요.');
    return produce(pending,signal);
  });
  button.onclick=()=>run(false);
  finish.onclick=()=>run(true);
  function run(full){return task(async signal=>{
    const t=window.getDawSong?.();
    if(!t)throw Error('보관함에서 곡 제목을 먼저 선택하세요.');
    if(t.request.localFile&&!t.bpm)throw Error('곡 검색에서 편곡 BPM을 입력하고 적용을 누르세요.');
    const m=models.find(item=>item.id===model.value);
    if(m&&!$('daw-consent').checked)throw Error('음원과 분리 모델 사용 권한을 확인하세요.');
    if(t.blob.size>150*1024*1024)throw Error('입력은 150MB 이하만 지원합니다.');
    if(full&&$('daw-band').value==='none')throw Error('반주 편곡을 선택하세요.');
    say(t.name+' · 음원 확인 중…');
    const buf=await DSP.decodeFile(t.blob,22050);
    if(buf.duration<4||buf.duration>360)throw Error('4초~6분 길이의 음원을 선택하세요.');
    signal.throwIfAborted();
    if(full&&(!window.proMixer?.finish||typeof ProAudio==='undefined'))throw Error('업데이트가 필요합니다. 작업실을 다시 열어 주세요.');
    const files=m?await split(t,m,signal):[];
    let job;
    const entries=files.map(f=>({name:'audio/'+f.name+'.wav',data:f.data}));
    try{
      const mix=await DSP.resampleMono(buf,11025);
      const vocal=files.find(f=>f.name==='Vocals');
      let length=null;
      for(const f of files){
        signal.throwIfAborted();
        const decoded=await DSP.decodeFile(f.data,11025);
        if(Math.abs(decoded.duration-buf.duration)>.20||(length!==null&&Math.abs(decoded.length-length)>1102))
          throw Error('트랙 길이가 다릅니다. Cubase에서 시작점과 끝을 확인하세요.');
        length=decoded.length;
      }
      const lead=vocal?await DSP.resampleMono(await DSP.decodeFile(vocal.data,11025),11025):
        await DSP.centerVocal(buf,11025,null,{hi:4700,lo:145});
      const analysis=await CubaseExport.analyze(mix,lead,buf.duration,t.bpm,msg=>{signal.throwIfAborted();say(t.name+' · '+msg);});
      signal.throwIfAborted();
      entries.push(...CubaseExport.guides(analysis,t.name,vocal?'분리 보컬':'중앙 강조 신호 (반주 포함)'));
      analysis.vocalSeparated=!!vocal;
      const style=$('daw-band').value;
      const band=CubaseExport.arrangementFiles(analysis,style);
      entries.push(...band);
      if(full){
        if(!band.length)throw Error('코드를 찾지 못했습니다. 다른 곡으로 시도하세요.');
        const parts=CubaseExport.arrange(analysis,style);
        const offset=vocal?ProAudio.lag(mix,lead):null;
        job={source:t,id:t.id,title:t.name,parts,style,bpm:analysis.bpm,seconds:analysis.seconds,voice:vocal,offset,
          midi:entries.filter(e=>!e.name.startsWith('audio/'))};
        pending=null;retry.hidden=true;
        deliver(t,job.midi,'MIDI 준비 완료');
        window.proMixer?.offer(t.name,files,parts,analysis.seconds,analysis.bpm);
      }else{
      const summary=(band.length?'새 반주 '+(band.length-2)+'트랙 · ':'')+analysis.bpm+' BPM · 코드 구간 '+analysis.changes.length+'개 · WAV '+files.length+'개';
      say('ZIP 묶는 중…');
      if(files.reduce((s,f)=>s+f.data.size,0)<510*1024*1024){
        const data=await StudioTracks.zipStore(entries);signal.throwIfAborted();entries.unshift({name:'Cubase.zip',data});
      }
      pending=null;retry.hidden=true;
      deliver(t,entries,summary);
      const parts=band.length?CubaseExport.arrange(analysis,style):[];
      window.proMixer?.offer(t.name,files,parts,analysis.seconds,analysis.bpm);
      say('완료 · 새 작업이나 새로고침 전에 저장하세요. 510MB 이상은 개별 저장만 지원합니다.');
      }
    }catch(e){
      if(!files.length||signal.aborted)throw e;
      pending=null;retry.hidden=true;
      deliver(t,entries,'부분 완료');window.proMixer?.offer(t.name,files,[],buf.duration);say('개별 파일을 먼저 저장하세요. '+e.message);return;
    }
    if(job)await produce(job,signal);
  });}
})();

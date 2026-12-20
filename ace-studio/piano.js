'use strict';
const StudioPiano=(()=>{
  const voices={piano:[0,'피아노'],epiano:[4,'전자피아노'],guitar:[25,'어쿠스틱 기타'],eguitar:[27,'일렉기타'],bass:[32,'베이스'],strings:[48,'스트링'],wind:[66,'색소폰'],flute:[73,'플루트'],accordion:[21,'아코디언'],percussion:[12,'마림바'],drums:[0,'드럼']};
  const clamp=(n,l,h)=>Math.max(l,Math.min(n,h));
  function voice(p){
    const n=p.program||0;
    if(p.channel===9)return 'drums';
    if(n>=32&&n<40)return 'bass';
    if(n>=40&&n<56)return 'strings';
    if(n>=24&&n<=31)return n<26?'guitar':'eguitar';
    return Object.keys(voices).find(k=>voices[k][0]===n)||'piano';
  }
  function read(bytes){
    const fail=()=>{throw Error('표준 MIDI 형식 0 또는 1 파일을 확인하세요.');};
    if(bytes.length>4194304)fail();
    let i=0,end=bytes.length;
    const byte=()=>{if(i>=end)fail();return bytes[i++];};
    const u16=()=>byte()*256+byte(),u32=()=>u16()*65536+u16();
    function vlq(){
      let v=0;
      for(let n=0;n<4;n++){const b=byte();v=v*128+(b&127);if(b<128)return v;}
      fail();
    }
    if(u32()!==0x4d546864||u32()!==6)fail();
    const format=u16(),count=u16(),ppq=u16();
    if(format>1||count<1||count>128||(!format&&count!==1)||!ppq||ppq>32767)fail();
    const tempos=[{t:0,us:500000}],parts=[];
    let last=0,total=0;
    for(let track=0;track<count;track++){
      end=bytes.length;
      if(u32()!==0x4d54726b)fail();
      const size=u32();end=i+size;if(end>bytes.length)fail();
      let t=0,running=0,title='';
      const channels=new Map(),held=new Map();
      while(i<end){
        t+=vlq();let status=byte();
        if(status<128){if(!running)fail();i--;status=running;}
        running=status<240?status:0;
        if(status===255||status===240||status===247){
          const type=status===255?byte():-1,n=vlq();
          if(i+n>end)fail();
          if(type===81&&n===3){
            const us=byte()*65536+u16();if(!us||tempos.length>5000)fail();tempos.push({t,us});
          }else{
            if(type===3&&n<=256)title=new TextDecoder().decode(bytes.subarray(i,i+n)).replace(/[\x00-\x1f]/g,'').trim();
            i+=n;
          }
          continue;
        }
        if(status>=240)fail();
        const ch=status&15,kind=status>>4,a=byte(),b=kind===12||kind===13?0:byte();
        if(a>127||b>127)fail();
        if(!channels.has(ch))channels.set(ch,{channel:ch,program:0,volume:96,reverb:12,pan:64,notes:[]});
        const p=channels.get(ch),key=128*ch+a;
        if(kind===12&&!p.notes.length)p.program=a;
        if(kind===11&&[7,10,91].includes(a)&&!p.notes.length)p[({7:'volume',10:'pan',91:'reverb'})[a]]=b;
        if(kind===9&&b){
          if(++total>20000)throw Error('음표는 최대 20,000개입니다.');
          if(!held.has(key))held.set(key,[]);
          held.get(key).push({on:t,pitch:a,velocity:b});
        }else if((kind===8||kind===9)&&held.get(key)?.length){
          const n=held.get(key).shift();if(t>n.on)p.notes.push({...n,off:t});
        }
      }
      last=Math.max(last,t);
      for(const p of channels.values())if(p.notes.length){
        p.name=title||voices[voice(p)][1];p.inst=voice(p);parts.push(p);
      }
    }
    if(!parts.length||parts.length>8)throw Error('음표가 있는 파트 1~8개를 지원합니다. MIDI 채널도 따로 셉니다.');
    tempos.sort((x,y)=>x.t-y.t);
    const timed=[];
    for(const p of parts)for(const n of p.notes)for(const k of ['on','off'])timed.push({n,k,t:n[k]});
    const meta={};timed.push({n:meta,k:'seconds',t:last});timed.sort((x,y)=>x.t-y.t);
    let j=0,us=500000,prev=0,seconds=0;
    for(const event of timed){
      while(j<tempos.length&&tempos[j].t<=event.t){
        const now=tempos[j++];seconds+=(now.t-prev)*us/ppq/1e6;prev=now.t;us=now.us;
      }
      event.n[event.k]=seconds+(event.t-prev)*us/ppq/1e6;
    }
    if(meta.seconds>360.05)throw Error('6분 이내의 MIDI를 선택하세요.');
    const bpm=60000000/tempos.filter(e=>!e.t).at(-1).us;
    if(bpm<29.99||bpm>300.01)throw Error('첫 템포는 30~300 BPM을 지원합니다.');
    return {parts,bpm,seconds:meta.seconds,variable:tempos.some(e=>e.t&&e.us!==Math.round(60000000/bpm))};
  }
  function output(song){
    const parts=song.parts.filter(p=>p.notes.length).map((p,i)=>({...p,channel:p.inst==='drums'?9:i,program:voices[p.inst][0]}));
    if(!parts.length)throw Error('먼저 음표를 추가하세요.');
    let seconds=song.seconds;
    for(const p of parts)for(const n of p.notes)seconds=Math.max(seconds,n.off);
    return {parts,bpm:song.bpm,seconds};
  }
  function quantize(notes,unit){
    return notes.map(n=>{
      const on=clamp(Math.round(n.on/unit)*unit,0,360-.01);
      return {...n,on,off:Math.min(360,on+n.off-n.on)};
    });
  }
  function mount({apply,busy}){
    const el=id=>document.getElementById('pr-'+id),canvas=el('canvas'),g=canvas.getContext('2d');
    const say=s=>el('msg').textContent=s;
    const h=18,key=60,px=72,beats=16;
    let song,offer,index=0,selected=-1,page=0,drag=null,undo=[],redo=[],dirty=false;
    const part=()=>song.parts[index],beat=()=>60/song.bpm,unit=()=>beat()*Number(el('grid').value);
    const start=()=>page*beats*beat(),snap=t=>clamp(Math.round(t/unit())*unit(),0,359.99);
    const y=p=>(127-p)*h,x=t=>key+(t-start())*px/beat();
    const pitchName=p=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][p%12]+(Math.floor(p/12)-1);
    function draw(){
      const p=part(),n=p.notes[selected];
      el('voice').value=p.inst;el('track').value=String(index);
      el('prev').disabled=!page;el('next').disabled=start()+beats*beat()>=360;
      el('range').textContent=(page*4+1)+' – '+(page*4+4)+'마디 · '+start().toFixed(2)+'초 · '+Number(song.bpm.toFixed(2))+' BPM';
      el('undo').disabled=!undo.length;el('redo').disabled=!redo.length;el('delete').disabled=!n;
      el('selection').textContent=n?pitchName(n.pitch)+' · '+n.on.toFixed(3)+'초':'선택 없음';
      if(n){el('velocity').value=n.velocity;el('length').value=Number(((n.off-n.on)/beat()).toFixed(3));}
      g.font='12px system-ui';g.textBaseline='middle';
      for(let k=0;k<128;k++){
        const black=[1,3,6,8,10].includes(k%12);
        g.fillStyle=black?'#111925':'#1c2939';g.fillRect(0,y(k),canvas.width,h);
        g.fillStyle=black?'#283549':'#dae4ef';g.fillRect(0,y(k),key-1,h-1);
        g.fillStyle=black?'#fff':'#111827';g.fillText(pitchName(k),8,y(k)+9);
      }
      for(let i=0;i<beats;i+=Number(el('grid').value)){
        g.fillStyle=i%4===0?'#68829d':i%1===0?'#40556d':'#29374a';g.fillRect(key+i*px,0,1,canvas.height);
      }
      g.save();g.beginPath();g.rect(key,0,canvas.width-key,canvas.height);g.clip();
      p.notes.forEach((a,i)=>{
        if(a.off<=start()||a.on>=start()+beats*beat())return;
        const w=Math.max(4,x(a.off)-x(a.on)-1);
        g.fillStyle=i===selected?'#ffcc78':'rgba(103,231,203,'+(.42+a.velocity/220)+')';
        g.fillRect(x(a.on),y(a.pitch)+1,w,h-2);
        g.fillStyle='#0f3b46';g.fillRect(x(a.on)+w-3,y(a.pitch)+4,2,10);
      });g.restore();
    }
    function focus(){
      const first=part().notes.reduce((a,n)=>!a||n.on<a.on?n:a,null);
      page=first?Math.floor(first.on/beat()/beats):0;
      el('view').scrollTop=y(first?.pitch??60)-126;el('view').scrollLeft=0;
    }
    function load(data,title){
      if(dirty&&!confirm('저장하지 않은 MIDI 편집을 닫을까요?'))return false;
      song=structuredClone(data);song.title=title;
      index=0;selected=-1;undo=[];redo=[];dirty=false;drag=null;
      el('track').replaceChildren();
      song.parts.forEach((p,i)=>{p.inst??=voice(p);el('track').add(new Option((i+1)+' · '+p.name,String(i)));});
      el('edit').hidden=false;el('title').textContent=title;
      focus();draw();say(data.variable?'템포 변화는 음표 시각에 반영했습니다. 저장은 첫 BPM으로 고정됩니다.':'빈칸을 클릭해 음표를 추가하세요.');
    }
    function remember(){
      undo.push({index,p:structuredClone(part()),page});if(undo.length>20)undo.shift();
      redo=[];dirty=true;say('변경 내용을 들으려면 믹서에 적용하세요.');
    }
    function restore(from,to){
      if(!from.length)return;
      const s=from.pop();index=s.index;to.push({index,p:part(),page});
      song.parts[index]=s.p;selected=-1;page=s.page;dirty=true;draw();
    }
    el('undo').onclick=()=>restore(undo,redo);el('redo').onclick=()=>restore(redo,undo);
    el('new').onclick=()=>load({seconds:0,bpm:clamp(el('bpm').valueAsNumber||70,30,300),parts:[{name:'Melody',channel:0,notes:[],volume:96,pan:64,reverb:12}]},'새 멜로디');
    el('band').onclick=()=>load(offer,offer.title);
    el('open').onclick=()=>el('file').click();
    el('file').onchange=async()=>{
      const f=el('file').files[0];el('file').value='';if(!f)return;
      try{
        if(f.size>4194304)throw Error('4MB 이하 MIDI를 선택하세요.');
        load(read(new Uint8Array(await f.arrayBuffer())),f.name.replace(/\.midi?$/i,''));
      }catch(e){say(e.message);}
    };
    for(const [k,v] of Object.entries(voices))el('voice').add(new Option(v[1],k));
    el('voice').onchange=()=>{remember();part().inst=el('voice').value;draw();};
    el('track').onchange=()=>{index=Number(el('track').value);selected=-1;focus();draw();};
    for(const [k,d] of [['prev',-1],['next',1]])el(k).onclick=()=>{page+=d;selected=-1;el('view').scrollLeft=0;draw();};
    el('grid').onchange=draw;
    const length=()=>clamp(el('length').valueAsNumber||1,.01,420)*beat();
    const velocity=()=>clamp(Math.round(el('velocity').valueAsNumber||80),1,127);
    for(const id of ['length','velocity'])el(id).onchange=()=>{
      const n=part().notes[selected];if(!n)return;
      remember();if(id==='length')n.off=Math.min(360,n.on+length());else n.velocity=velocity();draw();
    };
    el('delete').onclick=()=>{if(selected<0)return;remember();part().notes.splice(selected,1);selected=-1;draw();};
    el('align').onclick=()=>{remember();part().notes=quantize(part().notes,unit());draw();};
    function point(e){
      const box=canvas.getBoundingClientRect();
      return {t:start()+((e.clientX-box.left)*canvas.width/box.width-key)/px*beat(),p:clamp(127-Math.floor((e.clientY-box.top)*canvas.height/box.height/h),0,127)};
    }
    canvas.onpointerdown=e=>{
      if(busy()||drag||e.button!==0)return;
      const {t,p}=point(e);if(t<start()||t>=360)return;
      const notes=part().notes;
      selected=notes.findLastIndex(n=>n.pitch===p&&n.on<=t&&t<Math.max(n.off,n.on+4*beat()/px));
      if(selected<0){
        if(song.parts.reduce((s,p)=>s+p.notes.length,0)>=20000)return say('음표는 최대 20,000개입니다.');
        remember();const on=snap(t);
        selected=notes.push({on,off:Math.min(360,on+length()),pitch:p,velocity:velocity()})-1;draw();return;
      }
      const n=notes[selected];
      drag={id:e.pointerId,t,p,n:{...n},resize:x(n.off)-x(t)<=Math.min(8,(x(n.off)-x(n.on))*.35),saved:false};
      canvas.setPointerCapture(e.pointerId);draw();
    };
    canvas.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId||busy()||selected<0)return;
      const {t,p}=point(e),n=part().notes[selected],base=drag.n;
      if(!drag.saved){if(Math.abs(t-drag.t)<.035*beat()&&p===drag.p)return;remember();drag.saved=true;}
      if(drag.resize)n.off=Math.min(360,Math.max(n.on+.005,Math.round(t/unit())*unit()));
      else{
        const d=base.off-base.on;n.on=Math.min(snap(base.on+t-drag.t),Math.max(0,360-d));
        n.off=n.on+d;n.pitch=p;
      }
      draw();
    };
    canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
    el('save').onclick=()=>{
      try{
        const s=output(song),a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([CubaseExport.midi(s.bpm,s.parts,s.seconds)],{type:'audio/midi'}));
        a.download=song.title.replace(/[^가-힣a-zA-Z0-9_-]/g,'_')+'_Edit.mid';
        document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
        dirty=false;say('MIDI 다운로드를 요청했습니다. 다운로드 목록을 확인하세요.');
      }catch(e){say(e.message);}
    };
    el('apply').onclick=async()=>{
      try{await apply(output(song),song.title,el('mix').value,say);}catch(e){say(e.message);}
    };
    el('panel').hidden=false;
    if(typeof Production!=='undefined'){
      const act=fn=>()=>{try{fn();}catch(e){say(e.message);}};
      el('xml').onclick=act(()=>{
        const s=Production.score(song,index);
        Production.download(new Blob([Score.toMusicXML(s)],{type:'application/xml'}),s.title+'.musicxml');
      });
      el('print').onclick=act(()=>Production.printSheet(Production.score(song,index)));
      const compose=async kind=>{
        const first=el('first').valueAsNumber,last=el('last').valueAsNumber,style=el('genre').value;
        const initial=song,current=index,source=part(),state=JSON.stringify(source);
        if(kind==='chords'&&song.parts.length>1&&!confirm('선택 멜로디를 유지하고 다른 MIDI 파트를 새 반주로 교체합니다. 계속할까요?'))return;
        try{
          el('rewrite').disabled=el('arrange').disabled=true;
          let values;
          if(el('ai').checked){
            say('내 PC에서 마디별 음악을 설계하고 있습니다…');
            values=await Production.plan(song,index,style,kind,first,last);
          }
          if(song!==initial||index!==current||JSON.stringify(part())!==state)throw Error('편집 내용이 변경되어 결과를 적용하지 않았습니다.');
          if(kind==='variation'){
            const notes=Production.rewrite(song,index,first,last,values);
            remember();part().notes=notes;selected=-1;page=Math.floor((first-1)/4);draw();
            say('선택 마디를 변주했습니다. 실행 취소로 복구할 수 있습니다.');
          }else{
            const result=Production.backing(song,index,style,values);
            if(load(result,song.title+' 편곡')!==false){dirty=true;say('첫 파트가 원래 멜로디입니다. 믹서에 적용한 뒤 들어보세요.');}
          }
        }catch(e){say(e.message);}
        finally{el('rewrite').disabled=el('arrange').disabled=false;}
      };
      el('rewrite').onclick=()=>compose('variation');
      el('arrange').onclick=()=>compose('chords');
    }
    return {load,offer(title,parts,seconds,bpm,vocal){
      offer={title,parts,seconds,bpm};el('band').disabled=!parts.length;
      el('vocal').disabled=!vocal;if(!vocal&&el('mix').value==='vocal')el('mix').value='keep';
    }};
  }
  return {mount,read,output,quantize,voice};
})();
if(typeof module!=='undefined')module.exports=StudioPiano;

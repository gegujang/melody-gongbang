'use strict';
const StudioTimeline=(()=>{
  const rate=44100,limit=Math.floor(360.2*rate);
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const bytes=a=>a.length*a.numberOfChannels*4;
  function buffer(n,c){
    if(!Number.isInteger(n)||n<1||n>limit)throw Error('편집 후 트랙 길이는 0초 초과, 6분 이내여야 합니다.');
    return new AudioBuffer({length:n,sampleRate:rate,numberOfChannels:c});
  }
  function editor(){
    let past=[],future=[],clip=null,weight=0;
    function apply(row,a,b,op){
      const src=row.audio,n=src.length,lead=row.lead||0;
      if(![a,b].every(Number.isInteger)||a<0||b<a||(op!=='move'&&b>n))throw Error('트랙 안에서 구간을 선택하세요.');
      if(op!=='move'&&op!=='paste'&&(b<=a||a<lead))throw Error('소리가 있는 파형 위에서 구간을 드래그하세요.');
      if(op==='paste'&&!clip)throw Error('먼저 구간을 복사하거나 잘라내세요.');
      if(op==='cut'&&b-a===n-lead)throw Error('전체 트랙은 믹서의 제거 버튼을 사용하세요.');
      const channels=src.numberOfChannels;
      let next,shift=lead;
      if(op==='copy'||op==='cut'){
        const temp=buffer(b-a,channels);
        for(let c=0;c<channels;c++)temp.copyToChannel(src.getChannelData(c).subarray(a,b),c);
        clip=temp;
        if(op==='copy')return false;
      }
      if(op==='move'){
        if(a===lead)return false;
        shift=a;next=buffer(n-lead+a,channels);
      }else if(op==='paste'){
        shift=Math.min(a,lead);next=buffer(n+clip.length,Math.max(channels,clip.numberOfChannels));
      }else if(op==='cut')next=buffer(n-(b-a),channels);
      else if(op==='in'||op==='out'){
        if(b-a<2)throw Error('페이드 구간을 더 길게 선택하세요.');
        next=buffer(n,channels);
      }else throw Error('지원하지 않는 편집입니다.');
      for(let c=0;c<next.numberOfChannels;c++){
        const x=src.getChannelData(Math.min(c,channels-1)),y=next.getChannelData(c);
        if(op==='move')y.set(x.subarray(lead),a);
        else if(op==='cut'){y.set(x.subarray(0,a));y.set(x.subarray(b),a);}
        else if(op==='paste'){
          y.set(x.subarray(0,a));y.set(clip.getChannelData(Math.min(c,clip.numberOfChannels-1)),a);y.set(x.subarray(a),a+clip.length);
        }else{
          y.set(x);
          for(let i=a;i<b;i++)y[i]*=op==='in'?(i-a)/(b-a-1):(b-1-i)/(b-a-1);
        }
      }
      future=[];
      past.push({row,before:{audio:src,lead},after:{audio:next,lead:shift}});
      weight=past.reduce((s,h)=>s+bytes(h.before.audio),0);
      while(past.length>20||weight>384*1024**2)weight-=bytes(past.shift().before.audio);
      Object.assign(row,past.at(-1).after);
      return true;
    }
    function restore(redo){
      const step=(redo?future:past).pop();
      if(!step)return;
      Object.assign(step.row,redo?step.after:step.before);
      (redo?past:future).push(step);return step.row;
    }
    return {apply,restore,get undo(){return !!past.length;},get redo(){return !!future.length;},get copied(){return clip?.length||0;}};
  }
  function mount({get,seek,stop,change,locked,onLevel=change}){
    const el=id=>document.getElementById('tl-'+id),board=el('board'),cursor=el('cursor'),mark=el('selection');
    const sec=x=>(x/rate).toFixed(3);
    let ed=editor(),active=0,a=0,b=0,span=1,drag=null,lanes=[],time=0;
    const pct=x=>100*x/span+'%';
    const note=s=>el('status').textContent=s;
    const row=()=>get()[active];
    const viewport=el('scroll');
    function update(t){
      time=t;
      const progress=clamp(t*rate/span,0,1);
      // Use the actual scroll range, including browser rounding at fractional zoom.
      const width=viewport.clientWidth,total=viewport.scrollWidth;
      if(width>0&&total>=width){
        const x=Math.min(total-2,Math.max(0,progress*total));
        cursor.style.left=x+'px';
        if(!drag&&lanes.length&&total>width){
          const target=clamp(Math.round(x-width/2),0,total-width);
          if(Math.abs(viewport.scrollLeft-target)>=.5)viewport.scrollLeft=target;
        }
      }else cursor.style.left='min('+progress*100+'%, calc(100% - 2px))';
    }
    if(typeof ResizeObserver!=='undefined'){
      new ResizeObserver(()=>update(time)).observe(viewport);
    }
    function syncLevel(){
      if(!row())return;
      el('level').value=row().level;el('db').textContent=row().level+' dB';
    }
    el('level').oninput=()=>{
      if(!row()||locked()){syncLevel();return;}
      row().level=Number(el('level').value);syncLevel();onLevel(row());
    };
    function position(x){el('position').textContent='시작 '+sec(x)+'초';}
    function selection(){
      syncLevel();
      if(!row())return;
      lanes.forEach((l,i)=>l.classList.toggle('chosen',i===active));
      lanes[active].append(mark);
      mark.style.left=pct(a);mark.style.width=pct(b-a);
      el('from').value=sec(a);el('to').value=sec(b);el('at').value=sec(row().lead||0);
      position(row().lead||0);el('track').value=String(active);
      el('undo').disabled=!ed.undo;el('redo').disabled=!ed.redo;el('paste').disabled=!ed.copied;
    }
    function paint(canvas,audio,lead){
      const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height/2;
      g.fillStyle='#182f40';g.fillRect(0,0,w,2*h);
      g.fillStyle='#71dfc8';g.fillRect(0,h,w,1);
      for(let c=0;c<audio.numberOfChannels;c++){
        const x=audio.getChannelData(c).subarray(lead);
        for(let i=0;i<w;i++){
          let lo=0,hi=0;
          const end=Math.min(x.length,Math.ceil((i+1)*x.length/w));
          for(let j=Math.floor(i*x.length/w);j<end;j++){lo=Math.min(lo,x[j]);hi=Math.max(hi,x[j]);}
          g.fillRect(i,h-hi*h,1,Math.max(1,(hi-lo)*h));
        }
      }
    }
    const waves=new WeakMap();
    function render(){
      board.replaceChildren(cursor);lanes=[];el('track').replaceChildren();
      if(!get().length)return;
      span=Math.max(...get().map(r=>r.audio.length),1);
      const ruler=document.createElement('div');ruler.className='tl-ruler';board.append(ruler);
      for(let i=0;i<=5;i++){
        const label=document.createElement('span');label.textContent=(i*span/rate/5).toFixed(1)+'s';ruler.append(label);
      }
      get().forEach((r,i)=>{
        const label=(i+1)+' · '+r.name;
        el('track').add(new Option(label,String(i)));
        const lane=document.createElement('div'),wave=waves.get(r.audio)||document.createElement('canvas'),title=document.createElement('span');
        lane.className='tl-lane';title.textContent=label;
        const width=Math.min(8192,Math.round(1600*Number(el('zoom').value)));
        if(wave.width!==width){
          wave.width=width;wave.height=66;paint(wave,r.audio,r.lead||0);waves.set(r.audio,wave);
        }
        const lead=r.lead||0;
        wave.style.width=pct(r.audio.length-lead);wave.style.left=pct(lead);
        lane.append(wave,title);lanes.push(lane);board.append(lane);
        const frame=e=>Math.round((e.clientX-lane.getBoundingClientRect().left)/lane.getBoundingClientRect().width*span);
        lane.onpointerdown=e=>{
          if(locked()||e.button!==0||drag)return;
          e.preventDefault();active=i;
          const start=clamp(frame(e),0,r.audio.length);
          drag={start,id:e.pointerId,lane,move:el('move').checked,origin:frame(e),x:e.clientX};
          stop();lane.setPointerCapture(e.pointerId);
          a=b=drag.move?lead:start;
          if(!drag.move)seek(a/rate);
          selection();note(label);
        };
        // Continue dragging beyond the visible area even when the pointer stands still.
        let edgeFrame=0;
        const edge=()=>{
          edgeFrame=0;
          if(drag?.lane!==lane||!drag.event)return;
          const box=viewport.getBoundingClientRect(),x=drag.event.clientX;
          const delta=x<box.left+26?-12:x>box.right-26?12:0;
          const before=viewport.scrollLeft;
          if(!delta)return;
          viewport.scrollLeft+=delta;
          if(viewport.scrollLeft!==before)lane.onpointermove(drag.event);
        };
        lane.onpointermove=e=>{
          if(drag?.lane!==lane||drag.id!==e.pointerId)return;
          drag.event=e;
          if(!edgeFrame&&typeof requestAnimationFrame==='function'&&viewport.getBoundingClientRect)edgeFrame=requestAnimationFrame(edge);
          const f=frame(e);
          if(drag.move){
            const raw=lead+f-drag.origin;
            drag.target=clamp(raw,0,limit-r.audio.length+lead);
            wave.style.left=pct(drag.target);position(drag.target);
            note(raw<0?'0초보다 앞으로 옮길 수 없습니다. 다른 트랙을 오른쪽으로 옮겨 보세요.':
              raw>drag.target?'6분 길이 제한에 도달했습니다.':'시작 위치 '+sec(drag.target)+'초');
          }else{
            const end=clamp(f,0,r.audio.length);a=Math.min(end,drag.start);b=Math.max(end,drag.start);selection();
          }
        };
        lane.onpointerup=e=>{
          if(drag?.lane!==lane||drag.id!==e.pointerId)return;
          const d=drag;
          if(d.move&&Number.isFinite(e.clientX))lane.onpointermove(e);
          drag=null;wave.style.left=pct(lead);
          if(d.move){
            if(d.target!==undefined&&d.target!==lead)run('move',d.target);
            else selection();
          }else seek(a/rate);
        };
        lane.onlostpointercapture=lane.onpointercancel=()=>{if(drag?.lane===lane){wave.style.left=pct(lead);drag=null;selection();}};
      });
      selection();update(time);
    }
    function run(op,target){
      if(locked()||!row()||drag)return;
      try{
        stop();
        if(op==='undo'||op==='redo'){
          const r=ed.restore(op==='redo');if(!r)return;
          active=get().indexOf(r);a=b=r.lead||0;
        }else{
          const x=op==='move'?target:a;
          const edited=ed.apply(row(),x,op==='move'?x:b,op);
          if(!edited){selection();if(op==='copy')note(sec(ed.copied)+'초 복사됨 · 붙일 위치를 클릭하세요.');return;}
          if(op==='move')a=b=x;
          if(op==='cut'){if(a===row().audio.length)a=row().lead||0;b=a;}
          if(op==='paste')b=a+ed.copied;
        }
        seek(a/rate);change();render();note('편집 완료 · '+row().name+' · 작업을 보관하려면 프로젝트를 저장하세요.');
      }catch(e){note(e.message);selection();}
    }
    for(const op of ['copy','cut','paste','in','out','undo','redo'])el(op).onclick=()=>run(op);
    el('place').onclick=()=>run('move',Math.round(el('at').valueAsNumber*rate));
    el('track').onchange=()=>{active=Number(el('track').value);a=b=row().lead||0;selection();};
    for(const key of ['from','to'])el(key).onchange=()=>{
      const x=Math.round(el(key).valueAsNumber*rate);
      if(Number.isFinite(x)){
        const f=clamp(x,0,row().audio.length);
        if(key==='from'){a=f;b=Math.max(a,b);}else{b=f;a=Math.min(a,b);}
        stop();seek(a/rate);
      }
      selection();
    };
    function mode(){
      const moving=el('move').checked;
      board.classList.toggle('moving',moving);el('steps').hidden=!moving;
      note(moving?'좌우 이동 · 0초에서 시작하는 트랙은 오른쪽으로 먼저 옮기세요.':'파형을 드래그해 구간을 선택하세요.');
    }
    el('move').onchange=mode;
    for(const [id,dir] of [['earlier',-1],['later',1]])el(id).onclick=()=>{
      if(!row()||!el('move').checked)return;
      const lead=row().lead||0,x=clamp(lead+dir*rate/10,0,limit-row().audio.length+lead);
      if(x===lead){note(dir<0?'이미 0초에서 시작합니다.':'6분 길이 제한에 도달했습니다.');return;}
      run('move',x);
    };
    function setZoom(){
      const zoom=Number(el('zoom').value)||4;
      board.style.width=zoom*100+'%';
      render();
      const delay=Math.ceil(span/rate/(2*zoom));
      el('follow').textContent=(zoom>1?'자동 따라가기 · '+delay+'초부터 파형 이동':'전체 보기 · 확대하면 자동 이동');
    }
    el('zoom').onchange=setZoom;
    return {update,syncLevel,reset(){ed=editor();active=a=b=0;drag=null;mode();setZoom();}};
  }
  return {mount,editor};
})();
if(typeof module!=='undefined')module.exports=StudioTimeline;

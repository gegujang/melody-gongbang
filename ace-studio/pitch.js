// Local fallback for machines without FFmpeg Rubber Band. Interleaved stereo at 48 kHz.
// Time compression by stereo-linked waveform similarity overlap-add, then resampling.
function lowerPCM(x,steps){
  if(![-2,-3,-4,-5].includes(steps)||x.length%2||x.length<9600)throw Error('음원 길이 또는 조절값 오류');
  const ratio=2**(steps/12),frames=x.length/2,hop=1440,search=600;
  const y=new Float32Array(2*(Math.ceil(frames*ratio)+hop*2));
  const mono=new Float32Array(frames);
  for(let i=0;i<frames;i++)mono[i]=x[i*2]+x[i*2+1];
  const fade=Float32Array.from({length:hop},(_,i)=>.5-.5*Math.cos(Math.PI*i/hop));
  y.set(x.subarray(0,hop*4));
  let prev=0;
  for(let t=hop;t<frames*ratio;t+=hop){
    const nominal=Math.round(t/ratio),lo=Math.max(0,nominal-search),hi=Math.min(nominal+search,frames-hop*2);
    if(hi<lo){
      // Continue from the last aligned block so the tail cannot repeat.
      const tail=prev+hop;
      if(tail<frames)y.set(x.subarray(2*tail,2*Math.min(frames,tail+hop*2)),2*t);
      break;
    }
    let best=lo,score=-Infinity;
    function scan(a,b,step,stride){
      for(let j=a;j<=b;j+=step){
        let dot=0,power=1e-12;
        for(let k=0;k<hop;k+=stride){
          const u=mono[prev+hop+k],v=mono[j+k];
          dot+=u*v;power+=u*u+v*v;
        }
        const match=2*dot/power-.035*Math.abs(j-nominal)/search;
        if(match>score){best=j;score=match;}
      }
    }
    scan(lo,hi,6,10);score=-Infinity;
    scan(Math.max(lo,best-6),Math.min(hi,best+6),1,3);
    for(let k=0;k<hop;k++){
      const a=2*(t+k),b=2*(best+k);
      for(let c=0;c<2;c++)y[a+c]+=(x[b+c]-y[a+c])*fade[k];
    }
    y.set(x.subarray(2*(best+hop),2*(best+2*hop)),2*(t+hop));
    prev=best;
  }
  for(let i=0;i<frames;i++){
    const p=i*ratio,j=Math.floor(p),f=p-j;
    for(let c=0;c<2;c++){
      const k=2*j+c;
      x[i*2+c]=y[k]*(1-f)+y[k+2]*f;
    }
  }
  return x;
}
function pcmWav(data){
  const out=new ArrayBuffer(44+data.length*2),v=new DataView(out);
  function tag(i,s){for(const c of s)v.setUint8(i++,c.charCodeAt(0));}
  tag(0,'RIFF');v.setUint32(4,out.byteLength-8,true);tag(8,'WAVEfmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);
  v.setUint32(24,48000,true);v.setUint32(28,192000,true);v.setUint16(32,4,true);v.setUint16(34,16,true);
  tag(36,'data');v.setUint32(40,data.length*2,true);
  let peak=0;
  for(let i=0;i<data.length;i++)peak=Math.max(peak,Math.abs(data[i]));
  if(!Number.isFinite(peak))throw Error('유효하지 않은 오디오');
  const scale=32767*.89/Math.max(.89,peak);
  for(let i=0;i<data.length;i++)v.setInt16(44+i*2,Math.round(data[i]*scale),true);
  return out;
}
if(typeof module!=='undefined')module.exports={lowerPCM,pcmWav};
else self.onmessage=async({data:{samples,steps,local}})=>{
  try{
    let result,engine='브라우저';
    if(local){
      try{
        const r=await fetch('/pitch',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Melody-Step':String(steps)},body:samples,redirect:'error',signal:AbortSignal.timeout(240000)});
        if(r.ok){
          const buffer=await r.arrayBuffer();
          if(buffer.byteLength===samples.byteLength){result=new Float32Array(buffer);engine='Rubber Band';}
        }
      }catch{}
    }
    const wav=pcmWav(result||lowerPCM(samples,steps));
    self.postMessage({wav,engine},[wav]);
  }catch(e){self.postMessage({error:e.message});}
};

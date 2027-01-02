/* Independent browser adapter for HT-Demucs 6-stem ONNX.
 * Model format and stem order: https://huggingface.co/StemSplitio/htdemucs-6s-onnx
 * Original Demucs: Meta Platforms, Inc. and affiliates (MIT code license).
 * ONNX export: StemSplitio (model card MIT). No audio leaves this worker.
 */
'use strict';
const MODEL_URL='https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx';
const MODEL_HASH='7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869';
const CACHE='melody-gongbang-models-v1',SR=44100,SEG=343980,RAMP=Math.floor(SEG/4),STRIDE=SEG-RAMP;
const LABELS=['Drums','Bass','Other','Vocals','Guitar','Piano'];
const MAX=SR*360,ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
async function valid(bytes){
  if(bytes.byteLength<130000000||bytes.byteLength>145000000)return false;
  const d=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('')===MODEL_HASH;
}
async function getModel(progress){
  let cache=null;try{cache=await caches.open(CACHE);}catch{}
  if(cache)try{const hit=await cache.match(MODEL_URL);if(hit){const b=await hit.arrayBuffer();if(await valid(b)){progress('저장된 6스템 모델 사용',1);return b;}await cache.delete(MODEL_URL);}}catch{}
  let reason='';
  for(let trial=0;trial<2;trial++){
    try{
      const r=await fetch(MODEL_URL,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer'});
      if(!r.ok||!r.body)throw Error('HTTP '+r.status);
      const reader=r.body.getReader(),parts=[];let got=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;got+=value.length;if(got>145000000)throw Error('모델 크기 초과');parts.push(value);progress('6스템 모델 받는 중 · '+Math.round(got/1e6)+'MB',Math.min(.99,got/136e6));}}
      catch(e){try{await reader.cancel();}catch{}throw e;}
      const data=new Uint8Array(got);let pos=0;for(const part of parts){data.set(part,pos);pos+=part.length;}
      if(!await valid(data.buffer))throw Error('모델 SHA-256 불일치');
      if(cache)try{await cache.put(MODEL_URL,new Response(data));}catch{}
      return data.buffer;
    }catch(e){reason=e.message;}
  }
  throw Error('6스템 모델 내려받기 실패 ('+reason+') · 직접 등록 메뉴를 이용하세요.');
}
// Keep this separate from ORT so regression tests can exercise overlap, row
// assignment, stereo and exact length with a deterministic inference stub.
function wavHeader(n){
  const h=new DataView(new ArrayBuffer(44));
  h.setUint32(0,0x52494646);h.setUint32(4,36+4*n,true);h.setUint32(8,0x57415645);
  h.setUint32(12,0x666d7420);h.setUint32(16,16,true);h.setUint16(20,1,true);h.setUint16(22,2,true);
  h.setUint32(24,SR,true);h.setUint32(28,SR*4,true);h.setUint16(32,4,true);h.setUint16(34,16,true);
  h.setUint32(36,0x64617461);h.setUint32(40,4*n,true);return h.buffer;
}
async function chunked(L,R,infer,progress,wav=false){
  if(!(L instanceof Float32Array)||!(R instanceof Float32Array)||!L.length||L.length!==R.length||L.length>MAX)throw Error('6스템 분리는 6분 이하의 44.1kHz 음원을 지원합니다.');
  const n=L.length, capacity=Math.min(n,SEG);
  const rows=LABELS.map(label=>({label,L:new Float32Array(capacity),R:new Float32Array(capacity),
    parts:wav?[wavHeader(n)]:[],out:!wav?[new Float32Array(n),new Float32Array(n)]:null}));
  const weights=new Float32Array(capacity);
  const count=1+Math.max(0,Math.ceil((n-SEG)/STRIDE)),input=new Float32Array(SEG*2);
  for(let i=0;i<count;i++){
    const start=i*STRIDE,len=Math.min(SEG,n-start);input.fill(0);input.set(L.subarray(start,start+len));input.set(R.subarray(start,start+len),SEG);
    const result=await infer(input);
    if(!result||result.dims?.join(',')!=='1,6,2,'+SEG||!(result.data instanceof Float32Array)||result.data.length!==12*SEG){result?.dispose?.();throw Error('6스템 모델 출력 구조 불일치');}
    try{
      for(let t=0;t<len;t++){
        const w=Math.min(i>0?(t+1)/RAMP:1,i<count-1?(SEG-t)/RAMP:1,1);
        weights[t]+=w;
        for(let k=0;k<6;k++){
          const a=result.data[(k*2)*SEG+t],b=result.data[(k*2+1)*SEG+t];
          if(!Number.isFinite(a)||!Number.isFinite(b))throw Error('6스템 모델 출력 오류');
          rows[k].L[t]+=a*w;rows[k].R[t]+=b*w;
        }
      }
    }finally{result.dispose?.();}
    progress((i+1)/count,i+1,count);
    // Flush only completed samples. The next window still needs the overlap.
    const flush=i===count-1?len:STRIDE;
    for(const row of rows){
      for(let t=0;t<flush;t++){row.L[t]/=weights[t];row.R[t]/=weights[t];}
      if(wav){
        const pcm=new DataView(new ArrayBuffer(flush*4));
        for(let t=0;t<flush;t++){
          pcm.setInt16(t*4,Math.max(-32768,Math.min(32767,Math.round(row.L[t]*32768))),true);
          pcm.setInt16(t*4+2,Math.max(-32768,Math.min(32767,Math.round(row.R[t]*32768))),true);
        }
        row.parts.push(new Blob([pcm]));
      }else{
        row.out[0].set(row.L.subarray(0,flush),start);row.out[1].set(row.R.subarray(0,flush),start);
      }
      for(const ch of [row.L,row.R])ch.copyWithin(0,flush,len).fill(0,len-flush);
    }
    weights.copyWithin(0,flush,len).fill(0,len-flush);
  }
  return rows.map(r=>wav?{label:r.label,blob:new Blob(r.parts,{type:'audio/wav'})}:{label:r.label,L:r.out[0],R:r.out[1]});
}
self.onmessage=async e=>{
  if(e.data.type!=='separate')return;
  let session=null,stage='모델 읽기';
  const safe=e.data.safe===true;
  let detail='';
  const originalError=console.error;
  console.error=(...args)=>{
    const line=args.filter(a=>typeof a==='string').join(' ').trim();
    if(line&&!/^Aborted\(\)/.test(line))detail=line.slice(0,300);
    originalError.apply(console,args);
  };
  try{
    const {L,R}=e.data;
    if(!(L instanceof Float32Array)||!(R instanceof Float32Array)||L.length!==R.length||!L.length||L.length>MAX)throw Error('6분 이하의 오디오를 선택하세요.');
    const progress=(text,fraction)=>self.postMessage({type:'progress',text,fraction});
    let bytes=await getModel((s,f)=>progress(s,.35*f));
    stage='실행 엔진 로딩';
    progress(safe?'6스템 호환 모드로 다시 시작 중':'6스템 실행 엔진 준비 중',.36);
    const ort=await import(ORT+(safe?'ort.wasm.min.mjs':'ort.min.mjs'));
    ort.env.wasm.wasmPaths=ORT;ort.env.wasm.proxy=false;ort.env.wasm.numThreads=!safe&&self.crossOriginIsolated?Math.min(4,navigator.hardwareConcurrency||2):1;
    stage='모델 초기화';
    progress(safe?'6스템 모델 초기화 중 (단일 스레드)':'6스템 모델 초기화 중 (CPU)',.38);
    session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],
      ...(safe?{graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false,executionMode:'sequential'}:{graphOptimizationLevel:'all'})});
    bytes=null;
    stage='출력 버퍼 준비';
    progress('모델 초기화 완료 · 6스템 출력 메모리 준비',.39);
    const rows=await chunked(L,R,async input=>{
      if(stage==='출력 버퍼 준비'){
        stage='첫 구간 분석';
        progress('첫 7.8초 구간 분석 중',.4);
      }
      const tensor=new ort.Tensor('float32',input,[1,2,SEG]);
      try{const out=await session.run({mix:tensor});return out.stems;}finally{tensor.dispose?.();}
    },(f,i,n)=>{stage='구간 분석';progress('6스템 분리 중 · '+i+'/'+n,.4+.6*f);},e.data.wav===true);
    const transfer=e.data.wav===true?[]:rows.flatMap(r=>[r.L.buffer,r.R.buffer]);self.postMessage({type:'done',rows},transfer);
  }catch(e){self.postMessage({type:'error',stage,retry:!safe&&['실행 엔진 로딩','모델 초기화','첫 구간 분석'].includes(stage),message:(e.message||String(e))+(detail?' · '+detail:'')});}
  finally{console.error=originalError;try{await session?.release();}catch{}}
};

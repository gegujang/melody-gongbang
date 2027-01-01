/* 멜로디공방 상용판 — 음원 분리 작업자 (Web Worker, module)
   UVR-MDX-NET-Voc_FT (Ultimate Vocal Remover, Anjok07·aufr33 훈련, MIT + 출처 표기)를
   ONNX Runtime Web(WebGPU, 안 되면 WASM)으로 이 기기 안에서 돌립니다.
   MDX-Net 아키텍처: Kuielab & Woosung Choi (MIT).
   입력/출력 [1,4,3072,256] = (L실수, L허수, R실수, R허수), n_fft 7680, hop 1024,
   Hann(periodic) center STFT, 첫 3개 빈 0, compensate 1.021.
   반주(MR) = 원곡 − 보컬. */
const ORT_VER = '1.23.2';
const ORT_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/ort.webgpu.min.mjs`;
const CACHE = 'melody-gongbang-models-v1';
const NFFT = 7680, HOP = 1024, DIMF = 3072, FRAMES = 256, SEG = HOP * (FRAMES - 1) + HOP; // 261120
const COMPENSATE = 1.021;
let ort = null, session = null, sessionKey = '', epUsed = '';
const post = (m, tr) => self.postMessage(m, tr || []);

// ---- FFT: Bluestein (7680) on radix-2 convolution
function fftPow2(re, im, invert) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const ang = (invert ? 2 : -2) * Math.PI / size, wr0 = Math.cos(ang), wi0 = Math.sin(ang), half = size >> 1;
    for (let s = 0; s < n; s += size) { let wr = 1, wi = 0;
      for (let k = 0; k < half; k++) { const a = s + k, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const nwr = wr * wr0 - wi * wi0; wi = wr * wi0 + wi * wr0; wr = nwr; } }
  }
  if (invert) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const CONV = 16384, chirpR = new Float64Array(NFFT), chirpI = new Float64Array(NFFT);
const bRe = new Float64Array(CONV), bIm = new Float64Array(CONV);
for (let i = 0; i < NFFT; i++) { const a = Math.PI * (i * i % (2 * NFFT)) / NFFT; chirpR[i] = Math.cos(a); chirpI[i] = -Math.sin(a); }
for (let i = 0; i < NFFT; i++) { const a = Math.PI * (i * i % (2 * NFFT)) / NFFT, c = Math.cos(a), s = Math.sin(a);
  bRe[i] = c; bIm[i] = s; if (i) { bRe[CONV - i] = c; bIm[CONV - i] = s; } }
fftPow2(bRe, bIm, false);
function fft7680(re, im) { // in place forward DFT length 7680
  const aRe = new Float64Array(CONV), aIm = new Float64Array(CONV);
  for (let i = 0; i < NFFT; i++) { aRe[i] = re[i] * chirpR[i] - im[i] * chirpI[i]; aIm[i] = re[i] * chirpI[i] + im[i] * chirpR[i]; }
  fftPow2(aRe, aIm, false);
  for (let i = 0; i < CONV; i++) { const xr = aRe[i] * bRe[i] - aIm[i] * bIm[i]; aIm[i] = aRe[i] * bIm[i] + aIm[i] * bRe[i]; aRe[i] = xr; }
  fftPow2(aRe, aIm, true);
  for (let i = 0; i < NFFT; i++) { const xr = aRe[i] * chirpR[i] - aIm[i] * chirpI[i]; im[i] = aRe[i] * chirpI[i] + aIm[i] * chirpR[i]; re[i] = xr; }
}
const win = new Float64Array(NFFT);
for (let i = 0; i < NFFT; i++) win[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / NFFT));
const reflect = (i, n) => { const p = 2 * (n - 1); if (n === 1) return 0; i = ((i % p) + p) % p; return i < n ? i : p - i; };
// segment [2][SEG] -> spec [4,DIMF,FRAMES]
function specForward(ch0, ch1, out) {
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT), chans = [ch0, ch1];
  for (let c = 0; c < 2; c++) for (let t = 0; t < FRAMES; t++) {
    const st = t * HOP - NFFT / 2;
    for (let i = 0; i < NFFT; i++) { re[i] = chans[c][reflect(st + i, SEG)] * win[i]; im[i] = 0; }
    fft7680(re, im);
    const pr = (2 * c) * DIMF * FRAMES, pi = (2 * c + 1) * DIMF * FRAMES;
    for (let f = 0; f < DIMF; f++) { const z = f < 3; out[pr + f * FRAMES + t] = z ? 0 : re[f]; out[pi + f * FRAMES + t] = z ? 0 : im[f]; }
  }
}
// spec [4,DIMF,FRAMES] -> waveform [2][SEG]
function specInverse(spec, dst0, dst1) {
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT), dsts = [dst0, dst1];
  const outLen = SEG + NFFT, env = new Float64Array(outLen);
  for (let t = 0; t < FRAMES; t++) for (let i = 0; i < NFFT; i++) env[t * HOP + i] += win[i] * win[i];
  for (let c = 0; c < 2; c++) {
    const out = new Float64Array(outLen), pr = (2 * c) * DIMF * FRAMES, pi = (2 * c + 1) * DIMF * FRAMES;
    for (let t = 0; t < FRAMES; t++) {
      re.fill(0); im.fill(0);
      for (let f = 0; f < DIMF; f++) { re[f] = spec[pr + f * FRAMES + t]; im[f] = spec[pi + f * FRAMES + t]; }
      for (let f = 1; f < NFFT / 2; f++) { re[NFFT - f] = re[f]; im[NFFT - f] = -im[f]; }
      im[0] = 0; im[NFFT / 2] = 0;
      for (let i = 0; i < NFFT; i++) im[i] = -im[i];
      fft7680(re, im);
      const o = t * HOP;
      for (let i = 0; i < NFFT; i++) out[o + i] += (re[i] / NFFT) * win[i];
    }
    const d = dsts[c];
    for (let i = 0; i < SEG; i++) { const e = env[NFFT / 2 + i]; d[i] = e > 1e-10 ? out[NFFT / 2 + i] / e : 0; }
  }
}
function transitionWeight(seg) {
  const w = new Float32Array(seg), h = Math.floor(seg / 2); let mx = 0;
  for (let i = 0; i < h; i++) w[i] = i + 1;
  for (let i = h; i < seg; i++) w[i] = seg - i;
  for (const v of w) mx = Math.max(mx, v); for (let i = 0; i < seg; i++) w[i] /= mx;
  return w;
}
// Same model published by its original author. Verify the bytes before use.
const MODEL_PRIMARY='https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx';
const MODEL_MIRROR='https://huggingface.co/Anjok/model-repo/resolve/main/UVR-MDX-NET-Voc_FT.onnx';
const MODEL_SHA256='534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111';
async function modelValid(buf) {
  if(buf.byteLength<60000000||buf.byteLength>75000000)return false;
  const hash=await crypto.subtle.digest('SHA-256',buf);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===MODEL_SHA256;
}
async function getModel(url, mb) {
  if(url!==MODEL_PRIMARY)throw Error('지원하지 않는 모델 주소입니다.');
  let cache=null;try{cache=await caches.open(CACHE);}catch{}
  if(cache)try{
    const hit=await cache.match(url);
    if(hit){const buf=await hit.arrayBuffer();if(await modelValid(buf)){post({type:'stage',stage:'cached'});return buf;}}
  }catch(e){post({type:'log',msg:'model cache read failed'});}
  let lastErr=null;
  for(const [i,source] of [MODEL_PRIMARY,MODEL_MIRROR].entries()){
    for(let attempt=0;attempt<2;attempt++){
      try{
        post({type:'log',msg:'model source '+(i+1)+' attempt '+(attempt+1)});
        const r=await fetch(source,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer'});
        if(!r.ok||!r.body)throw Error('HTTP '+r.status);
        const total=+r.headers.get('content-length')||mb*1e6;
        const reader=r.body.getReader(),parts=[];let got=0;
        const t0=performance.now();
        try{
          for(;;){const {done,value}=await reader.read();if(done)break;got+=value.length;
            if(got>75000000)throw Error('모델 크기 오류');parts.push(value);
            post({type:'download',loaded:got,total:Math.max(got,total),secs:(performance.now()-t0)/1000});
          }
        }catch(e){try{await reader.cancel();}catch{}throw e;}
        const buf=new Uint8Array(got);let o=0;for(const p of parts){buf.set(p,o);o+=p.length;}
        if(!await modelValid(buf.buffer))throw Error('모델 무결성 확인 실패');
        if(cache)try{await cache.put(url,new Response(buf,{headers:{'content-type':'application/octet-stream'}}));}catch{}
        return buf.buffer;
      }catch(e){lastErr=e;post({type:'log',msg:'model source failed: '+e.message});if(attempt===0)await new Promise(r=>setTimeout(r,1000));}
    }
  }
  throw Error('모델 내려받기 실패 ('+(lastErr?.message||'연결 오류')+'). 아래 모델 직접 등록을 이용하세요.');
}
async function initSession(url, mb, want) {
  const key = url + '|' + want;
  if (session && sessionKey === key) return;
  ort = ort || await import(ORT_URL);
  ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, navigator.hardwareConcurrency || 4)) : 1;
  const eps = want === 'wasm' ? ['wasm'] : ['webgpu'];
  if (want !== 'wasm' && !('gpu' in navigator)) throw Object.assign(new Error('no webgpu'), { noGpu: true });
  const buf = await getModel(url, mb);
  post({ type: 'stage', stage: 'session' });
  session = await ort.InferenceSession.create(buf, { executionProviders: eps, graphOptimizationLevel: 'all' });
  sessionKey = key; epUsed = eps[0];
}
async function separate(msg) {
  const { L, R, url, mb, ep, overlap } = msg;
  let tried = ep;
  try { await initSession(url, mb, ep); }
  catch (e) { if (ep === 'wasm') throw e;
    post({ type: 'log', msg: 'webgpu 실패 → wasm: ' + e.message }); tried = 'wasm'; session = null;
    await initSession(url, mb, 'wasm'); }
  post({ type: 'stage', stage: 'run', ep: epUsed, threads: ort.env.wasm.numThreads, coi: self.crossOriginIsolated });
  const total = L.length, stride = Math.max(1, Math.floor((1 - overlap) * SEG));
  const W = transitionWeight(SEG);
  const vL = new Float32Array(total), vR = new Float32Array(total), wt = new Float32Array(total);
  const offs = []; for (let o = 0; o < total; o += stride) offs.push(o);
  const spec = new Float32Array(4 * DIMF * FRAMES);
  const t0 = performance.now(); const inN = session.inputNames;
  for (let k = 0; k < offs.length; k++) {
    if (self.__cancel) throw new Error('취소됨');
    const off = offs[k], len = Math.min(total - off, SEG), d = SEG - len, st = off - (d >> 1);
    const c0 = new Float32Array(SEG), c1 = new Float32Array(SEG);
    const lo = Math.max(0, st), hi = Math.min(total, st + SEG), at = lo - st;
    for (let i = lo; i < hi; i++) { c0[at + i - lo] = L[i]; c1[at + i - lo] = R[i]; }
    specForward(c0, c1, spec);
    const feeds = {}; feeds[inN[0]] = new ort.Tensor('float32', spec, [1, 4, DIMF, FRAMES]);
    const out = await session.run(feeds);
    const t = out[session.outputNames[0]];
    if (!t || t.dims.length !== 4 || t.dims[0] !== 1 || t.dims[1] !== 4 || t.dims[2] !== DIMF || t.dims[3] !== FRAMES) {
      for (const x of Object.values(out)) { try { x.dispose && x.dispose(); } catch { } }
      throw new Error('AI 모델 출력 구조가 현재 음원 분리 방식과 맞지 않아요.');
    }
    if (k === 0 && epUsed === 'webgpu') {
      let bad = 0; for (let i = 0; i < t.data.length; i += 997) if (!Number.isFinite(t.data[i])) bad++;
      if (bad) { post({ type: 'log', msg: 'webgpu 출력 이상(NaN) → wasm 으로 다시' });
        for (const x of Object.values(out)) { try { x.dispose && x.dispose(); } catch { } }
        try { await session.release(); } catch { } session = null; sessionKey = '';
        await initSession(url, mb, 'wasm'); post({ type: 'stage', stage: 'run', ep: 'wasm' });
        return await separate({ ...msg, ep: 'wasm' }); }
    }
    const y0 = new Float32Array(SEG), y1 = new Float32Array(SEG);
    specInverse(t.data, y0, y1);
    for (const x of Object.values(out)) { try { x.dispose && x.dispose(); } catch { } }
    const tr = d >> 1;
    for (let i = 0; i < len; i++) { const w = W[i];
      vL[off + i] += y0[tr + i] * COMPENSATE * w; vR[off + i] += y1[tr + i] * COMPENSATE * w; wt[off + i] += w; }
    const el = (performance.now() - t0) / 1000;
    post({ type: 'progress', done: k + 1, total: offs.length, secs: el, eta: el / (k + 1) * (offs.length - k - 1) });
  }
  for (let i = 0; i < total; i++) { const w = wt[i] || 1; vL[i] /= w; vR[i] /= w; }
  return { vL, vR, ep: epUsed, tried, secs: (performance.now() - t0) / 1000, chunks: offs.length };
}
self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'cancel') { self.__cancel = true; return; }
  if (msg.type === 'separate') {
    self.__cancel = false;
    try { const r = await separate(msg); post({ type: 'done', ...r }, [r.vL.buffer, r.vR.buffer]); }
    catch (err) { post({ type: 'error', msg: err.message || String(err) }); }
  }
  if (msg.type === 'probe') {
    let gpu = false, info = '';
    try { if ('gpu' in navigator) { const a = await navigator.gpu.requestAdapter();
      if (a && a.info) info = (a.info.vendor || '') + ' ' + (a.info.architecture || '') + ' ' + (a.info.description || '');
      gpu = !!a && !a.isFallbackAdapter && !/swiftshader|llvmpipe|software/i.test(info); } } catch { }
    post({ type: 'probe', gpu, info, coi: self.crossOriginIsolated, cores: navigator.hardwareConcurrency || 0 });
  }
};

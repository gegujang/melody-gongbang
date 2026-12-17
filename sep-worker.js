/* 멜로디공방 — 음원 분리 작업자 (Web Worker, module)
   Demucs v4 htdemucs_ft "보컬 전문" 모델 (Meta, ONNX 변환: HRSadeghi/demucs-onnx)을
   ONNX Runtime Web(WebGPU, 안 되면 WASM)으로 이 기기 안에서 돌립니다.
   STFT/역STFT·겹쳐 잇기는 demucs apply_model(split=True)과 똑같이 여기(JS)에서 합니다.
   반주(MR) = 원곡 − 보컬 (합하면 원곡과 정확히 같음). */
const ORT_VER = '1.23.2';
const ORT_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/ort.webgpu.min.mjs`;
const CACHE = 'melody-gongbang-models-v1';
const SEG = 343980, NFFT = 4096, HOP = 1024, F = 2048, T = 336, PAD = 1536, VOC = 3;

let ort = null, session = null, sessionKey = '', epUsed = '';
const post = (m, tr) => self.postMessage(m, tr || []);

// ---------------- FFT (radix-2, size 4096)
const N = NFFT, LOG = 12;
const rev = new Uint16Array(N); for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < LOG; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = -Math.sin(2 * Math.PI * i / N); }
function fft(re, im) { // in place, forward (e^{-i})
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) {
      const a = s + k, b = a + half, wr = cosT[k * step], wi = sinT[k * step];
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / N)); // torch.hann_window (periodic)
const TOT = T + 4, OUTLEN = NFFT + HOP * (TOT - 1), OFFSET = NFFT / 2 + PAD;
const env = new Float64Array(OUTLEN); for (let t = 0; t < TOT; t++) for (let i = 0; i < N; i++) env[t * HOP + i] += win[i] * win[i];
const reflect = (i, n) => { // numpy 'reflect' index
  const p = 2 * (n - 1); if (n === 1) return 0; i = ((i % p) + p) % p; return i < n ? i : p - i;
};
// mix [2][SEG] -> CaC spec Float32Array [4, F, T]
function specForward(ch0, ch1, out) {
  const right = PAD + T * HOP - SEG; // 1620
  const L1 = SEG + PAD + right;      // after first pad
  const re = new Float64Array(N), im = new Float64Array(N), sc = 1 / Math.sqrt(N);
  const chans = [ch0, ch1];
  for (let c = 0; c < 2; c++) {
    const x = chans[c];
    for (let t = 0; t < T; t++) {
      // frame start in doubly padded signal = (2 + t) * HOP ; index into first-padded = start - NFFT/2
      const st = (2 + t) * HOP - NFFT / 2;
      for (let i = 0; i < N; i++) {
        const j1 = reflect(st + i, L1);        // index in first-padded signal
        const j0 = reflect(j1 - PAD, SEG);     // index in the chunk
        re[i] = x[j0] * win[i]; im[i] = 0;
      }
      fft(re, im);
      const pr = (2 * c) * F * T, pi = (2 * c + 1) * F * T;
      for (let f = 0; f < F; f++) { out[pr + f * T + t] = re[f] * sc; out[pi + f * T + t] = im[f] * sc; }
    }
  }
}
// CaC spec of one source [4,F,T] (at offset) -> waveform [2][SEG] added into dst arrays
function specInverse(spec, base, dst0, dst1) {
  const re = new Float64Array(N), im = new Float64Array(N), sc = Math.sqrt(N) / N; // irfft 1/N, then * sqrt(N)
  const dsts = [dst0, dst1];
  for (let c = 0; c < 2; c++) {
    const out = new Float64Array(OUTLEN);
    const pr = base + (2 * c) * F * T, pi = base + (2 * c + 1) * F * T;
    for (let t = 0; t < T; t++) {
      const fr = t + 2;
      re.fill(0); im.fill(0);
      for (let f = 0; f < F; f++) { re[f] = spec[pr + f * T + t]; im[f] = spec[pi + f * T + t]; }
      for (let f = 1; f < F; f++) { re[N - f] = re[f]; im[N - f] = -im[f]; }
      im[0] = 0; // irfft ignores imag of DC
      // inverse via conj trick
      for (let i = 0; i < N; i++) im[i] = -im[i];
      fft(re, im);
      const o = fr * HOP;
      for (let i = 0; i < N; i++) out[o + i] += re[i] * sc * win[i];
    }
    const d = dsts[c];
    for (let i = 0; i < SEG; i++) d[i] += out[OFFSET + i] / env[OFFSET + i];
  }
}
function transitionWeight(seg) {
  const w = new Float32Array(seg), h = Math.floor(seg / 2); let mx = 0;
  for (let i = 0; i < h; i++) w[i] = i + 1;
  for (let i = h; i < seg; i++) w[i] = seg - i;
  for (const v of w) mx = Math.max(mx, v); for (let i = 0; i < seg; i++) w[i] /= mx;
  return w;
}

// ---------------- model download with cache
async function getModel(url, mb) {
  let cache = null; try { cache = await caches.open(CACHE); } catch { }
  if (cache) { const hit = await cache.match(url); if (hit) { post({ type: 'stage', stage: 'cached' }); return await hit.arrayBuffer(); } }
  // 내려받기가 끊기면 잠깐 쉬고 다시 (최대 3번) — 실패하면 '모델 내려받기 실패'로 알림
  let parts = [], got = 0, lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    parts = []; got = 0;
    try {
      const r = await fetch(url, { mode: 'cors' });
      if (!r.ok) throw new Error('모델 내려받기 실패 (HTTP ' + r.status + ')');
      const total = +r.headers.get('content-length') || mb * 1e6;
      const reader = r.body.getReader(); const t0 = performance.now();
      for (; ;) {
        const { done, value } = await reader.read(); if (done) break;
        parts.push(value); got += value.length;
        post({ type: 'download', loaded: got, total, secs: (performance.now() - t0) / 1000 });
      }
      if (got < total * 0.98) throw new Error('모델 내려받기 실패 (중간에 끊김)');
      lastErr = null; break;
    } catch (e) {
      lastErr = e; post({ type: 'log', msg: 'download retry ' + (attempt + 1) + ' ' + e.message });
      await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  if (lastErr) throw new Error(/내려받기/.test(lastErr.message) ? lastErr.message : '모델 내려받기 실패 (' + lastErr.message + ')');
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  if (cache) { try { await cache.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } })); } catch (e) { post({ type: 'log', msg: 'cache put fail ' + e.message }); } }
  return buf.buffer;
}

async function initSession(url, mb, want) {
  const key = url + '|' + want;
  if (session && sessionKey === key) return;
  ort = ort || await import(ORT_URL);
  ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, navigator.hardwareConcurrency || 4)) : 1;
  const eps = want === 'wasm' ? ['wasm'] : ['webgpu'];
  // Do not load a large model twice when no GPU is available.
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
  catch (e) {
    if (ep === 'wasm') throw e;
    post({ type: 'log', msg: 'webgpu 실패 → wasm: ' + e.message }); tried = 'wasm'; session = null;
    await initSession(url, mb, 'wasm');
  }
  post({ type: 'stage', stage: 'run', ep: epUsed, threads: ort.env.wasm.numThreads, coi: self.crossOriginIsolated });
  const total = L.length, stride = Math.max(1, Math.floor((1 - overlap) * SEG));
  // demucs: normalise by mono downmix mean/std of the whole track
  let m = 0; for (let i = 0; i < total; i++) m += (L[i] + R[i]) * 0.5; m /= total;
  let v = 0; for (let i = 0; i < total; i++) { const d = (L[i] + R[i]) * 0.5 - m; v += d * d; } const g = Math.sqrt(v / total) + 1e-8;
  const W = transitionWeight(SEG);
  const vL = new Float32Array(total), vR = new Float32Array(total), wt = new Float32Array(total);
  const offs = []; for (let o = 0; o < total; o += stride) offs.push(o);
  const mix = new Float32Array(2 * SEG), spec = new Float32Array(4 * F * T);
  const t0 = performance.now(); const inN = session.inputNames;
  for (let k = 0; k < offs.length; k++) {
    if (self.__cancel) throw new Error('취소됨');
    const off = offs[k], len = Math.min(total - off, SEG), d = SEG - len, st = off - (d >> 1);
    const lo = Math.max(0, st), hi = Math.min(total, st + SEG), at = lo - st;
    mix.fill(0);
    for (let i = lo; i < hi; i++) { mix[at + i - lo] = (L[i] - m) / g; mix[SEG + at + i - lo] = (R[i] - m) / g; }
    specForward(mix.subarray(0, SEG), mix.subarray(SEG), spec);
    const feeds = {}; feeds[inN[0]] = new ort.Tensor('float32', mix, [1, 2, SEG]); feeds[inN[1]] = new ort.Tensor('float32', spec, [1, 4, F, T]);
    const out = await session.run(feeds);
    let so = null, wo = null; for (const n of session.outputNames) { const t = out[n]; if (t.dims.length === 5) so = t; else if (t.dims.length === 4) wo = t; }
    // An unexpected model (or incompatible ONNX output) must fail explicitly,
    // never manufacture a corrupted MR file.
    const S = so && so.dims[1];
    if (!so || !wo || !Number.isInteger(S) || !(S === 1 || S === 4) ||
        so.dims[0] !== 1 || so.dims[2] !== 4 || so.dims[3] !== F || so.dims[4] !== T ||
        wo.dims[0] !== 1 || wo.dims[1] !== S || wo.dims[2] !== 2 || wo.dims[3] !== SEG) {
      for (const t of Object.values(out)) { try { t.dispose && t.dispose(); } catch { } }
      throw new Error('AI 모델 출력 구조가 현재 음원 분리 방식과 맞지 않아요.');
    }
    if (k === 0 && epUsed === 'webgpu') { // 그래픽카드 결과가 이상하면(NaN 등) CPU로 다시
      let bad = 0; const wd0 = wo.data; for (let i = 0; i < wd0.length; i += 997) if (!Number.isFinite(wd0[i])) bad++;
      if (bad) { post({ type: 'log', msg: 'webgpu 출력 이상(NaN) → wasm 으로 다시' }); for (const t of Object.values(out)) { try { t.dispose && t.dispose(); } catch { } } try { await session.release(); } catch { } session = null; sessionKey = ''; await initSession(url, mb, 'wasm'); post({ type: 'stage', stage: 'run', ep: 'wasm' }); return await separate({ ...msg, ep: 'wasm' }); }
    }
    const src = S === 1 ? 0 : VOC;
    const wd = wo.data, sd = so.data;
    const y0 = new Float32Array(SEG), y1 = new Float32Array(SEG);
    const wb = src * 2 * SEG; for (let i = 0; i < SEG; i++) { y0[i] = wd[wb + i]; y1[i] = wd[wb + SEG + i]; }
    specInverse(sd, src * 4 * F * T, y0, y1);
    for (const t of Object.values(out)) { try { t.dispose && t.dispose(); } catch { } }
    const tr = d >> 1;
    for (let i = 0; i < len; i++) { const w = W[i]; vL[off + i] += y0[tr + i] * w; vR[off + i] += y1[tr + i] * w; wt[off + i] += w; }
    const el = (performance.now() - t0) / 1000;
    post({ type: 'progress', done: k + 1, total: offs.length, secs: el, eta: el / (k + 1) * (offs.length - k - 1) });
  }
  for (let i = 0; i < total; i++) { const w = wt[i] || 1; vL[i] = vL[i] / w * g + m; vR[i] = vR[i] / w * g + m; }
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
  if (msg.type === 'probe') { // WebGPU 가능 여부
    let gpu = false, info = '';
    try { if ('gpu' in navigator) { const a = await navigator.gpu.requestAdapter(); if (a && a.info) info = (a.info.vendor || '') + ' ' + (a.info.architecture || '') + ' ' + (a.info.description || ''); gpu = !!a && !a.isFallbackAdapter && !/swiftshader|llvmpipe|software/i.test(info); } } catch { }
    post({ type: 'probe', gpu, info, coi: self.crossOriginIsolated, cores: navigator.hardwareConcurrency || 0 });
  }
};

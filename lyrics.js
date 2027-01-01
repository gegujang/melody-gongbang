/* 멜로디공방 — 한국어 가사 인식: Whisper (transformers.js, 이 기기 안에서 실행), 단어 시각 포함
   2단계: (1) 분리된 보컬에서 소리 나는 곳만 골라 쉼표 자리에서 끊어 듣기 (30초 기계적 자르기 대신)
          (2) 큰 모델: 그래픽카드(WebGPU)가 되면 large-v3-turbo, 안 되면 small (PC) / base (태블릿) */
'use strict';
const Lyrics = (() => {
  const TF_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1/+esm';
  const MODELS = {
    turbo: { id: 'onnx-community/whisper-large-v3-turbo_timestamped', mb: 760, label: '가장 정확 (large-v3-turbo · 약 760MB · PC용 · 그래픽카드 없으면 오래 걸림)', dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' } },
    small: { id: 'onnx-community/whisper-small_timestamped', mb: 249, label: '정확 (small · 약 249MB · PC용)', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, gpuDtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } },
    base: { id: 'onnx-community/whisper-base_timestamped', mb: 77, label: '보통 (base · 약 77MB · 태블릿용)', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
    tiny: { id: 'onnx-community/whisper-tiny_timestamped', mb: 41, label: '빠름 (tiny · 약 41MB · 정확도 낮음)', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
  };
  let tf = null; const pipes = {};
  let gpuOK = null;
  async function hasGPU() {
    if (gpuOK != null) return gpuOK;
    try {
      const a = navigator.gpu && await navigator.gpu.requestAdapter();
      const info = (a && a.info) ? (a.info.vendor + ' ' + a.info.architecture + ' ' + a.info.description) : '';
      gpuOK = !!a && !a.isFallbackAdapter && !/swiftshader|llvmpipe|software/i.test(info) && !self.__forceWasm;
    } catch { gpuOK = false; }
    return gpuOK;
  }
  async function load(size, onp, device) {
    const key = size + '|' + device;
    if (pipes[key]) return pipes[key];
    tf = tf || await import(TF_URL);
    tf.env.allowLocalModels = false;
    tf.env.useBrowserCache = true;
    try { await caches.keys(); } catch { tf.env.useBrowserCache = false; }
    if (tf.env.backends && tf.env.backends.onnx && tf.env.backends.onnx.wasm) {
      tf.env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 4) : 1;
    }
    const M = MODELS[size], files = {};
    const dtype = device === 'webgpu' ? (M.gpuDtype || M.dtype) : M.dtype;
    const opts = {
      dtype, device,
      progress_callback: (e) => {
        if (e.status === 'progress' && e.total) { files[e.file] = [e.loaded, e.total]; let a = 0, b = 0; for (const k in files) { a += files[k][0]; b += files[k][1]; } onp && onp(a / b, a, b); }
      }
    };
    let p, err;
    for (let attempt = 0; attempt < 3 && !p; attempt++) { // 내려받기가 끊기면 잠깐 쉬고 다시 (최대 3번)
      try { p = await tf.pipeline('automatic-speech-recognition', M.id, opts); }
      catch (e) { err = e; if (!/fetch|network|load|download|HTTP|status|abort|timed? ?out/i.test(e.message || '')) throw e; console.log('[cham] whisper download retry', attempt + 1, e.message); await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); }
    }
    if (!p) throw err;
    return (pipes[key] = p);
  }
  /** 소리 나는 구간을 찾아 28초 이하 덩어리로 묶음 (쉼표 자리에서 자름). x: 16 kHz */
  function vocalChunks(x, sr = 16000, opt = {}) {
    if (!x.length || !Number.isFinite(sr) || sr <= 0) return [];
    const hop = Math.max(1, Math.round(sr * 0.05)), step = hop / sr, duration = x.length / sr;
    const nf = Math.ceil(x.length / hop), db = new Float32Array(nf);
    // Include a partial final frame instead of truncating the last syllable.
    for (let f = 0; f < nf; f++) {
      const start = f * hop, end = Math.min(x.length, start + hop);
      let s = 0; for (let i = start; i < end; i++) s += x[i] * x[i];
      db[f] = 10 * Math.log10(s / (end - start) + 1e-12);
    }
    const sorted = Array.from(db).sort((a, b) => a - b), top = sorted[Math.floor(nf * 0.95)] ?? -20;
    const thr = Math.max(top - (opt.range || 30), -60);
    // voiced regions, small gaps merged
    const reg = []; let a = -1;
    for (let f = 0; f <= nf; f++) {
      const on = f < nf && db[f] > thr;
      if (on && a < 0) a = f;
      if (!on && a >= 0) { reg.push([a, f]); a = -1; }
    }
    const merged = [];
    for (const r of reg) { const l = merged[merged.length - 1]; const run = r[1] - r[0]; if (l && (r[0] - l[1]) * step < 0.35) { l[1] = r[1]; l[2] = Math.max(l[2], run); } else merged.push([r[0], r[1], run]); }
    // Two consecutive energy frames can be a short Korean syllable. Keep
    // them, but continue excluding isolated single-frame clicks/noise.
    const voiced = merged.filter(r => r[2] >= 2 && Math.min(duration, r[1] * step) - r[0] * step >= 0.075)
      .map(r => [Math.max(0, r[0] * step - 0.2), Math.min(duration, r[1] * step + 0.25)]);
    // pack into chunks ≤ maxLen; split inside a long region only if needed (at the quietest frame)
    const maxLen = Math.max(1, Math.min(28, Number(opt.maxLen) || 28)), chunks = [];
    let cur = null;
    for (let [s, e] of voiced) {
      while (e - s > maxLen) { // very long region: cut at quietest point in the last third
        const lo = Math.floor((s + maxLen * 0.6) / step), hi = Math.floor((s + maxLen) / step);
        let q = lo; for (let f = lo; f < hi && f < nf; f++) if (db[f] < db[q]) q = f;
        const cut = q * step;
        if (cur) { chunks.push(cur); cur = null; }
        chunks.push([s, cut]); s = cut;
      }
      if (cur && e - cur[0] <= maxLen && s - cur[1] < 3.0) cur[1] = e;
      else { if (cur) chunks.push(cur); cur = [s, e]; }
    }
    if (cur) chunks.push(cur);
    return chunks;
  }
  /** audio16k Float32Array -> {words:[{text,t0,t1}], text, model, device} */
  async function transcribe(audio16k, size, onp, opt = {}) {
    if (size === 'auto') size = await suggestAsync();
    let device = 'wasm';
    if (await hasGPU() && size !== 'tiny' && opt.device !== 'wasm') device = 'webgpu';
    if (size === 'turbo' && device !== 'webgpu' && mobile() && !opt.allowTurboCPU) size = 'small'; // 태블릿 CPU에선 메모리 부족 위험
    const sr = 16000, words = []; let text = '';
    const chunks = opt.fixed ? Array.from({ length: Math.ceil(audio16k.length / sr / 30) }, (_, i) => [i * 30, Math.min(audio16k.length / sr, (i + 1) * 30)]) : vocalChunks(audio16k, sr);
    if (!chunks.length) {
      onp && onp('가사 듣는 중', 1, '');
      if (!opt.keep) release();
      return { words, text, model: size, device, chunks: 0, failedChunks: 0, secs: 0 };
    }
    let asr;
    try { asr = await load(size, (f, a, b) => onp && onp('가사 인식 모델 내려받기 (처음 한 번만)', f, `${(a / 1e6).toFixed(0)} / ${(b / 1e6).toFixed(0)} MB`), device); }
    catch (e) {
      if (device !== 'webgpu') throw e;
      console.log('[cham] whisper webgpu fail → wasm', e.message); device = 'wasm'; if (size === 'turbo' && mobile() && !opt.allowTurboCPU) size = 'small';
      asr = await load(size, (f, a, b) => onp && onp('가사 인식 모델 내려받기', f, `${(a / 1e6).toFixed(0)} / ${(b / 1e6).toFixed(0)} MB`), device);
    }
    const total = chunks.reduce((s, c) => s + c[1] - c[0], 0); let done = 0, failedChunks = 0; const t0 = performance.now();
    for (let i = 0; i < chunks.length; i++) {
      const [cs, ce] = chunks[i];
      const el = (performance.now() - t0) / 1000, eta = done > 0 ? el / done * (total - done) : 0;
      onp && onp(`가사 듣는 중 (${size}${device === 'webgpu' ? ' · 그래픽카드' : ''})`, done / total, `${Math.round(cs)}초 / ${Math.round(audio16k.length / sr)}초` + (eta ? ` · 남은 시간 약 ${eta >= 60 ? Math.floor(eta / 60) + '분 ' : ''}${Math.round(eta % 60)}초` : ''));
      let seg = audio16k.slice(Math.floor(cs * sr), Math.min(audio16k.length, Math.floor(ce * sr)));
      if (!seg.length) { done += ce - cs; continue; }
      // The final fixed-size chunk or an isolated syllable can be shorter
      // than 0.5s. Pad the model input, but keep the real time bounds below.
      if (seg.length < sr * 0.5) { const padded = new Float32Array(sr * 0.5); padded.set(seg); seg = padded; }
      let out;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { out = await asr(seg, { language: 'korean', task: 'transcribe', return_timestamps: 'word' }); break; }
        catch (e) { console.log('[cham] asr chunk fail', attempt + 1, e.message); }
      }
      if (!out) { failedChunks++; done += ce - cs; continue; }
      let skip = 0; // Whisper 가 지어낸 [설명]·(설명)·♪ 같은 것은 버림
      for (const c of (out.chunks || [])) {
        const raw = typeof c.text === 'string' ? c.text : '';
        // 같은 토큰에 붙은 실제 가사는 남기고 설명과 음표만 제거한다.
        let sung = '';
        for (const ch of raw) {
          if ('[(（【'.includes(ch)) { skip++; continue; }
          if ('])）】'.includes(ch)) { skip = Math.max(0, skip - 1); continue; }
          if (!skip && !'♪♫'.includes(ch)) sung += ch;
        }
        const w = sung.trim().normalize('NFC');
        if (!w) continue;
        if (!Array.isArray(c.timestamp) || !Number.isFinite(c.timestamp[0])) continue;
        const start = c.timestamp[0];
        if (start < 0 || start >= ce - cs) continue;
        const end = Number.isFinite(c.timestamp[1]) ? c.timestamp[1] : start + 0.3;
        const a = cs + start, b = Math.min(ce, cs + Math.max(start + 0.05, end));
        if (words.length && words[words.length - 1].text === w && Math.abs(words[words.length - 1].t0 - a) < 0.04) continue; // only duplicate timestamps, not sung repetitions
        words.push({ text: w, t0: a, t1: b });
      }
      done += ce - cs;
    }
    onp && onp('가사 듣는 중', 1, '');
    if (!opt.keep) release(); // 큰 모델은 메모리를 많이 써서 끝나면 내려놓음 (다음엔 캐시에서 다시 불러옴)
    // "음 음 음" 같은 허밍 받아쓰기(2개 이상 이어진 것)는 버림
    const filler = w => /^(음+|um+|hm+|mm+|흠+|으음)[.,!?~]*$/i.test(w.text);
    for (let i = words.length - 1; i >= 0; i--) if (filler(words[i]) && ((i > 0 && filler(words[i - 1])) || (i + 1 < words.length && filler(words[i + 1])))) words[i]._f = 1;
    for (let i = words.length - 1; i >= 0; i--) if (words[i]._f) words.splice(i, 1);
    text = words.map(w => w.text).join(' ');
    if (failedChunks && !words.length) throw new Error('가사 인식 구간 처리 실패 (' + failedChunks + '개)');
    return { words, text, model: size, device, chunks: chunks.length, failedChunks, secs: (performance.now() - t0) / 1000 };
  }
  // lines for karaoke: split at pauses > 0.8 s or 16 syllables
  function lines(words) {
    const L = []; let cur = null;
    for (const w of words) {
      const syl = (w.text.match(/[\uAC00-\uD7A3]/g) || []).length;
      if (!cur || w.t0 - cur.t1 > 0.8 || cur.syl + syl > 16) { cur = { t0: w.t0, t1: w.t1, words: [], syl: 0 }; L.push(cur); }
      cur.words.push(w); cur.t1 = w.t1; cur.syl += syl;
    }
    return L;
  }
  function release() { for (const k of Object.keys(pipes)) { try { pipes[k].dispose && pipes[k].dispose(); } catch { } delete pipes[k]; } }
  const mobile = () => /Android|iPad|Mobile/i.test(navigator.userAgent);
  function suggest() { return mobile() ? 'base' : 'small'; } // sync fallback
  // 2.1단계 자동 고르기: 그래픽카드(WebGPU) → large-v3-turbo · CPU만 있는 PC → small (빠름, 3~4분 노래에 약 2~3분)
  //   · 태블릿/폰 → base. CPU PC에서 turbo는 "더 정확하게(느림)"로 직접 고를 수 있음 (2코어 시험: turbo 약 9~10분, CER 0.10 / small 0.13~0.24)
  async function autoPlan() {
    if (await hasGPU()) return { size: 'turbo', device: 'webgpu', why: '그래픽카드 가속이 있어 가장 정확한 모델' };
    if (mobile()) return { size: 'base', device: 'wasm', why: '태블릿·폰에 맞는 작은 모델' };
    return { size: 'small', device: 'wasm', why: '그래픽카드 가속이 없어 빠른 모델' };
  }
  async function suggestAsync() { return (await autoPlan()).size; }
  return { MODELS, release, transcribe, lines, suggest, suggestAsync, autoPlan, vocalChunks, hasGPU };
})();

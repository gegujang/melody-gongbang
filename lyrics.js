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
  // Reserve up to one second of context on both sides without exceeding
  // Whisper's 30-second input. Each core remains the authoritative interval.
  function recognitionWindows(audio, sr, fixed = false) {
    if (!audio.length || !Number.isFinite(sr) || sr <= 0) return [];
    const duration = audio.length / sr;
    const cores = fixed ? Array.from({length: Math.ceil(duration / 28)}, (_, i) => [i * 28, Math.min(duration, (i + 1) * 28)]) : vocalChunks(audio, sr);
    return cores.map(([start, end]) => ({ start, end, readStart: Math.max(0, start - 1), readEnd: Math.min(duration, end + 1) }));
  }
  // Only discard explicit non-lyric cues, not sung parentheticals or a
  // fragment following an unmatched bracket. Cues can span ASR tokens.
  function cleanAsrTokens(chunks) {
    const raw = chunks.map(c => typeof c.text === 'string' ? c.text : '');
    const joined = raw.join(''), chars = joined.split('');
    const cue = /^(?:music|instrumental|applause|clapping|silence|noise|laughter|singing|background music|음악|배경 음악|배경음악|연주|전주|간주|후주|박수|웃음|침묵|소음|노래|허밍)$/i;
    for (const m of joined.matchAll(/\[[^\[\]\n]{0,64}\]|\([^()\n]{0,64}\)|（[^（）\n]{0,64}）|【[^【】\n]{0,64}】/g)) {
      if (cue.test(m[0].slice(1,-1).trim().replace(/\s+/g,' '))) chars.fill('', m.index, m.index + m[0].length);
    }
    let pos = 0;
    return raw.map(t => {
      const text = chars.slice(pos, pos + t.length).join('').replace(/[\[\]()（）【】♪♫]/g,'').trim().normalize('NFC');
      pos += t.length; return text;
    });
  }
  function timedCandidates(chunks, window, index) {
    const text = cleanAsrTokens(chunks), result = [];
    const {start,end,readStart,readEnd} = window, len = readEnd - readStart;
    for (let i=0; i<chunks.length; i++) {
      const c = chunks[i], w = text[i];
      if (!w || !Array.isArray(c.timestamp) || !Number.isFinite(c.timestamp[0])) continue;
      const t = c.timestamp[0];
      if (t < 0 || t >= len) continue; // don't accept words in artificial padding
      const last = Number.isFinite(c.timestamp[1]) ? c.timestamp[1] : t + .3;
      const t0 = readStart + t, t1 = Math.min(readEnd, readStart + Math.max(t + .05, last));
      const mid = (t0 + t1) / 2;
      const owned = mid >= start && mid < end;
      const crosses = t0 < end && t1 > start;
      if (owned || crosses) result.push({text:w,t0,t1,owned,index});
    }
    return result;
  }
  function mergeTimedCandidates(candidates) {
    const order = (a,b) => a.t0 - b.t0 || a.t1 - b.t1;
    const overlap = (a,b) => Math.max(0, Math.min(a.t1,b.t1)-Math.max(a.t0,b.t0));
    const ratio = (a,b) => overlap(a,b)/Math.max(.001,Math.min(a.t1-a.t0,b.t1-b.t0));
    const unique = [];
    // Prefer the core reading. Rescue a boundary-crossing word only if
    // no core word already covers it; never duplicate a nearby occurrence.
    for (const c of candidates.filter(c=>c.owned).sort(order).concat(candidates.filter(c=>!c.owned).sort(order))) {
      const nearby = unique.filter(w=>Math.abs(w.index-c.index)<=1 && w.t0<c.t1+.05 && c.t0<w.t1+.05);
      const duplicate = nearby.some(w=>w.text===c.text && (Math.abs(w.t0-c.t0)<.04 || (w.index!==c.index && ratio(w,c)>.65 && Math.abs((w.t0+w.t1-c.t0-c.t1)/2)<.25)));
      if (duplicate || (!c.owned && nearby.some(w=>ratio(w,c)>.25))) continue;
      unique.push(c);
    }
    return unique.sort(order).map(({text,t0,t1})=>({text,t0,t1}));
  }
  /** audio16k Float32Array -> {words:[{text,t0,t1}], text, model, device} */
  async function transcribe(audio16k, size, onp, opt = {}) {
    if (size === 'auto') size = await suggestAsync();
    let device = 'wasm';
    if (await hasGPU() && size !== 'tiny' && opt.device !== 'wasm') device = 'webgpu';
    if (size === 'turbo' && device !== 'webgpu' && mobile() && !opt.allowTurboCPU) size = 'small'; // 태블릿 CPU에선 메모리 부족 위험
    const sr = 16000, candidates = []; let words = [], text = '';
    const chunks = recognitionWindows(audio16k, sr, opt.fixed);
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
    const total = chunks.reduce((s, c) => s + c.end - c.start, 0); let done = 0, failedChunks = 0; const t0 = performance.now();
    for (let i = 0; i < chunks.length; i++) {
      const win = chunks[i], {start:cs,end:ce,readStart,readEnd} = win;
      const el = (performance.now() - t0) / 1000, eta = done > 0 ? el / done * (total - done) : 0;
      onp && onp(`가사 듣는 중 (${size}${device === 'webgpu' ? ' · 그래픽카드' : ''})`, done / total, `${Math.round(cs)}초 / ${Math.round(audio16k.length / sr)}초` + (eta ? ` · 남은 시간 약 ${eta >= 60 ? Math.floor(eta / 60) + '분 ' : ''}${Math.round(eta % 60)}초` : ''));
      let seg = audio16k.slice(Math.round(readStart * sr), Math.min(audio16k.length, Math.round(readEnd * sr)));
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
      candidates.push(...timedCandidates(Array.isArray(out.chunks) ? out.chunks : [], win, i));
      done += ce - cs;
    }
    onp && onp('가사 듣는 중', 1, '');
    if (!opt.keep) release(); // 큰 모델은 메모리를 많이 써서 끝나면 내려놓음 (다음엔 캐시에서 다시 불러옴)
    // Repeated sung syllables (including 음/흠) are legitimate lyrics.
    words = mergeTimedCandidates(candidates);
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
  return { MODELS, release, transcribe, lines, suggest, suggestAsync, autoPlan, vocalChunks, recognitionWindows, timedCandidates, mergeTimedCandidates, hasGPU };
})();

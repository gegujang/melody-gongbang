/* 참아찌뮤직스튜디오 Web (데모) — 신호 처리: 디코딩, FFT, 박자/마디, 조성, 코드, 음높이(YIN), 보컬 강조 */
'use strict';
const DSP = (() => {
  const sleep0 = () => new Promise(r => setTimeout(r, 0));

  async function decodeFile(file, sr = 44100) {
    const ab = await file.arrayBuffer();
    return decodeArrayBuffer(ab, sr);
  }
  async function decodeArrayBuffer(ab, sr = 44100) {
    const ctx = new OfflineAudioContext(2, 1, sr);
    const buf = await ctx.decodeAudioData(ab.slice(0));
    return buf; // decodeAudioData resamples to the context rate
  }
  function channels(buf) {
    const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
    return [L, R];
  }
  async function resampleMono(buf, sr) {
    const len = Math.ceil(buf.duration * sr);
    const ctx = new OfflineAudioContext(1, len, sr);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = buf.numberOfChannels > 1 ? 0.5 : 1; // sum L+R
    src.connect(g); g.connect(ctx.destination); src.start();
    const out = await ctx.startRendering();
    return out.getChannelData(0);
  }
  async function resampleArray(x, srIn, srOut) {
    const b = new AudioBuffer({ length: x.length, sampleRate: srIn, numberOfChannels: 1 });
    b.copyToChannel(x, 0);
    return resampleMono(b, srOut);
  }

  // ---------------- FFT (radix-2, in place)
  const fftCache = {};
  function fftTables(n) {
    if (fftCache[n]) return fftCache[n];
    const rev = new Uint32Array(n); let bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0, v = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (v & 1); v >>= 1; } rev[i] = r; }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = -Math.sin(2 * Math.PI * i / n); }
    const win = new Float32Array(n); for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    return (fftCache[n] = { rev, cos, sin, win });
  }
  function fft(re, im) {
    const n = re.length, { rev, cos, sin } = fftTables(n);
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cos[k] - im[b] * sin[k], ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  function ifft(re, im) { for (let i = 0; i < im.length; i++) im[i] = -im[i]; fft(re, im); const n = re.length; for (let i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; } }

  // magnitude spectrogram (frames x (n/2+1))
  async function stftMag(x, n, hop, onp) {
    const { win } = fftTables(n), nb = n / 2 + 1;
    const nf = Math.max(1, Math.floor((x.length - n) / hop) + 1);
    const out = new Array(nf), re = new Float64Array(n), im = new Float64Array(n);
    for (let f = 0; f < nf; f++) {
      const o = f * hop;
      for (let i = 0; i < n; i++) { re[i] = (x[o + i] || 0) * win[i]; im[i] = 0; }
      fft(re, im);
      const m = new Float32Array(nb);
      for (let k = 0; k < nb; k++) m[k] = Math.hypot(re[k], im[k]);
      out[f] = m;
      if ((f & 511) === 0) { onp && onp(f / nf); await sleep0(); }
    }
    return out;
  }

  // ---------------- vocal emphasis (center channel + band limit) — 간이 보컬 강조
  async function centerVocal(buf, sr = 22050, onp, P = {}) {
    const K = P.k ?? 1.5, POW = P.pow ?? 2, LO = P.lo ?? 120, HI = P.hi ?? 7000;
    const len = Math.ceil(buf.duration * sr);
    const ctx = new OfflineAudioContext(2, len, sr);
    const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start();
    const b2 = await ctx.startRendering();
    const L = b2.getChannelData(0), R = b2.numberOfChannels > 1 ? b2.getChannelData(1) : L;
    const n = 2048, hop = 512, { win } = fftTables(n);
    const out = new Float32Array(len + n);
    const rl = new Float64Array(n), il = new Float64Array(n), rr = new Float64Array(n), ir = new Float64Array(n);
    const binHz = sr / n, lo = Math.round(LO / binHz), hi = Math.round(HI / binHz), vlo = Math.round(200 / binHz), vhi = Math.round(4000 / binHz);
    const nf = Math.floor((len - n) / hop) + 1;
    const act = new Float32Array(Math.max(0, nf)); // 프레임별 '가운데 소리 비율' (보컬이 있을 때 큼)
    for (let f = 0; f < nf; f++) {
      const o = f * hop;
      for (let i = 0; i < n; i++) { rl[i] = L[o + i] * win[i]; il[i] = 0; rr[i] = R[o + i] * win[i]; ir[i] = 0; }
      fft(rl, il); fft(rr, ir);
      let eTot = 1e-12, eKeep = 0;
      for (let k = 0; k <= n / 2; k++) {
        const mr = (rl[k] + rr[k]) / 2, mi = (il[k] + ir[k]) / 2, sr_ = (rl[k] - rr[k]) / 2, si = (il[k] - ir[k]) / 2;
        const M = Math.hypot(mr, mi), S = Math.hypot(sr_, si);
        let g = M > 1e-9 ? Math.max(0, 1 - K * S / M) : 0; // keep centered energy
        g = Math.pow(g, POW);
        if (k < lo || k > hi) g *= 0.1;
        if (k >= vlo && k <= vhi) { const e = M * M + S * S; eTot += e; eKeep += M * M * g * g; }
        rl[k] = mr * g; il[k] = mi * g;
        if (k > 0 && k < n / 2) { rl[n - k] = rl[k]; il[n - k] = -il[k]; }
      }
      act[f] = eKeep / eTot;
      ifft(rl, il);
      for (let i = 0; i < n; i++) out[o + i] += rl[i] * win[i] * (2 / 3);
      if ((f & 255) === 0) { onp && onp(f / nf); await sleep0(); }
    }
    const res = out.subarray(0, len); res.act = { v: act, fps: sr / hop, off: n / 2 / sr };
    return res;
  }

  // ---------------- onset envelope
  function onsetEnvelope(spec, sr, n) {
    const nb = spec[0].length, binHz = sr / n, NB = 40;
    const edges = []; for (let i = 0; i <= NB; i++) edges.push(Math.round(Math.exp(Math.log(40) + (Math.log(8000) - Math.log(40)) * i / NB) / binHz));
    let prev = null; const env = new Float32Array(spec.length);
    for (let f = 0; f < spec.length; f++) {
      const bands = new Float32Array(NB);
      for (let b = 0; b < NB; b++) { let s = 0; for (let k = edges[b]; k <= Math.max(edges[b], edges[b + 1] - 1) && k < nb; k++) s += spec[f][k]; bands[b] = Math.log(1 + 10 * s); }
      if (prev) { let d = 0; for (let b = 0; b < NB; b++) d += Math.max(0, bands[b] - prev[b]); env[f] = d; }
      prev = bands;
    }
    // subtract local mean, half-wave, normalize
    const W = 16, out = new Float32Array(env.length);
    for (let i = 0; i < env.length; i++) { let s = 0, c = 0; for (let j = i - W; j <= i + W; j++) if (j >= 0 && j < env.length) { s += env[j]; c++; } out[i] = Math.max(0, env[i] - s / c); }
    let sd = 0; for (const v of out) sd += v * v; sd = Math.sqrt(sd / out.length) || 1;
    for (let i = 0; i < out.length; i++) out[i] /= sd;
    return out;
  }

  function estimateTempo(env, fps, center = 100) {
    const minLag = Math.round(fps * 60 / 200), maxLag = Math.round(fps * 60 / 50);
    let best = 0, bestLag = minLag; const sc = [];
    for (let lag = minLag; lag <= maxLag; lag++) {
      let s = 0; for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
      s /= (env.length - lag);
      const bpm = 60 * fps / lag, w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / center) / 0.9, 2));
      sc.push([lag, s * w, s]);
      if (s * w > best) { best = s * w; bestLag = lag; }
    }
    // parabolic refine
    return 60 * fps / bestLag;
  }


  // 2단계 템포: 소수점 박 간격 + 배수 박(2·3·4배) 빗살 합으로 고르고, 2배/절반 오류를 점수로 다시 확인.
  // (1단계는 박 간격이 프레임 정수라 123 BPM ↔ 129.2 BPM 사이 값을 못 냈음)
  function tempoFine(env, fps, P = {}) {
    const N = env.length, lo = P.min || 55, hi = P.max || 200;
    const center = P.center || 100;
    const fallback = () => { const bpm = Math.max(lo, Math.min(hi, center)); return { bpm, info: { raw: 0, bpm: +bpm.toFixed(2), fallback: true } }; };
    if (!Number.isFinite(fps) || fps <= 0 || N <= Math.ceil(60 * fps / hi)) return fallback();
    const Lmax = Math.ceil(4 * 60 * fps / lo) + 2;
    let mu = 0; for (const v of env) mu += v; mu /= N;
    const ac = new Float64Array(Lmax + 1);
    // A short recording cannot supply the long-lag correlations. Never
    // divide by zero or let one remaining sample dominate the tempo guess.
    const minOverlap = Math.max(2, Math.ceil(N * .2));
    for (let l = 0; l <= Lmax && N - l >= minOverlap; l++) { let s = 0; for (let i = l; i < N; i++) s += (env[i] - mu) * (env[i - l] - mu); ac[l] = s / (N - l); }
    if (!(ac[0] > 1e-12)) return fallback();
    const acI = x => { const i = Math.floor(x), f = x - i; return i + 1 > Lmax ? 0 : ac[i] * (1 - f) + ac[i + 1] * f; };
    const W = [1, 0.75, 0.55, 0.65]; // 4배(한 마디)는 조금 더
    const raw = bpm => { const L = 60 * fps / bpm; let s = 0; for (let k = 1; k <= 4; k++) s += W[k - 1] * Math.max(0, acI(k * L)); return s; };
    const sig = P.sigma || 0.6; // 41곡 시험(2026-12-07): 105/1.0 → 100/0.6 로 ±4% 28→33곡
    const prior = bpm => Math.exp(-0.5 * Math.pow(Math.log2(bpm / center) / sig, 2));
    let best = lo, bs = -1; const cand = [];
    for (let b = lo; b <= hi; b += 0.1) { const r = raw(b), v = r * prior(b); cand.push([b, r]); if (v > bs) { bs = v; best = b; } }
    // fine refine ±0.5 bpm (0.02 step)
    let b2 = best, s2 = -1; for (let b = Math.max(lo, best - 0.5); b <= Math.min(hi, best + 0.5); b += 0.02) { const v = raw(b) * prior(b); if (v > s2) { s2 = v; b2 = b; } }
    best = b2;
    if (!(s2 > 0)) return fallback();
    // (2배/절반 자동 바꾸기는 넣지 않음: 빗살 점수는 절반 템포에서도 높게 나와 오히려 틀림 — 41곡 시험)
    const info = { raw: +raw(best).toFixed(4) };
    info.bpm = +best.toFixed(2);
    return { bpm: best, info };
  }
  // 박 시각들에서 BPM: 8박 간격의 중앙값 (정수 프레임 양자화를 피함)
  function beatBpm(beats) {
    const K = Math.min(8, Math.max(1, beats.length - 1)), iv = [];
    for (let i = 0; i + K < beats.length; i++) iv.push((beats[i + K] - beats[i]) / K);
    const sorted = iv.sort((a, b) => a - b); return 60 / (sorted[sorted.length >> 1] || 0.5);
  }

  function trackBeats(env, fps, bpm, tightness = 100) {
    const P = fps * 60 / bpm, N = env.length;
    const score = new Float32Array(N), back = new Int32Array(N).fill(-1);
    for (let t = 0; t < N; t++) {
      let best = -1e9, bi = -1;
      const a = Math.round(t - 2 * P), b = Math.round(t - P / 2);
      for (let tau = Math.max(0, a); tau <= b; tau++) {
        const v = score[tau] - tightness * Math.pow(Math.log((t - tau) / P), 2);
        if (v > best) { best = v; bi = tau; }
      }
      score[t] = env[t] + (bi >= 0 ? best : 0); back[t] = bi;
    }
    // best end in last period
    let end = N - 1, m = -1e9;
    for (let t = Math.max(0, Math.floor(N - P)); t < N; t++) if (score[t] > m) { m = score[t]; end = t; }
    const beats = []; let t = end; while (t >= 0) { beats.push(t); t = back[t]; }
    beats.reverse();
    // extrapolate to cover song edges
    const per = P;
    while (beats.length && beats[0] - per > 0) beats.unshift(Math.round(beats[0] - per));
    while (beats.length && beats[beats.length - 1] + per < N) beats.push(Math.round(beats[beats.length - 1] + per));
    return beats.map(f => f / fps);
  }

  // ---------------- chroma (12) + bass chroma
  function chromaFromSpec(spec, sr, n) {
    const nb = spec[0].length, binHz = sr / n;
    const map = new Int16Array(nb).fill(-1), bassMap = new Int16Array(nb).fill(-1), wt = new Float32Array(nb);
    for (let k = 1; k < nb; k++) {
      const f = k * binHz; if (f < 50 || f > 2500) continue;
      const midi = 69 + 12 * Math.log2(f / 440), pc = ((Math.round(midi) % 12) + 12) % 12;
      const dev = Math.abs(midi - Math.round(midi));
      wt[k] = Math.max(0, 1 - 2 * dev); // closer to semitone center = more weight
      if (f >= 80) map[k] = pc;
      if (f < 260) bassMap[k] = pc;
    }
    const C = [], B = [];
    for (const m of spec) {
      const c = new Float32Array(12), b = new Float32Array(12);
      for (let k = 1; k < nb; k++) {
        const v = Math.sqrt(m[k]) * wt[k];
        if (map[k] >= 0) c[map[k]] += v;
        if (bassMap[k] >= 0) b[bassMap[k]] += v;
      }
      C.push(c); B.push(b);
    }
    return { C, B };
  }
  function norm(v) { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map(x => x / s); }
  function pooled(frames, times, a, b) { // average frames between times a..b
    const v = new Float32Array(12); let c = 0;
    for (let i = 0; i < frames.length; i++) { if (times[i] >= a && times[i] < b) { for (let j = 0; j < 12; j++) v[j] += frames[i][j]; c++; } }
    if (!c) { let best = 0, bd = 1e9; for (let i = 0; i < times.length; i++) { const d = Math.abs(times[i] - a); if (d < bd) { bd = d; best = i; } } return Float32Array.from(frames[best]); }
    return v.map(x => x / c);
  }

  // ---------------- key
  const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(a, b) { const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n; let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return s / Math.sqrt(sa * sb + 1e-12); }
  function detectKey(chromaSum) {
    let best = { r: -2 };
    for (let t = 0; t < 12; t++) for (const [mode, prof] of [['major', KMAJ], ['minor', KMIN]]) {
      const p = prof.map((_, i) => prof[(i - t + 12) % 12]);
      const r = corr(chromaSum, p);
      if (r > best.r) best = { tonic: t, mode, r };
    }
    return best;
  }
  // fifths for key signature (major tonic pc, or relative major for minor)
  const MAJ_FIFTHS = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: -6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };
  // 멜로디 음표(초 단위 길이)로 조성 찾기 — 보컬만 올린 파일용 (반주가 없어 크로마 조성이 흔들림)
  // 전체 곡: 크로마 조성은 그대로 두되, 멜로디 음이 다른 조표에 뚜렷이 더 잘 맞으면(음계 밖 비율 8%p 이상 차이) 멜로디 조성을 씀
  // (41곡 시험: D→Dm 2곡 바로잡힘, 나머지 39곡 그대로 — mg-test/mx, 2026-12-07)
  function checkKeyWithMelody(notes, ck, margin = 0.08) {
    const h = new Float32Array(12); for (const n of notes) h[((n.pitch % 12) + 12) % 12] += Math.min(2, n.off - n.on);
    const tot = h.reduce((a, b) => a + b, 0) || 1;
    const outW = k => { const maj = k.mode === 'major' ? k.tonic : (k.tonic + 3) % 12; let s = 0; for (let p = 0; p < 12; p++) if (![0, 2, 4, 5, 7, 9, 11].includes((p - maj + 12) % 12)) s += h[p]; return s / tot; };
    const mk = detectKey(Array.from(h));
    return outW(ck) - outW(mk) > margin ? mk : null;
  }
  function keyFromNotes(notes) { const h = new Float32Array(12); for (const n of notes) h[((n.pitch % 12) + 12) % 12] += Math.min(2, n.off - n.on); return detectKey(Array.from(h)); }
  function keyFifths(key) { const maj = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12; return MAJ_FIFTHS[maj]; }
  const NAMES_S = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const NAMES_F = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  function pcName(pc, fifths) { return (fifths < 0 ? NAMES_F : NAMES_S)[((pc % 12) + 12) % 12]; }
  function keyName(key) { const f = keyFifths(key); return pcName(key.tonic, f) + (key.mode === 'minor' ? 'm' : ''); }

  // ---------------- chords per beat (templates + Viterbi)
  function chordTemplates() {
    const T = [];
    for (let r = 0; r < 12; r++) {
      for (const [q, iv] of [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['dim', [0, 3, 6]], ['m7b5', [0, 3, 6, 10]], ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]]]) {
        const v = new Float32Array(12); iv.forEach((x, i) => v[(r + x) % 12] = i === 0 ? 1.2 : 1); T.push({ root: r, q, v: norm(v), iv });
      }
    }
    return T;
  }
  function detectChords(beatChroma, beatBass, key) {
    const T = chordTemplates(), N = beatChroma.length, K = T.length;
    const fifths = keyFifths(key);
    const scale = key.mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10, 11];
    const inKey = T.map(t => scale.includes((t.root - key.tonic + 12) % 12) ? 1 : 0);
    const obs = [];
    for (let i = 0; i < N; i++) {
      const c = norm(beatChroma[i]), b = norm(beatBass[i]);
      obs.push(T.map((t, k) => {
        let s = 0; for (let j = 0; j < 12; j++) s += c[j] * t.v[j];
        s += 0.35 * b[t.root];
        if (t.iv.length > 3) {
          // Prefer a triad unless the extra seventh is actually supported.
          const tones = t.iv.map(i => c[(t.root + i) % 12]);
          const strongest = Math.max(...tones);
          s -= .05;
          if (tones[3] < .4 * strongest) s -= .18;
        } else if (t.q === 'sus4' || t.q === 'sus2' || t.q === 'dim') s -= .02;
        s += 0.06 * inKey[k];
        return s;
      }));
    }
    // Viterbi with self-transition bonus
    const stay = 0.22, dp = new Float32Array(K), bp = [];
    for (let k = 0; k < K; k++) dp[k] = obs[0][k];
    for (let i = 1; i < N; i++) {
      let mx = -1e9, mk = 0; for (let k = 0; k < K; k++) if (dp[k] > mx) { mx = dp[k]; mk = k; }
      const nd = new Float32Array(K), b = new Int16Array(K);
      for (let k = 0; k < K; k++) {
        const a = dp[k] + stay;
        if (a >= mx) { nd[k] = a + obs[i][k]; b[k] = k; } else { nd[k] = mx + obs[i][k]; b[k] = mk; }
      }
      bp.push(b); dp.set(nd);
    }
    let k = 0, mx = -1e9; for (let j = 0; j < K; j++) if (dp[j] > mx) { mx = dp[j]; k = j; }
    const path = new Array(N); path[N - 1] = k;
    for (let i = N - 2; i >= 0; i--) { k = bp[i][k]; path[i] = k; }
    return path.map(k => ({ root: T[k].root, q: T[k].q, name: pcName(T[k].root, fifths) + T[k].q }));
  }

  // key refinement from the chord sequence (diatonic fit + tonic/dominant weight + profile correlation)
  function keyFromChords(chords, chroma) {
    let best = null;
    const n = chords.length, last = chords.slice(-Math.min(8, n)), first = chords.slice(0, Math.min(8, n));
    for (let t = 0; t < 12; t++) for (const mode of ['major', 'minor']) {
      const maj = mode === 'major' ? t : (t + 3) % 12;
      const dia = { [maj]: '', [(maj + 2) % 12]: 'm', [(maj + 4) % 12]: 'm', [(maj + 5) % 12]: '', [(maj + 7) % 12]: '', [(maj + 9) % 12]: 'm', [(maj + 11) % 12]: 'dim' };
      if (mode === 'minor') dia[(t + 7) % 12 + 100] = ''; // harmonic-minor V (E in Am)
      let s = 0;
      for (const c of chords) {
        const q = ['7','maj7'].includes(c.q) ? '' : c.q === 'm7' ? 'm' : c.q === 'm7b5' ? 'dim' : c.q;
        if (dia[c.root] === q) s += 1; else if (mode === 'minor' && c.root === (t + 7) % 12 && q === '') s += 0.8;
        if (c.root === t && (q === (mode === 'major' ? '' : 'm'))) s += 0.35;
        if (c.root === (t + 7) % 12 && q === '') s += 0.15;
      }
      s /= n;
      const fin = last.filter(c => c.root === t && ((mode === 'major' ? ['', 'maj7'].includes(c.q) : ['m', 'm7'].includes(c.q)))).length / last.length;
      const ini = first.filter(c => c.root === t && ((mode === 'major' ? ['', 'maj7'].includes(c.q) : ['m', 'm7'].includes(c.q)))).length / first.length;
      const prof = (mode === 'major' ? KMAJ : KMIN).map((_, i, P) => P[(i - t + 12) % 12]);
      const sc = s + 0.25 * fin + 0.1 * ini + 0.3 * corr(chroma, prof);
      if (!best || sc > best.sc) best = { tonic: t, mode, sc };
    }
    return best;
  }

  // ---------------- downbeat (meter 4, optional 3)
  function detectDownbeat(beatChroma, beatBass, beatOnset, chords) {
    const res = {};
    for (const M of [4, 3]) {
      const sc = new Array(M).fill(0), cnt = new Array(M).fill(0);
      for (let i = 1; i < beatChroma.length; i++) {
        let change = chords[i].name !== chords[i - 1].name ? 1 : 0;
        const a = norm(beatChroma[i]), b = norm(beatChroma[i - 1]); let d = 0; for (let j = 0; j < 12; j++) d += (a[j] - b[j]) ** 2;
        const v = change + 0.5 * Math.sqrt(d) + 0.15 * beatOnset[i];
        sc[i % M] += v; cnt[i % M]++;
      }
      const m = sc.map((s, i) => s / (cnt[i] || 1));
      let best = 0; for (let i = 1; i < M; i++) if (m[i] > m[best]) best = i;
      const others = m.filter((_, i) => i !== best), mo = others.reduce((a, b) => a + b, 0) / others.length;
      res[M] = { phase: best, contrast: (m[best] - mo) / (mo + 1e-6) };
    }
    const meter = res[3].contrast > res[4].contrast * 1.6 && res[3].contrast > 0.5 ? 3 : 4;
    return { meter, phase: res[meter].phase, res };
  }

  // ---------------- YIN pitch tracking (monophonic voice)
  async function yinPitch(x, sr, hop, onp, P = {}) {
    const W = 512, tauMin = Math.floor(sr / (P.fmax ?? 1000)), tauMax = Math.ceil(sr / (P.fmin ?? 65));
    const duration = x.length / sr;
    // A centered frame is timestamped at its analysis window midpoint. Padding
    // lets preserve mode inspect the very first and last samples without losing
    // the ends of a phrase; the old detector stays unchanged for other modes.
    const centered = !!P.centered;
    const nf = centered ? Math.ceil(x.length / hop) : Math.max(0, Math.floor((x.length - W - tauMax) / hop) + 1);
    if (centered) {
      const padded = new Float32Array(x.length + W + tauMax);
      padded.set(x, W / 2); x = padded;
    }
    const f0 = new Float32Array(Math.max(0, nf)), conf = new Float32Array(Math.max(0, nf)), rms = new Float32Array(Math.max(0, nf));
    const d = new Float32Array(tauMax + 1);
    const octaveHint = P.octaveEvidence ? new Float32Array(nf) : null;
    for (let f = 0; f < nf; f++) {
      const o = f * hop;
      let e = 0; for (let i = 0; i < W; i++) e += x[o + i] * x[o + i]; rms[f] = Math.sqrt(e / W);
      if ((f & 255) === 0) { onp && onp(f / nf); await sleep0(); }
      if (rms[f] < 1e-4) { f0[f] = 0; conf[f] = 0; continue; }
      for (let tau = 1; tau <= tauMax; tau++) { let s = 0; for (let i = 0; i < W; i++) { const v = x[o + i] - x[o + i + tau]; s += v * v; } d[tau] = s; }
      let run = 0, best = -1; d[0] = 1;
      for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; d[tau] = d[tau] * tau / (run || 1); }
      let gmin = 1e9; for (let tau = tauMin; tau < tauMax; tau++) if (d[tau] < gmin) gmin = d[tau];
      if (gmin > 0.4) { f0[f] = 0; conf[f] = 0; continue; }
      // first local minimum that is below the absolute threshold or close to the global minimum (avoids octave-down errors)
      const thr = Math.max(0.2, gmin + 0.08);
      for (let tau = tauMin + 1; tau < tauMax - 1; tau++) { if (d[tau] < thr && d[tau] <= d[tau - 1] && d[tau] <= d[tau + 1]) { best = tau; break; } }
      if (best < 0) { for (let tau = tauMin; tau < tauMax; tau++) if (d[tau] === gmin) { best = tau; break; } }
      const a = d[best - 1], b = d[best], c = d[best + 1] ?? b; const den = a - 2 * b + c;
      const t = best + (den !== 0 ? 0.5 * (a - c) / den : 0);
      f0[f] = sr / t; conf[f] = 1 - b;
      // A strong even harmonic can make half the fundamental period
      // appear acceptable. Retain a competing double-period minimum, but
      // don't select it here: actual octave leaps also have double periods.
      if (octaveHint && 2*t <= tauMax) {
        const radius=Math.max(2,Math.ceil(2*t*.035));
        let alt=-1;
        for(let z=Math.max(tauMin+1,Math.round(2*t)-radius);z<=Math.min(tauMax-1,Math.round(2*t)+radius);z++)
          if(d[z]<=d[z-1]&&d[z]<=d[z+1]&&(alt<0||d[z]<d[alt]))alt=z;
        if(alt>0&&b-d[alt]>.045&&d[alt]<.55*b&&d[alt]<.12){
          const den=d[alt-1]-2*d[alt]+d[alt+1];
          const at=alt+(den? .5*(d[alt-1]-d[alt+1])/den:0);
          if(Math.abs(at/(2*t)-1)<.035)octaveHint[f]=sr/at;
        }
      }

    }
    onp && onp(1);
    return { f0, conf, rms, hop, sr, centered, duration, ...(octaveHint ? {octaveHint} : {}) };
  }
  function highpass(x, sr, fc) { // 2nd-order Butterworth, in place
    const w = Math.tan(Math.PI * fc / sr), q = Math.SQRT1_2, n = 1 / (1 + w / q + w * w);
    const b0 = n, b1 = -2 * n, b2 = n, a1 = 2 * (w * w - 1) * n, a2 = (1 - w / q + w * w) * n; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let k = 0; k < 2; k++) { x1 = x2 = y1 = y2 = 0; for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; x[i] = v; } }
    return x;
  }
  function median(arr) { const a = Array.from(arr).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0; }

  // Recover a quiet but periodic isolated phrase only when it rises clearly
  // above its nearby noise floor. Never relax the gate on a mixed song.
  function recoverQuietPitch(m, P, gate, fps, minPitchHz=55) {
    const { f0, conf, rms } = P, n = m.length, q = new Float32Array(n);
    const low = Math.max(.0004, gate * .18), side = Math.max(2, Math.round(.16 * fps));
    for (let i=0;i<n;i++)
      if (!m[i] && f0[i]>=minPitchHz && f0[i]<1100 && conf[i]>=.83 && rms[i]>=low)
        q[i]=69+12*Math.log2(f0[i]/440);
    const minLen=Math.max(5,Math.ceil(.09*fps));
    for(let a=0;a<n;){
      if(!q[a]){a++;continue;}
      let b=a+1;while(b<n&&q[b])b++;
      if(b-a>=minLen){
        let stable=0;
        for(let j=a+1;j<b;j++)if(Math.abs(q[j]-q[j-1])<=.55)stable++;
        const levels=Array.from(rms.slice(a,b)).sort((x,y)=>x-y), signal=levels[Math.floor(levels.length*.75)];
        // Both ends need evidence of a lower local background, except a
        // phrase that actually touches the start/end of the recording.
        const floor=(start,end)=>{
          let best=Infinity;
          for(let j=Math.max(0,start);j<Math.min(n,end);j++)best=Math.min(best,rms[j]);
          return best;
        };
        const left=a<=Math.round(.04*fps)?0:floor(a-side,a);
        const right=n-b<=Math.round(.04*fps)?0:floor(b,b+side);
        if(stable/(b-a-1)>=.8 && Math.max(left,right)<signal*.4)
          for(let j=a;j<b;j++)m[j]=q[j];
      }
      a=b;
    }
  }

  // Only an isolated short upper-octave island, supported by the original
  // YIN double-period evidence AND stable lower neighbours, is corrected.
  // Never bridge silence or change the measured F0 array.
  function recoverOctaveIslands(m,P,fps){
    if(!P.octaveHint)return null;
    const n=m.length, guard=new Uint8Array(n), span=Math.max(3,Math.round(.07*fps));
    const maxLen=Math.max(3,Math.round(.18*fps)), pad=Math.max(2,Math.round(.055*fps));
    const stable=(a,b,ref)=>{let count=0;for(let j=a;j<b;j++)if(m[j]&&Math.abs(m[j]-ref)<.8)count++;return count>=span-1;};
    for(let a=span;a<n-span;){
      if(!m[a]){a++;continue;}
      let l=a-1;if(!m[l])l--; // tolerate only a single uncertain frame
      if(l<span-1||!m[l]||Math.abs(m[a]-m[l]-12)>.8){a++;continue;}
      const ref=median(m.slice(l-span+1,l+1));
      if(!ref||!stable(l-span+1,l+1,ref)||Math.abs(m[a]-ref-12)>.8){a++;continue;}
      let b=a+1;while(b<n&&m[b]&&Math.abs(m[b]-ref-12)<.8)b++;
      let r=b;if(!m[r])r++;
      if(b-a>=3&&b-a<=maxLen&&r+span<=n&&m[r]&&Math.abs(m[r]-ref)<.8&&stable(r,r+span,ref)){
        let votes=0;
        for(let j=a;j<b;j++){
          const alt=P.octaveHint[j]?69+12*Math.log2(P.octaveHint[j]/440):0;
          if(alt&&Math.abs(alt-ref)<.8)votes++;
        }
        if(votes>=3&&votes/(b-a)>=.7){
          for(let j=a;j<b;j++)m[j]-=12;
          // A harmonic balance change may also lower the measured RMS.
          // Don't introduce a re-attack for that same evidenced island.
          guard.fill(1,Math.max(0,a-pad),Math.min(n,b+pad));
        }
      }
      a=b;
    }
    return guard;
  }

  // segment f0 into notes (seconds)
  function segmentNotes(P, opts = {}) {
    const { f0, conf, rms, hop, sr } = P, fps = sr / hop, N = f0.length;
    const rmsMax = median(Array.from(rms).filter(v => v > 1e-4).sort((a, b) => b - a).slice(0, Math.max(1, Math.floor(N * 0.1))));
    const gate = rmsMax * (opts.gate ?? 0.08);
    const m = new Float32Array(N);
    const A = P.act, vad = opts.vad || 0;
    const actAt = i => { if (!A || !vad) return 1; const t = (i * hop + (P.centered ? 0 : 256)) / sr; const k = Math.round((t - A.off) * A.fps); return A.v[Math.max(0, Math.min(A.v.length - 1, k))]; };
    const minPitchHz=opts.preserve?Math.max(29,Math.min(65,Number(opts.minPitchHz)||55)):65;
    for (let i = 0; i < N; i++) m[i] = (f0[i] >= minPitchHz && f0[i] < 1100 && conf[i] > 0.6 && rms[i] > gate && actAt(i) >= vad) ? 69 + 12 * Math.log2(f0[i] / 440) : 0;
    if(opts.preserve && opts.recoverQuiet && !vad && gate>0)recoverQuietPitch(m,P,gate,fps,minPitchHz);
    const octaveGuard=opts.preserve&&opts.octaveEvidence&&!vad?recoverOctaveIslands(m,P,fps):null;
    // tuning offset
    const fr = []; for (const v of m) if (v) fr.push(v - Math.round(v));
    let tune = 0; if (fr.length) { let bs = 1e9; for (let t = -0.5; t < 0.5; t += 0.02) { let s = 0; for (const v of fr) { let d = v - t; d -= Math.round(d); s += d * d; } if (s < bs) { bs = s; tune = t; } } }
    if (opts.preserve) {
      const cx = fr.reduce((s, v) => s + Math.cos(2 * Math.PI * v), 0), cy = fr.reduce((s, v) => s + Math.sin(2 * Math.PI * v), 0);
      // Broad vibrato can cluster near half-semitones; don't interpret that
      // weak circular concentration as a global detuning correction.
      if (Math.hypot(cx, cy) < 0.65 * fr.length) tune = 0;
      return { notes: segmentPreserved(m, rms, fps, tune, P.duration, octaveGuard), tune };
    }
    // median smoothing (기본 ±3프레임; 2.1단계 AI 보컬은 ±0.06초 — 41곡 시험에서 약간 나음)
    const sw = opts.smooth ? Math.max(1, Math.round(opts.smooth * fps)) : 3;
    const sm = new Float32Array(N);
    for (let i = 0; i < N; i++) { if (!m[i]) continue; const w = []; for (let j = i - sw; j <= i + sw; j++) if (j >= 0 && j < N && m[j]) w.push(m[j]); sm[i] = median(w) - tune; }
    // energy onsets for repeated notes
    const notes = []; let cur = null;
    const minLen = Math.round(0.07 * fps);
    const close = () => { if (cur && cur.e - cur.s >= minLen) { cur.pitch = Math.round(median(cur.p)); notes.push(cur); } cur = null; };
    for (let i = 0; i < N; i++) {
      if (!sm[i]) { if (cur && i - cur.e > 2) close(); continue; }
      const rise = i > 3 && rms[i] > 1.8 * rms[i - 3] && rms[i - 3] > 0;
      if (!cur) { cur = { s: i, e: i + 1, p: [sm[i]] }; continue; }
      const med = median(cur.p.slice(-8));
      let jump = Math.abs(sm[i] - med) > 0.8;
      if (jump) { // confirm for 3 frames
        let ok = true; for (let j = i; j < i + 3 && j < N; j++) if (!sm[j] || Math.abs(sm[j] - med) <= 0.8) ok = false;
        jump = ok;
      }
      if (jump || (rise && cur.e - cur.s > minLen * 2)) { close(); cur = { s: i, e: i + 1, p: [sm[i]] }; }
      else { cur.e = i + 1; cur.p.push(sm[i]); }
    }
    close();
    let ns = notes.map(n => { const c = n.p.slice(Math.floor(n.p.length * 0.2), Math.ceil(n.p.length * 0.8)); const r = median(c.length ? c : n.p); return { on: n.s / fps, off: n.e / fps, pitch: Math.round(r), raw: r }; });
    // merge very short fragments (glides, vibrato wobble) into the neighbour with the nearest pitch
    const minDur = opts.minDur ?? 0.11;
    for (let pass = 0; pass < 3; pass++) {
      const out = [];
      for (let i = 0; i < ns.length; i++) {
        const n = ns[i]; if (n.off - n.on >= minDur) { out.push(n); continue; }
        const prev = out[out.length - 1], next = ns[i + 1];
        const mg = opts.mergeGap ?? 0.05, cp = prev && n.on - prev.off < mg ? Math.abs(prev.pitch - n.pitch) : 99, cn = next && next.on - n.off < mg ? Math.abs(next.pitch - n.pitch) : 99;
        if (cp <= cn && cp <= 2) prev.off = n.off;
        else if (cn < 99 && cn <= 2) next.on = n.on;
        else if (n.off - n.on >= 0.07 && cp > 2 && cn > 2) out.push(n); // isolated short note: keep
      }
      ns = out;
    }
    // join consecutive same-pitch notes with a tiny gap and no energy re-attack
    const jg = opts.joinGap ?? 0.03; let j = []; for (const n of ns) { const l = j[j.length - 1]; if (l && l.pitch === n.pitch && n.on - l.off < jg) { l.off = n.off; continue; } j.push(n); }
    // 음역 제한: 곡 전체 중심 음높이에서 너무 먼 음(베이스·높은 반주 소리)은 버림. 한 옥타브 차이는 옥타브 정리에서 고침
    if (opts.range > 0 && j.length > 8) {
      const w = []; for (const n of j) for (let k = 0; k < Math.max(1, Math.round((n.off - n.on) * 20)); k++) w.push(n.pitch);
      const med = median(w); j = j.filter(n => { const d = Math.abs(n.pitch - med); return d <= opts.range || (Math.abs(d - 12) <= opts.range - 6); });
    }
    return { notes: j, tune };
  }

  // Find smooth, periodic vocal vibrato using the continuous pitch contour.
  // A genuine trill has stable pitch plateaus; do not flatten those.
  // No note times, gaps or non-preserve processing are changed by this step.
  function vibratoCenters(m, fps) {
    const n = Math.round(.55 * fps), stride = Math.max(1, Math.round(.065 * fps));
    const sums = new Float32Array(m.length), weights = new Uint16Array(m.length);
    if (n < 20 || m.length < n) return m;
    const bases = [];
    for (let hz = 4; hz <= 8; hz += .25) {
      const c = Array.from({length:n}, (_,i) => Math.cos(2*Math.PI*hz*i/fps));
      const s = Array.from({length:n}, (_,i) => Math.sin(2*Math.PI*hz*i/fps));
      const cm = c.reduce((a,b)=>a+b,0)/n, sm = s.reduce((a,b)=>a+b,0)/n;
      let cc=0,ss=0,cs=0;
      for (let i=0;i<n;i++) { c[i]-=cm;s[i]-=sm;cc+=c[i]*c[i];ss+=s[i]*s[i];cs+=c[i]*s[i]; }
      bases.push({c,s,cc,ss,cs,cm,sm,det:cc*ss-cs*cs});
    }
    function scan(start) {
      let lo=Infinity,hi=-Infinity,sum=0,flat=0;
      for(let i=0;i<n;i++){
        const v=m[start+i]; if(!v)return;
        lo=Math.min(lo,v);hi=Math.max(hi,v);sum+=v;
        if(i&&Math.abs(v-m[start+i-1])<.055)flat++;
      }
      if(hi-lo<1.35||hi-lo>3.05||flat/(n-1)>.28)return;
      const mean=sum/n;let energy=0;
      for(let i=0;i<n;i++)energy+=(m[start+i]-mean)**2;
      let best=.90, center=null;
      for(const b of bases){
        let yc=0,ys=0;
        for(let i=0;i<n;i++){const v=m[start+i]-mean;yc+=v*b.c[i];ys+=v*b.s[i];}
        const a=(yc*b.ss-ys*b.cs)/b.det, z=(ys*b.cc-yc*b.cs)/b.det;
        const r=(a*yc+z*ys)/energy, mid=mean-a*b.cm-z*b.sm, amp=Math.hypot(a,z);
        if(r>best&&amp>=.64&&amp<=1.5&&Math.abs(mid-Math.round(mid))<.33){best=r;center=mid;}
      }
      if(center==null)return;
      for(let i=start;i<start+n;i++){sums[i]+=center;weights[i]++;}
    }
    // Align windows to each voiced run's edges as well as its interior.
    for(let a=0;a<m.length;){
      if(!m[a]){a++;continue;}
      let b=a+1;while(b<m.length&&m[b])b++;
      if(b-a>=n){for(let i=a;i+n<=b;i+=stride)scan(i);if((b-a-n)%stride)scan(b-n);}
      a=b;
    }
    const result=m.slice();
    for(let i=0;i<result.length;i++)if(weights[i])result[i]=sums[i]/weights[i];
    return result;
  }

  // Preservation mode: do not glue adjacent syllables, erase short
  // chromatic notes, or fill measured silence. Only smooth within a voiced run.
  function segmentPreserved(m, rms, fps, tune, duration, octaveGuard) {
    m = vibratoCenters(m, fps);
    const N = m.length, sm = new Float32Array(N), notes = [];
    for (let i = 0; i < N; i++) {
      if (!m[i]) continue;
      const w = [m[i]];
      for (const dir of [-1, 1]) for (let k = 1; k <= 2; k++) {
        const j = i + k * dir; if (j < 0 || j >= N || !m[j]) break;
        w.push(m[j]);
      }
      sm[i] = median(w) - tune;
    }
    const minFrames = Math.max(3, Math.round(0.045 * fps));
    const jumpFrames = Math.max(2, Math.round(0.045 * fps));
    const end = Number.isFinite(duration) ? duration : N / fps;
    const time = i => Math.min(end, Math.max(0, (i - 0.5) / fps));
    let cur = null;
    const close = () => {
      if (cur && cur.p.length >= minFrames) {
        const raw = median(cur.p), on = time(cur.s), off = time(cur.e);
        if (off > on) notes.push({ on, off, pitch: Math.round(raw), raw });
      }
      cur = null;
    };
    for (let i = 0; i < N; i++) {
      if (!sm[i]) { if (cur && i - cur.e >= 1) close(); continue; }
      if (cur) {
        // A single unreliable frame can be tolerated; a longer gap closes
        // the note. Sustained semitone changes require consistent evidence.
        // Center the reference on the note, not the last vibrato excursion.
        const ref = Math.round(median(cur.p.slice(-Math.max(8, Math.round(.37 * fps)))));
        let jump = Math.abs(sm[i] - ref) >= 0.82;
        for (let k = 0; jump && k < jumpFrames; k++)
          if (!sm[i + k] || Math.abs(sm[i + k] - ref) < 0.75 ||
              Math.sign(sm[i + k] - ref) !== Math.sign(sm[i] - ref)) jump = false;
        // Repeated pitch can still be a new note after an audible re-attack.
        const k = Math.max(1, Math.round(0.03 * fps));
        const rise = i >= k && rms[i - k] > 0 && rms[i] > 2 * rms[i - k]
          && cur.e - cur.s >= Math.round(0.09 * fps);
        // A short silence can be masked by YIN's 46 ms RMS window. Split at
        // a clear local energy valley with recovery on both sides, but only
        // when the neighbouring frames agree on pitch (not a pitch change).
        const valleyK = Math.max(2, Math.round(.035 * fps));
        const valley = i >= valleyK && i + valleyK < N && cur.e - cur.s >= Math.round(.09 * fps)
          && rms[i] <= rms[i - 1] && rms[i] < rms[i + 1]
          && rms[i] < .68 * Math.min(rms[i - valleyK], rms[i + valleyK])
          && sm[i - valleyK] && sm[i + valleyK]
          && Math.abs(sm[i - valleyK] - ref) < .7 && Math.abs(sm[i + valleyK] - ref) < .7;
        if (jump || (!octaveGuard?.[i] && (rise || valley))) close();
      }
      if (!cur) cur = { s: i, e: i + 1, p: [sm[i]] };
      else { cur.e = i + 1; cur.p.push(sm[i]); }
    }
    close();
    return notes;
  }

  // seconds -> beat position (float) by interpolation on beat times
  function makeGrid(beats) {
    // Preserve input order and remove invalid/duplicate timestamps. An
    // empty grid has a usable origin; do not mutate the caller's beat array.
    const valid = [];
    for (const t of beats || []) if (Number.isFinite(t) && (!valid.length || t > valid[valid.length - 1])) valid.push(t);
    beats = valid.length ? valid : [0];
    const n = beats.length;
    // At the song edges use the adjacent measured interval, not the average
    // tempo of the entire recording (which can misplace pickups and endings).
    const before = n > 1 ? beats[1] - beats[0] : 0.5;
    const after = n > 1 ? beats[n - 1] - beats[n - 2] : 0.5;
    return {
      beats,
      pos(t) {
        if (t <= beats[0]) return (t - beats[0]) / before;
        if (t >= beats[n - 1]) return n - 1 + (t - beats[n - 1]) / after;
        let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (beats[m] <= t) lo = m; else hi = m; }
        return lo + (t - beats[lo]) / (beats[hi] - beats[lo]);
      },
      time(p) {
        if (p <= 0) return beats[0] + p * before;
        if (p >= n - 1) return beats[n - 1] + (p - n + 1) * after;
        const i = Math.floor(p); return beats[i] + (p - i) * (beats[i + 1] - beats[i]);
      }
    };
  }

  // ---------------- full rhythm/harmony analysis
  async function analyzeHarmony(mono22, sr, prog, opts = {}) {
    const n = 2048, hop = 512;
    prog && prog('스펙트럼 분석', 0.02);
    const spec = await stftMag(mono22, n, hop, f => prog && prog('스펙트럼 분석', 0.02 + 0.25 * f));
    const fps = sr / hop;
    const env = onsetEnvelope(spec, sr, n);
    prog && prog('템포·박 찾기', 0.3); await sleep0();
    let bpm, tempoInfo = null;
    if (opts.tempo === 1) bpm = estimateTempo(env, fps);
    else { const tf = tempoFine(env, fps, opts.vocalOnly ? { center: 95, sigma: 0.6 } : {}); bpm = tf.bpm; tempoInfo = tf.info; }
    const beats = trackBeats(env, fps, bpm);
    // refine bpm from beat intervals
    if (opts.tempo === 1) { const iv = []; for (let i = 1; i < beats.length; i++) iv.push(beats[i] - beats[i - 1]); bpm = 60 / median(iv); }
    else bpm = beatBpm(beats);
    prog && prog('코드·조성 분석', 0.45); await sleep0();
    const spec2 = await stftMag(opts.chromaSrc || mono22, 4096, 1024, f => prog && prog('코드·조성 분석', 0.45 + 0.3 * f));
    const { C, B } = chromaFromSpec(spec2, sr, 4096);
    const ctimes = C.map((_, i) => (i * 1024 + 2048) / sr);
    const sum = new Float32Array(12); for (const c of C) for (let j = 0; j < 12; j++) sum[j] += c[j];
    const bsum = new Float32Array(12); for (const c of B) for (let j = 0; j < 12; j++) bsum[j] += c[j];
    const kc = sum.map((v, j) => v / (Math.max(...sum) || 1) + 0.5 * bsum[j] / (Math.max(...bsum) || 1));
    const key = detectKey(kc);
    const bc = [], bb = [], bo = [];
    for (let i = 0; i < beats.length; i++) {
      const a = beats[i], b = i + 1 < beats.length ? beats[i + 1] : a + 60 / bpm;
      bc.push(pooled(C, ctimes, a, b)); bb.push(pooled(B, ctimes, a, b));
      const fi = Math.round(a * fps); bo.push(env[fi] || 0);
    }
    let chordsBeat = detectChords(bc, bb, key);
    const key2 = keyFromChords(chordsBeat, kc);
    if (key2.tonic !== key.tonic || key2.mode !== key.mode) { key.tonic = key2.tonic; key.mode = key2.mode; chordsBeat = detectChords(bc, bb, key); }
    const db = detectDownbeat(bc, bb, bo, chordsBeat);
    prog && prog('마디 정리', 0.8);
    return { bpm, beats, key, keyName: keyName(key), fifths: keyFifths(key), chordsBeat, meter: db.meter, phase: db.phase, env, fps, dbInfo: db.res, tempoInfo };
  }

  // one chord per half bar (or bar) — readable chord chart
  function barChords(H) {
    const M = H.meter, out = []; const cb = H.chordsBeat;
    const first = H.phase; // index of first downbeat
    for (let s = first - M; s < cb.length; s += M) {
      const bar = [];
      const halves = M === 4 ? [[0, 2], [2, 4]] : [[0, 3]];
      for (const [a, b] of halves) {
        const cnt = {}; for (let i = s + a; i < s + b; i++) if (i >= 0 && i < cb.length) { cnt[cb[i].name] = (cnt[cb[i].name] || 0) + 1 + (i === s + a ? 0.5 : 0); }
        const names = Object.keys(cnt); if (!names.length) { bar.push(null); continue; }
        names.sort((p, q) => cnt[q] - cnt[p]);
        const nm = names[0]; const ref = cb.slice(Math.max(0, s + a), s + b).find(c => c.name === nm);
        bar.push({ beat: a, ...ref });
      }
      if (bar.length === 2 && bar[1] && bar[0] && bar[1].name === bar[0].name) bar.pop();
      out.push({ startBeat: s, chords: bar.filter(Boolean) });
    }
    return out;
  }

  return { detectChords, onsetEnvelope, tempoFine, beatBpm, keyFromNotes, checkKeyWithMelody, highpass, decodeFile, decodeArrayBuffer, channels, resampleMono, resampleArray, centerVocal, fft, ifft, stftMag, analyzeHarmony, barChords, yinPitch, segmentNotes, makeGrid, median, keyName, keyFifths, pcName, detectKey, sleep0, NAMES_S, NAMES_F };
})();




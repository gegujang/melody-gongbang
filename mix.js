/* 믹스·마스터링: 장르 프리셋, 3밴드 EQ, M/S 스테레오 와이드너, 새추레이션, 컴프, ITU-R BS.1770 LUFS, 4배 오버샘플 트루피크, 리미터, WAV/MP3 */
'use strict';
const Mix = (() => {
  const SR = 44100;
  const dB = x => Math.pow(10, x / 20);

  const PRESETS = {
    standard: { label: '표준 (밸런스)', eqLow: 0, eqMid: 0, eqHigh: 0, width: 100, warmth: false, target: -15 },
    ballad:   { label: '발라드 (따뜻한 보컬)', eqLow: 1.5, eqMid: 1.0, eqHigh: 1.5, width: 112, warmth: true, target: -15 },
    kpop:     { label: 'K-Pop (선명·펀치감)', eqLow: 2.0, eqMid: 1.5, eqHigh: 3.0, width: 122, warmth: true, target: -13 },
    rock:     { label: '록 / 밴드 (강한 어택)', eqLow: 2.5, eqMid: 2.0, eqHigh: 2.0, width: 118, warmth: true, target: -13 },
    acoustic: { label: '어쿠스틱 / CCM (자연스러움)', eqLow: 0.5, eqMid: 0.5, eqHigh: 2.0, width: 108, warmth: false, target: -16 },
  };

  // K-weighting biquad coefficients for any fs (pyloudnorm formulation)
  function kCoefs(fs) {
    let G = 3.999843853973347, Q = 0.7071752369554196, fc = 1681.974450955533;
    let K = Math.tan(Math.PI * fc / fs), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    const s1 = { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
    Q = 0.5003270373238773; fc = 38.13547087602444; K = Math.tan(Math.PI * fc / fs);
    a0 = 1 + K / Q + K * K;
    const s2 = { b: [1, -2, 1], a: [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
    return [s1, s2];
  }
  function biquad(x, c) {
    const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const [b0, b1, b2] = c.b, [, a1, a2] = c.a;
    for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    return y;
  }
  function lufs(chs, fs = SR) {
    const [s1, s2] = kCoefs(fs);
    const w = chs.map(c => biquad(biquad(c, s1), s2));
    const blk = Math.round(0.4 * fs), hop = Math.round(0.1 * fs), z = [];
    for (let s = 0; s + blk <= w[0].length; s += hop) {
      let sum = 0; for (const c of w) { let e = 0; for (let i = s; i < s + blk; i++) e += c[i] * c[i]; sum += e / blk; }
      z.push(sum);
    }
    const L = v => -0.691 + 10 * Math.log10(v);
    let g = z.filter(v => L(v) > -70); if (!g.length) return -Infinity;
    const rel = L(g.reduce((a, b) => a + b, 0) / g.length) - 10;
    g = g.filter(v => L(v) > rel); if (!g.length) return -Infinity;
    return L(g.reduce((a, b) => a + b, 0) / g.length);
  }

  // 4x polyphase interpolation FIR (windowed sinc)
  const OS = 4, TAPS = 8; let firCache = null;
  function fir() {
    if (firCache) return firCache;
    const ph = [];
    for (let p = 0; p < OS; p++) {
      const h = new Float32Array(TAPS * 2);
      for (let k = -TAPS; k < TAPS; k++) { const t = k + p / OS; const x = Math.PI * t; const s = t === 0 ? 1 : Math.sin(x) / x; const wv = 0.5 + 0.5 * Math.cos(Math.PI * t / TAPS); h[k + TAPS] = s * wv; }
      ph.push(h);
    }
    return (firCache = ph);
  }
  function truePeakDb(chs) {
    let m = 0;
    for (const c of chs) {
      let mx = 0; for (const v of c) if (Math.abs(v) > mx) mx = Math.abs(v);
      const thr = mx * 0.7, ph = fir();
      for (let n = 0; n < c.length; n++) {
        const a0 = Math.abs(c[n]); if (a0 > m) m = a0;
        if (a0 < thr && Math.abs(c[n + 1] || 0) < thr) continue;
        for (let p = 1; p < OS; p++) { const h = ph[p]; let s = 0; for (let k = -TAPS; k < TAPS; k++) { const i = n - k; if (i >= 0 && i < c.length) s += c[i] * h[k + TAPS]; } if (Math.abs(s) > m) m = Math.abs(s); }
      }
    }
    return 20 * Math.log10(m || 1e-9);
  }
  function samplePeakDb(chs) { let m = 0; for (const c of chs) for (const v of c) if (Math.abs(v) > m) m = Math.abs(v); return 20 * Math.log10(m || 1e-9); }

  // look-ahead brickwall limiter driven by the true-peak envelope
  function limit(chs, ceilingDb, fs = SR, lookMs = 5, relMs = 60) {
    const c = dB(ceilingDb), N = chs[0].length;
    const env = new Float32Array(N);
    for (const ch of chs) {
      const thr = c * 0.85, ph = fir();
      for (let n = 0; n < N; n++) {
        let m = Math.abs(ch[n]);
        if (m > thr * 0.8 || Math.abs(ch[n + 1] || 0) > thr * 0.8) for (let p = 1; p < OS; p++) { const h = ph[p]; let s = 0; for (let k = -TAPS; k < TAPS; k++) { const i = n - k; if (i >= 0 && i < N) s += ch[i] * h[k + TAPS]; } if (Math.abs(s) > m) m = Math.abs(s); }
        if (m > env[n]) env[n] = m;
      }
    }
    const L = Math.max(1, Math.round(fs * lookMs / 1000)), gReq = new Float32Array(N);
    for (let n = 0; n < N; n++) gReq[n] = env[n] > c ? c / env[n] : 1;
    const gmin = new Float32Array(N); const dq = []; let head = 0;
    for (let n = 0; n < N + L; n++) {
      if (n < N) { while (dq.length > head && gReq[dq[dq.length - 1]] >= gReq[n]) dq.pop(); dq.push(n); }
      const o = n - L; if (o < 0) continue;
      while (dq[head] < o - L) head++;
      gmin[o] = gReq[dq[head]];
      if (head > 4096) { dq.splice(0, head); head = 0; }
    }
    const rel = Math.exp(-1 / (fs * relMs / 1000)); let g = 1; const gs = new Float32Array(N);
    for (let n = 0; n < N; n++) { g = gmin[n] < g ? gmin[n] : gmin[n] + (g - gmin[n]) * rel; gs[n] = g; }
    let acc = 0; const W = L, out = new Float32Array(N);
    for (let n = 0; n < N; n++) { acc += gs[n]; if (n >= W) acc -= gs[n - W]; out[n] = Math.min(gs[n], acc / Math.min(n + 1, W)); }
    return chs.map(ch => { const y = new Float32Array(N); for (let n = 0; n < N; n++) y[n] = ch[n] * out[n]; return y; });
  }

  // M/S Stereo Width + Soft Analog Warmth
  function applyStereoAndWarmth(chs, widthPct = 100, warmth = false) {
    const L = chs[0], R = chs[1], N = L.length;
    const w = Math.max(0, Math.min(1.6, widthPct / 100));
    const drive = warmth ? 1.35 : 0;
    const norm = warmth ? 1 / Math.tanh(drive) : 1;
    if (Math.abs(w - 1) < 1e-3 && !warmth) return chs;
    const oL = new Float32Array(N), oR = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const m = 0.5 * (L[i] + R[i]), s = 0.5 * (L[i] - R[i]) * w;
      let l = m + s, r = m - s;
      if (warmth) {
        l = Math.tanh(l * drive) * norm;
        r = Math.tanh(r * drive) * norm;
      }
      oL[i] = l; oR[i] = r;
    }
    return [oL, oR];
  }

  function makeIR(ctx, secs = 1.6, decay = 3) {
    const n = Math.round(ctx.sampleRate * secs), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  function toStereo(buf, len) {
    const L = new Float32Array(len), R = new Float32Array(len);
    L.set(buf.getChannelData(0).subarray(0, len)); R.set((buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0)).subarray(0, len));
    return [L, R];
  }
  function arrToBuffer(chs, fs = SR) { const b = new AudioBuffer({ length: chs[0].length, numberOfChannels: chs.length, sampleRate: fs }); chs.forEach((c, i) => b.copyToChannel(c, i)); return b; }

  /** vocal, mr: AudioBuffer|null ; returns {master:[L,R], before, stats} */
  async function mixMaster({
    vocal, mr, vocalDb = 3, mrDb = -2, target = -15, ceiling = -1, reverb = 0.12, vocalOffsetSec = 0,
    eqLow = 0, eqMid = 0, eqHigh = 0, stereoWidth = 100, warmth = false
  }, prog = () => { }) {
    const len = Math.max(vocal ? Math.round((vocal.duration + Math.max(0, vocalOffsetSec)) * SR) : 0, mr ? mr.length : 0);
    prog('EQ·컴프레서·마스터링 체인', 0.05);
    const ctx = new OfflineAudioContext(2, len, SR);
    const bus = ctx.createGain();
    if (vocal) {
      const s = ctx.createBufferSource(); s.buffer = vocal;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90;
      const ls = ctx.createBiquadFilter(); ls.type = 'lowshelf'; ls.frequency.value = 250; ls.gain.value = -1.5;
      const cp = ctx.createDynamicsCompressor(); cp.threshold.value = -20; cp.ratio.value = 3; cp.attack.value = 0.005; cp.release.value = 0.08; cp.knee.value = 6;
      const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 3000; pk.Q.value = 1; pk.gain.value = 2;
      const deess = ctx.createBiquadFilter(); deess.type = 'peaking'; deess.frequency.value = 6800; deess.Q.value = 2.2; deess.gain.value = -2.2;
      const hs = ctx.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 10000; hs.gain.value = 1.0;
      const g = ctx.createGain(); g.gain.value = dB(vocalDb);
      s.connect(hp); hp.connect(ls); ls.connect(cp); cp.connect(pk); pk.connect(deess); deess.connect(hs); hs.connect(g); g.connect(bus);
      if (reverb > 0) { const cv = ctx.createConvolver(); cv.buffer = makeIR(ctx); const wg = ctx.createGain(); wg.gain.value = reverb; hs.connect(cv); cv.connect(wg); wg.connect(g); }
      s.start(Math.max(0, vocalOffsetSec), Math.max(0, -vocalOffsetSec));
    }
    if (mr) { const s = ctx.createBufferSource(); s.buffer = mr; const g = ctx.createGain(); g.gain.value = dB(mrDb); s.connect(g); g.connect(bus); s.start(); }

    // master: HPF 30 + 3-Band Master EQ + Glue Compressor
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 30;
    const mLow = ctx.createBiquadFilter(); mLow.type = 'lowshelf'; mLow.frequency.value = 100; mLow.gain.value = eqLow;
    const mMid = ctx.createBiquadFilter(); mMid.type = 'peaking'; mMid.frequency.value = 1800; mMid.Q.value = 0.9; mMid.gain.value = eqMid;
    const mHigh = ctx.createBiquadFilter(); mHigh.type = 'highshelf'; mHigh.frequency.value = 8000; mHigh.gain.value = eqHigh;
    const cp = ctx.createDynamicsCompressor(); cp.threshold.value = -14; cp.ratio.value = 2.2; cp.attack.value = 0.018; cp.release.value = 0.18; cp.knee.value = 6;
    const pre = ctx.createGain(); pre.gain.value = 0.5;
    bus.connect(hp); hp.connect(mLow); mLow.connect(mMid); mMid.connect(mHigh); mHigh.connect(pre); pre.connect(cp); cp.connect(ctx.destination);
    const rendered = await ctx.startRendering();
    let y = toStereo(rendered, len);

    if (stereoWidth !== 100 || warmth) {
      prog('스테레오 와이드너·아날로그 워머', 0.25); await DSP.sleep0();
      y = applyStereoAndWarmth(y, stereoWidth, warmth);
    }

    const before = await plainSum(vocal, mr, vocalDb, mrDb, len, vocalOffsetSec);
    prog('음량(LUFS) 측정·리미터', 0.4); await DSP.sleep0();
    y = await normalizeLimit(y, target, ceiling, (f) => prog('음량(LUFS) 측정·리미터', 0.4 + 0.55 * f));
    const stats = { lufs: lufs(y), tp: truePeakDb(y), sp: samplePeakDb(y), beforeLufs: lufs(before), beforeTp: truePeakDb(before), secs: len / SR };
    prog('완료', 1);
    return { master: y, before, stats };
  }
  async function plainSum(vocal, mr, vocalDb, mrDb, len, off = 0) {
    const ctx = new OfflineAudioContext(2, len, SR);
    if (vocal) { const s = ctx.createBufferSource(); s.buffer = vocal; const g = ctx.createGain(); g.gain.value = dB(vocalDb); s.connect(g); g.connect(ctx.destination); s.start(Math.max(0, off), Math.max(0, -off)); }
    if (mr) { const s = ctx.createBufferSource(); s.buffer = mr; const g = ctx.createGain(); g.gain.value = dB(mrDb); s.connect(g); g.connect(ctx.destination); s.start(); }
    return toStereo(await ctx.startRendering(), len);
  }
  async function normalizeLimit(y, target = -15, ceiling = -1, onp = () => { }) {
    for (let it = 0; it < 3; it++) {
      const L = lufs(y); if (!isFinite(L)) break;
      const g = dB(target - L); y = y.map(c => c.map(v => v * g));
      onp((it + 0.4) / 3); await DSP.sleep0();
      y = limit(y, ceiling - 0.3);
      const tp = truePeakDb(y);
      if (tp > ceiling) { const k = dB(ceiling - tp - 0.05); y = y.map(c => c.map(v => v * k)); }
      onp((it + 1) / 3); await DSP.sleep0();
      if (Math.abs(lufs(y) - target) < 0.4) break;
    }
    return y;
  }

  function wavBlob(chs, fs = SR) {
    const n = chs[0].length, nc = chs.length, buf = new ArrayBuffer(44 + n * nc * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
    v.setUint32(24, fs, true); v.setUint32(28, fs * nc * 2, true); v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * nc * 2, true);
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) {
      const d = (Math.random() - Math.random()) / 32768;
      let s = Math.max(-1, Math.min(1, chs[c][i] + d)); v.setInt16(o, s < 0 ? Math.max(-32768, Math.round(s * 32768)) : Math.min(32767, Math.round(s * 32767)), true); o += 2;
    }
    return new Blob([buf], { type: 'audio/wav' });
  }
  // MIDI exports start at score time zero, not at the playback/recording count-in.
  // Trim the same integer sample offset from every stem; keep the reverb tail and
  // do not alter the original AudioBuffer used for playback or recording.
  function stemWavBlob(audio, countIn) {
    const fs = audio.sampleRate;
    if (!Number.isFinite(fs) || fs <= 0 || !Number.isFinite(countIn) || countIn < 0) throw new Error('스템 내보내기 시간 정보가 올바르지 않아요.');
    const start = Math.round(countIn * fs);
    if (start >= audio.length) throw new Error('카운트인 뒤에 내보낼 오디오가 없어요.');
    const left = audio.getChannelData(0).subarray(start);
    const right = audio.getChannelData(audio.numberOfChannels > 1 ? 1 : 0).subarray(start);
    return wavBlob([left, right], fs);
  }
  let lameP = null;
  function loadLame() { return lameP || (lameP = App.loadScript('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js').then(() => window.lamejs)); }
  async function mp3Blob(chs, fs = SR, kbps = 192, onp = () => { }) {
    const lame = await loadLame();
    const enc = new lame.Mp3Encoder(2, fs, kbps), N = chs[0].length, B = 1152 * 20, out = [];
    const toI16 = (c, a, b) => { const r = new Int16Array(b - a); for (let i = a; i < b; i++) { const s = Math.max(-1, Math.min(1, c[i])); r[i - a] = s < 0 ? s * 32768 : s * 32767; } return r; };
    const R = chs[1] || chs[0];
    for (let i = 0; i < N; i += B) {
      const e = Math.min(N, i + B), d = enc.encodeBuffer(toI16(chs[0], i, e), toI16(R, i, e));
      if (d.length) out.push(new Uint8Array(d));
      if ((i / B) % 10 === 0) { onp(i / N); await DSP.sleep0(); }
    }
    const f = enc.flush(); if (f.length) out.push(new Uint8Array(f));
    return new Blob(out, { type: 'audio/mpeg' });
  }

  return { SR, PRESETS, lufs, truePeakDb, samplePeakDb, limit, mixMaster, normalizeLimit, wavBlob, stemWavBlob, mp3Blob, arrToBuffer, toStereo, dB, loadLame };
})();

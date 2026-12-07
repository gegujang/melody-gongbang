/* 악보로 노래 만들기: 가상악기 반주(SoundFont 샘플), 합성 드럼, 가이드 보컬(포먼트 합성), 마이크 녹음 */
'use strict';
const Synth = (() => {
  const SF_BASE = 'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM/';
  const INSTR = {
    piano: { file: 'acoustic_grand_piano', label: '피아노', mb: 2.6 },
    epiano: { file: 'electric_piano_1', label: '전자피아노', mb: 1.6 },
    guitar: { file: 'acoustic_guitar_nylon', label: '통기타', mb: 1.4 },
    strings: { file: 'string_ensemble_1', label: '현악', mb: 2.0 },
    bass: { file: 'acoustic_bass', label: '베이스', mb: 0.9 },
    flute: { file: 'flute', label: '플루트(멜로디)', mb: 0.9 },
    accordion: { file: 'accordion', label: '아코디언', mb: 1.6 },
  };
  const cache = {};
  const NOTE_RE = /"([A-G]b?\d)":\s*"data:audio\/mp3;base64,([^"]+)"/g;
  const NAME_PC = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
  async function loadInstrument(key, onp) {
    if (cache[key]) return cache[key];
    const r = await fetch(SF_BASE + INSTR[key].file + '-mp3.js'); if (!r.ok) throw new Error('악기 소리 내려받기 실패: ' + INSTR[key].label);
    const txt = await r.text(); const raw = {};
    let m; NOTE_RE.lastIndex = 0;
    while ((m = NOTE_RE.exec(txt))) { const nm = m[1], oct = +nm.slice(-1), pc = NAME_PC[nm.slice(0, -1)]; raw[(oct + 1) * 12 + pc] = m[2]; }
    cache[key] = { raw, buf: {} };
    return cache[key];
  }
  async function sample(inst, midi, ctx) {
    // nearest available sample, decoded lazily (decoded audio reused across renders at 44.1k)
    const keys = Object.keys(inst.raw).map(Number); let k = keys.reduce((a, b) => Math.abs(b - midi) < Math.abs(a - midi) ? b : a, keys[0]);
    if (!inst.buf[k]) { const bin = Uint8Array.from(atob(inst.raw[k]), c => c.charCodeAt(0)); inst.buf[k] = await ctx.decodeAudioData(bin.buffer); }
    return { buf: inst.buf[k], rate: Math.pow(2, (midi - k) / 12) };
  }

  // ---------- styles: per-bar patterns (beats in quarter units)
  const STYLES = {
    ballad: { label: '발라드', inst: ['piano', 'strings', 'bass'], drums: 'soft' },
    trot: { label: '트로트', inst: ['accordion', 'guitar', 'bass'], drums: 'trot' },
    waltz: { label: '왈츠 (3/4)', inst: ['piano', 'strings', 'bass'], drums: 'waltz' },
    poprock: { label: '팝 록', inst: ['epiano', 'guitar', 'bass'], drums: 'rock' },
    ccm: { label: '찬양(CCM)', inst: ['piano', 'strings', 'bass'], drums: 'none' },
  };
  function chordTones(c) { const iv = c.q === 'm' || c.q === 'm7' ? [0, 3, 7] : [0, 4, 7]; if (c.q === '7' || c.q === 'm7') iv.push(10); if (c.q === 'maj7') iv.push(11); return iv.map(x => (c.root + x) % 12); }
  function voice(c, lo) { return chordTones(c).map(pc => { let p = lo + ((pc - lo) % 12 + 12) % 12; return p; }).sort((a, b) => a - b); }

  /** build note events (seconds) for accompaniment. sc: parsed score; opts: {style, inst:{piano:true..}, drums, transpose, tempoPct, melodyGuide, countInBars} */
  function arrange(sc, opts) {
    const st = STYLES[opts.style] || STYLES.ballad, meter = sc.meter || 4, bpm = sc.bpm * (opts.tempoPct || 100) / 100, spq = 60 / bpm;
    const tr = opts.transpose || 0, ev = [], drum = [];
    const countIn = (opts.countInBars ?? 1) * meter * spq;
    const barQ = meter * 4 / (sc.beatType || 4), nBars = Math.ceil(sc.lengthQ / barQ);
    const chords = (sc.chords.length ? sc.chords : Score.chordsFromMelody(sc)).slice().sort((a, b) => a.q4 - b.q4);
    const chordAt = q => { let c = chords[0]; for (const x of chords) { if (x.q4 <= q + 1e-6) c = x; else break; } return c ? { root: (c.root + tr + 120) % 12, q: c.q } : null; };
    const T = q => countIn + q * spq;
    const on = k => opts.inst ? !!opts.inst[k] : st.inst.includes(k);
    const add = (inst, q0, dq, p, vel) => ev.push({ inst, t: T(q0), d: dq * spq, p, v: vel });
    for (let b = 0; b < nBars; b++) {
      const q = b * barQ;
      for (let beat = 0; beat < meter; beat++) {
        const qq = q + beat, c = chordAt(qq); if (!c) continue;
        const v = voice(c, 55), vl = voice(c, 48), bassP = 36 + ((c.root - 36) % 12 + 12) % 12, fifth = bassP + 7;
        const isBarStart = beat === 0, half = meter === 4 && beat === 2;
        const changed = beat === 0 || (chordAt(qq - 1) && chordAt(qq - 1).root !== c.root);
        switch (opts.style) {
          case 'trot':
            if (on('bass')) add('bass', qq, 0.9, beat % 2 === 0 ? bassP : (beat === 1 || beat === 3 ? fifth - 12 : bassP), 100);
            if (on('guitar')) v.forEach(p => add('guitar', qq + 0.5, 0.4, p + 12, 70)); // 뒷박 기타 (쿵-짝의 짝)
            if (on('accordion') && (isBarStart || changed)) v.forEach(p => add('accordion', qq, meter === 4 && beat < 2 ? 2 : 1, p, 55));
            if (on('piano')) v.forEach(p => add('piano', qq + 0.5, 0.4, p + 12, 60));
            break;
          case 'waltz':
            if (on('bass') && beat === 0) add('bass', qq, 0.95, bassP, 100);
            if (on('piano') && beat > 0) v.forEach(p => add('piano', qq, 0.8, p + 12, 62));
            if (on('strings') && beat === 0) v.forEach(p => add('strings', qq, meter, p, 45));
            if (on('guitar') && beat > 0) v.forEach(p => add('guitar', qq, 0.6, p, 60));
            break;
          case 'poprock':
            if (on('bass')) { add('bass', qq, 0.45, bassP, 100); add('bass', qq + 0.5, 0.45, bassP, 85); }
            if (on('guitar')) v.forEach((p, i) => { add('guitar', qq + i * 0.02, 0.45, p + 12, 72); add('guitar', qq + 0.5 + i * 0.02, 0.4, p + 12, 60); });
            if (on('epiano') && (isBarStart || half || changed)) v.forEach(p => add('epiano', qq, 2, p, 55));
            if (on('piano') && (isBarStart || half || changed)) v.forEach(p => add('piano', qq, 2, p, 55));
            if (on('strings') && isBarStart) v.forEach(p => add('strings', qq, meter, p, 40));
            break;
          case 'ccm':
            if (on('piano')) { if (isBarStart || half || changed) { vl.forEach(p => add('piano', qq, 1.9, p, 66)); add('piano', qq, 1.9, bassP + 12, 70); } else v.forEach(p => add('piano', qq + 0.5, 0.45, p + 12, 48)); }
            if (on('strings') && isBarStart) v.forEach(p => add('strings', qq, meter, p + 12, 42));
            if (on('bass') && (isBarStart || half || changed)) add('bass', qq, 1.9, bassP, 92);
            if (on('guitar')) v.forEach(p => add('guitar', qq, 0.9, p, 50));
            break;
          default: // ballad: piano 8th arpeggio
            if (on('piano')) { const arp = [bassP + 12, v[0] + 12, v[1] + 12, v[2] + 12]; add('piano', qq, 0.5, arp[(beat * 2) % 4], 64); add('piano', qq + 0.5, 0.5, arp[(beat * 2 + 1) % 4], 56); }
            if (on('epiano')) { add('epiano', qq, 0.9, v[beat % 3] + 12, 55); }
            if (on('strings') && isBarStart) v.forEach(p => add('strings', qq, meter, p + 12, 40));
            if (on('bass') && (isBarStart || half || changed)) add('bass', qq, meter === 4 ? 1.9 : 2.9, bassP, 92);
            if (on('guitar')) v.forEach((p, i) => add('guitar', qq + i * 0.03, 0.9, p, 48));
        }
        // drums
        const dk = opts.drums === false ? 'none' : st.drums;
        if (dk !== 'none') {
          const t = T(qq);
          if (dk === 'rock') { drum.push({ t, k: 'hat' }, { t: T(qq + 0.5), k: 'hat' }); if (beat % 2 === 0) drum.push({ t, k: 'kick' }); else drum.push({ t, k: 'snare' }); if (beat === 2) drum.push({ t: T(qq + 0.5), k: 'kick' }); }
          else if (dk === 'trot') { if (beat % 2 === 0) drum.push({ t, k: 'kick' }); else drum.push({ t, k: 'snare' }); drum.push({ t: T(qq + 0.5), k: 'hat' }); }
          else if (dk === 'waltz') { if (beat === 0) drum.push({ t, k: 'kick' }); else drum.push({ t, k: 'hat' }); }
          else { if (beat === 0) drum.push({ t, k: 'kick', v: 0.6 }); if (beat === 2) drum.push({ t, k: 'rim', v: 0.5 }); drum.push({ t, k: 'hat', v: 0.35 }); }
        }
      }
    }
    if (opts.melodyGuide) for (const n of sc.notes) add('flute', n.q0, Math.max(0.2, n.q1 - n.q0), n.pitch + tr, 70);
    // count-in clicks
    const clicks = []; for (let i = 0; i < (opts.countInBars ?? 1) * meter; i++) clicks.push({ t: i * spq, k: i % meter === 0 ? 'clickHi' : 'click' });
    const dur = T(nBars * barQ) + 2.5;
    return { ev: ev.filter(e => e.p > 0), drum, clicks, dur, countIn, bpm, spq };
  }

  function drumHit(ctx, out, t, k, vel = 1) {
    const g = ctx.createGain(); g.connect(out);
    if (k === 'kick') { const o = ctx.createOscillator(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.setValueAtTime(0.9 * vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.connect(g); o.start(t); o.stop(t + 0.4); return; }
    if (k === 'click' || k === 'clickHi') { const o = ctx.createOscillator(); o.frequency.value = k === 'clickHi' ? 1760 : 1320; g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06); o.connect(g); o.start(t); o.stop(t + 0.08); return; }
    const len = Math.round(ctx.sampleRate * 0.3), nb = ctx.createBuffer(1, len, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = nb; const f = ctx.createBiquadFilter();
    if (k === 'hat') { f.type = 'highpass'; f.frequency.value = 7000; g.gain.setValueAtTime(0.18 * vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); }
    else if (k === 'rim') { f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 3; g.gain.setValueAtTime(0.4 * vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08); }
    else { f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.7; g.gain.setValueAtTime(0.5 * vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); const o = ctx.createOscillator(); o.frequency.value = 190; const og = ctx.createGain(); og.gain.setValueAtTime(0.3 * vel, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1); o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.12); }
    s.connect(f); f.connect(g); s.start(t); s.stop(t + 0.3);
  }

  /** render accompaniment to an AudioBuffer (44.1k stereo). Returns {buf, arr} */
  async function renderAccomp(A, opts, onp) {
    const SR = 44100, ctx = new OfflineAudioContext(2, Math.ceil(A.dur * SR), SR);
    const insts = [...new Set(A.ev.map(e => e.inst))];
    for (let i = 0; i < insts.length; i++) { onp && onp(`악기 소리 내려받기: ${INSTR[insts[i]].label} (약 ${INSTR[insts[i]].mb}MB)`, i / insts.length); await loadInstrument(insts[i]); }
    const master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    const rv = ctx.createConvolver(); { const n = SR * 1.8, b = ctx.createBuffer(2, n, SR); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.5); } rv.buffer = b; }
    const rvg = ctx.createGain(); rvg.gain.value = 0.18; rv.connect(rvg); rvg.connect(master);
    const PAN = { piano: -0.15, epiano: -0.2, guitar: 0.35, strings: 0.0, bass: 0, flute: 0.1, accordion: -0.3 };
    const GAIN = { piano: 1, epiano: 0.9, guitar: 0.8, strings: 0.55, bass: 1.2, flute: 0.8, accordion: 0.6 };
    const busses = {};
    for (const k of insts) { const g = ctx.createGain(); g.gain.value = GAIN[k] * (opts.vol?.[k] ?? 1); const p = ctx.createStereoPanner(); p.pan.value = PAN[k]; g.connect(p); p.connect(master); p.connect(rv); busses[k] = g; }
    let i = 0;
    for (const e of A.ev) {
      const { buf, rate } = await sample(cache[e.inst], e.p, ctx);
      const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
      const g = ctx.createGain(); const vel = (e.v / 127) ** 1.5, rel = e.inst === 'strings' || e.inst === 'accordion' ? 0.5 : 0.25;
      g.gain.setValueAtTime(vel, e.t); g.gain.setValueAtTime(vel, e.t + e.d); g.gain.exponentialRampToValueAtTime(0.0005, e.t + e.d + rel);
      s.connect(g); g.connect(busses[e.inst]); s.start(e.t); s.stop(e.t + e.d + rel + 0.05);
      if ((++i & 255) === 0) { onp && onp('반주 만드는 중', 0.5 + 0.3 * i / A.ev.length); await DSP.sleep0(); }
    }
    const dg = ctx.createGain(); dg.gain.value = 0.7; dg.connect(master);
    for (const d of A.drum) drumHit(ctx, dg, d.t, d.k, d.v ?? 1);
    if (opts.clicksInMix) for (const c of A.clicks) drumHit(ctx, dg, c.t, c.k);
    onp && onp('반주 녹음(렌더링) 중', 0.85);
    const buf = await ctx.startRendering();
    return buf;
  }

  // ---------- 2단계: 빠른 반주 렌더 — 음표 수천 개를 Web Audio 노드로 예약하지 않고 JS 배열에 직접 섞음.
  // 소리 구성(샘플·음량·팬·잔향·드럼)은 1단계 renderAccomp 와 같게 맞춤. 잔향(컨볼루션)만 Web Audio 한 번 사용.
  function biquad(type, f0, Q, sr) { // RBJ cookbook
    const w = 2 * Math.PI * f0 / sr, c = Math.cos(w), s = Math.sin(w), a = s / (2 * Q); let b0, b1, b2;
    if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; } else { b0 = a; b1 = 0; b2 = -a; }
    const a0 = 1 + a; return [b0 / a0, b1 / a0, b2 / a0, (-2 * c) / a0, (1 - a) / a0];
  }
  const expEnv = (v0, v1, t, T) => t >= T ? v1 : v0 * Math.pow(v1 / v0, t / T);
  function drumFast(L, R, sr, t, k, vel, gain) {
    const i0 = Math.round(t * sr); if (i0 >= L.length) return;
    const put = (i, v) => { const j = i0 + i; if (j >= 0 && j < L.length) { L[j] += v * gain; R[j] += v * gain; } };
    if (k === 'kick') { let ph = 0; const n = Math.round(0.4 * sr); for (let i = 0; i < n; i++) { const tt = i / sr, f = tt < 0.12 ? 120 * Math.pow(42 / 120, tt / 0.12) : 42; ph += 2 * Math.PI * f / sr; put(i, Math.sin(ph) * expEnv(0.9 * vel, 0.001, tt, 0.35)); } return; }
    if (k === 'click' || k === 'clickHi') { const f = k === 'clickHi' ? 1760 : 1320, n = Math.round(0.08 * sr); for (let i = 0; i < n; i++) { const tt = i / sr; put(i, Math.sin(2 * Math.PI * f * tt) * expEnv(0.5, 0.001, tt, 0.06)); } return; }
    let co, g0, T;
    if (k === 'hat') { co = biquad('highpass', 7000, 1, sr); g0 = 0.18 * vel; T = 0.05; }
    else if (k === 'rim') { co = biquad('bandpass', 1800, 3, sr); g0 = 0.4 * vel; T = 0.08; }
    else { co = biquad('bandpass', 1500, 0.7, sr); g0 = 0.5 * vel; T = 0.18; }
    const n = Math.round(Math.min(0.3, T * 1.6) * sr); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1, y = co[0] * x + co[1] * x1 + co[2] * x2 - co[3] * y1 - co[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; put(i, y * expEnv(g0, 0.001, i / sr, T)); }
    if (k !== 'hat' && k !== 'rim') { const m = Math.round(0.12 * sr); for (let i = 0; i < m; i++) { const tt = i / sr; put(i, Math.sin(2 * Math.PI * 190 * tt) * expEnv(0.3 * vel, 0.001, tt, 0.1)); } }
  }
  async function renderAccompFast(A, opts, onp) {
    const SR = 44100, N = Math.ceil(A.dur * SR);
    const insts = [...new Set(A.ev.map(e => e.inst))];
    for (let i = 0; i < insts.length; i++) { onp && onp(`악기 소리 내려받기: ${INSTR[insts[i]].label} (약 ${INSTR[insts[i]].mb}MB)`, i / insts.length * 0.3); await loadInstrument(insts[i]); }
    const dctx = new OfflineAudioContext(2, 1, SR);
    const PAN = { piano: -0.15, epiano: -0.2, guitar: 0.35, strings: 0.0, bass: 0, flute: 0.1, accordion: -0.3 };
    const GAIN = { piano: 1, epiano: 0.9, guitar: 0.8, strings: 0.55, bass: 1.2, flute: 0.8, accordion: 0.6 };
    const L = new Float32Array(N), R = new Float32Array(N); // 악기 합 (잔향 보내기 전)
    let i = 0;
    for (const e of A.ev) {
      const { buf, rate } = await sample(cache[e.inst], e.p, dctx);
      const ch0 = buf.getChannelData(0), ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
      const bus = GAIN[e.inst] * (opts.vol?.[e.inst] ?? 1), th = (PAN[e.inst] + 1) * Math.PI / 4;
      const vel = (e.v / 127) ** 1.5, rel = e.inst === 'strings' || e.inst === 'accordion' ? 0.5 : 0.25;
      // StereoPanner (스테레오 입력): pan≤0 이면 R 일부를 L 로, >0 이면 L 일부를 R 로
      const pan = PAN[e.inst], x = (pan <= 0 ? pan + 1 : pan) * Math.PI / 2, gl = Math.cos(x), gr = Math.sin(x);
      const i0 = Math.round(e.t * SR), len = Math.min(Math.round((e.d + rel + 0.05) * SR), Math.floor((ch0.length - 1) / rate));
      const sus = e.d * SR, decay = rel * SR, k = Math.log(0.0005 / vel);
      for (let n = 0; n < len; n++) {
        const j = i0 + n; if (j >= N) break; if (j < 0) continue;
        const p = n * rate, q = p | 0, f = p - q;
        let a = ch0[q] + (ch0[q + 1] - ch0[q]) * f, b = ch1[q] + (ch1[q + 1] - ch1[q]) * f;
        const env = n <= sus ? vel : (n - sus >= decay ? 0.0005 : vel * Math.exp(k * (n - sus) / decay));
        a *= env * bus; b *= env * bus;
        if (buf.numberOfChannels === 1) { L[j] += a * Math.cos(th); R[j] += a * Math.sin(th); }
        else if (pan <= 0) { L[j] += a + b * gl; R[j] += b * gr; } else { L[j] += a * gl; R[j] += b + a * gr; }
      }
      if ((++i & 127) === 0) { onp && onp('반주 만드는 중', 0.3 + 0.5 * i / A.ev.length); await DSP.sleep0(); }
    }
    // 잔향: 1단계와 같은 1.8초 잡음 꼬리 IR, 0.18 보내기 — 네이티브 컨볼버 한 번만
    onp && onp('잔향 넣는 중', 0.82); await DSP.sleep0();
    const rctx = new OfflineAudioContext(2, N, SR);
    const src = rctx.createBuffer(2, N, SR); src.copyToChannel(L, 0); src.copyToChannel(R, 1);
    const s = rctx.createBufferSource(); s.buffer = src;
    const rv = rctx.createConvolver(); { const n = SR * 1.8, b = rctx.createBuffer(2, n, SR); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let q = 0; q < n; q++) d[q] = (Math.random() * 2 - 1) * Math.pow(1 - q / n, 3.5); } rv.buffer = b; }
    const rvg = rctx.createGain(); rvg.gain.value = 0.18; s.connect(rv); rv.connect(rvg); rvg.connect(rctx.destination); s.start(0);
    const wet = await rctx.startRendering();
    const WL = wet.getChannelData(0), WR = wet.getChannelData(1);
    const out = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: SR }), OL = out.getChannelData(0), OR = out.getChannelData(1);
    for (let n = 0; n < N; n++) { OL[n] = L[n] + WL[n]; OR[n] = R[n] + WR[n]; }
    onp && onp('드럼 넣는 중', 0.92);
    for (const d of A.drum) drumFast(OL, OR, SR, d.t, d.k, d.v ?? 1, 0.7);
    if (opts.clicksInMix) for (const c of A.clicks) drumFast(OL, OR, SR, c.t, c.k, 1, 0.7);
    for (let n = 0; n < N; n++) { OL[n] *= 0.55; OR[n] *= 0.55; }
    return out;
  }

  function clickBuffer(A) { // count-in clicks only (for recording; not mixed into export)
    const SR = 44100, ctx = new OfflineAudioContext(2, Math.ceil((A.countIn + 0.2) * SR), SR);
    for (const c of A.clicks) drumHit(ctx, ctx.destination, c.t, c.k);
    return ctx.startRendering();
  }

  // ---------- guide voice: "모음 가이드(발음은 대략적)" — 글자마다 모음 포먼트 + 대략적인 자음 소리 (2.1단계)
  // 진짜 가창 합성이 아님: 모음(아·에·이·오·우…)과 자음의 첫소리·받침을 흉내 내서 가사를 따라 부르는 것처럼 들리게 함
  const V = { a: [800, 1250, 2600], eo: [600, 1000, 2500], o: [450, 800, 2500], u: [350, 750, 2400], eu: [380, 1500, 2400], i: [300, 2300, 3000], e: [500, 1900, 2600], ae: [650, 1750, 2550], l: [350, 1300, 2800], n: [280, 1500, 2600] };
  // 중성 21개: [시작 모음(이중모음 미끄럼), 끝 모음]
  const MED = [['a', 'a'], ['ae', 'ae'], ['i', 'a'], ['i', 'ae'], ['eo', 'eo'], ['e', 'e'], ['i', 'eo'], ['i', 'e'], ['o', 'o'], ['u', 'a'], ['u', 'ae'], ['o', 'e'], ['i', 'o'], ['u', 'u'], ['u', 'eo'], ['u', 'e'], ['u', 'i'], ['i', 'u'], ['eu', 'eu'], ['eu', 'i'], ['i', 'i']];
  function jamo(s) { const c = s ? s.codePointAt(0) - 0xAC00 : -1; if (c < 0 || c > 11171) return null; return { ini: Math.floor(c / 588), med: Math.floor((c % 588) / 28), fin: c % 28 }; }
  // 초성: 종류와 소음 대역 (ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ)
  const INI = [
    { k: 'stop', f: 1800, d: 0.025 }, { k: 'stop', f: 1800, d: 0.015, tense: 1 }, { k: 'nasal', d: 0.06 }, { k: 'stop', f: 4000, d: 0.025 }, { k: 'stop', f: 4000, d: 0.015, tense: 1 },
    { k: 'liquid', d: 0.045 }, { k: 'nasal', d: 0.06, m: 1 }, { k: 'stop', f: 900, d: 0.02 }, { k: 'stop', f: 900, d: 0.012, tense: 1 }, { k: 'fric', f: 5000, d: 0.09 },
    { k: 'fric', f: 5000, d: 0.12, tense: 1 }, { k: 'none' }, { k: 'affr', f: 3200, d: 0.06 }, { k: 'affr', f: 3200, d: 0.045, tense: 1 }, { k: 'affr', f: 3200, d: 0.09, asp: 1 },
    { k: 'stop', f: 1800, d: 0.07, asp: 1 }, { k: 'stop', f: 4000, d: 0.07, asp: 1 }, { k: 'stop', f: 900, d: 0.07, asp: 1 }, { k: 'h', d: 0.07 }];
  const FIN_NASAL = new Set([4, 5, 6, 10, 16, 21]), FIN_LIQ = new Set([8, 9, 11, 12, 13, 15]), FIN_STOP = new Set([1, 2, 3, 7, 14, 17, 18, 19, 20, 22, 23, 24, 25, 26, 27]);
  /** syllables: 음표마다 글자 ('가', '-'(앞 글자 늘이기), '_'(안 부름), 영문 등) — 없으면 악보 가사, 그것도 없으면 '아' */
  async function renderGuideVoice(sc, A, opts, onp) {
    const SR = 44100, ctx = new OfflineAudioContext(1, Math.ceil(A.dur * SR), SR), tr = opts.transpose || 0;
    const out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination);
    const med = DSP.median(sc.notes.map(n => n.pitch)); const target = opts.voiceType === 'female' ? 67 : 57;
    const oct = Math.round((target - med) / 12) * 12;
    const notes = sc.notes, sy = opts.syllables || notes.map(n => n.lyric || '');
    const noiseBuf = (() => { const len = SR, b = ctx.createBuffer(1, len, SR), d = b.getChannelData(0); for (let q = 0; q < len; q++) d[q] = Math.random() * 2 - 1; return b; })();
    const noise = (t, dur, type, f, Q, gain, dest = out) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = Q; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.01, dur * 0.3)); g.gain.setValueAtTime(gain, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(fl); fl.connect(g); g.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.01); };
    let lastVowel = 'a', lastPitch = null, sung = 0, i = 0;
    const stats = { syl: 0, cont: 0, skip: 0, plain: 0 };
    for (let k = 0; k < notes.length; k++) {
      const n = notes[k]; let tok = (sy[k] || '').trim();
      if (tok === '_') { stats.skip++; lastPitch = null; continue; }
      const t0 = A.countIn + n.q0 * A.spq, d = Math.max(0.12, (n.q1 - n.q0) * A.spq - 0.03), f0 = 440 * Math.pow(2, (n.pitch + tr + oct - 69) / 12);
      const cont = tok === '-' && lastPitch != null;
      let j = jamo(tok), v0, v1, ini = INI[11], fin = 0;
      if (cont) { v0 = v1 = lastVowel; stats.cont++; }
      else if (j) { [v0, v1] = MED[j.med]; ini = INI[j.ini]; fin = j.fin; stats.syl++; }
      else { v0 = v1 = /^[iIyY]/.test(tok) ? 'i' : /^[oO]/.test(tok) ? 'o' : /^[uU]/.test(tok) ? 'u' : /^[eE]/.test(tok) ? 'e' : 'a'; stats.plain++; }
      // 목소리 원천: 톱니파 + 비브라토, 이음(-)이면 앞 음에서 미끄러져 옴
      const src = ctx.createOscillator(); src.type = 'sawtooth';
      if (cont && lastPitch) { src.frequency.setValueAtTime(lastPitch, t0); src.frequency.exponentialRampToValueAtTime(f0, t0 + 0.07); }
      else { src.frequency.setValueAtTime(f0 * 0.985, t0); src.frequency.linearRampToValueAtTime(f0, t0 + 0.06); }
      const vib = ctx.createOscillator(); vib.frequency.value = 5.4; const vg = ctx.createGain(); vg.gain.setValueAtTime(0, t0); vg.gain.linearRampToValueAtTime(f0 * 0.012, t0 + Math.min(0.5, d)); vib.connect(vg); vg.connect(src.frequency);
      const env = ctx.createGain(); const atk = cont ? 0.015 : 0.04;
      const endV = FIN_STOP.has(fin) ? d * 0.8 : d; // 막히는 받침(ㄱ·ㄷ·ㅂ…)은 모음을 일찍 끊음
      env.gain.setValueAtTime(0.0001, t0); env.gain.exponentialRampToValueAtTime(1, t0 + atk); env.gain.setValueAtTime(1, t0 + endV * 0.82); env.gain.exponentialRampToValueAtTime(0.0001, t0 + endV);
      const pre = ctx.createBiquadFilter(); pre.type = 'lowpass'; pre.frequency.value = 3800; src.connect(pre);
      const sum = ctx.createGain(), vowelG = ctx.createGain(); sum.connect(vowelG); vowelG.connect(env);
      // 첫소리 모양: ㄹ은 'l' 포먼트에서, 이중모음은 시작 모음에서 끝 모음으로 미끄러짐
      const startF = ini.k === 'liquid' ? V.l : V[v0], endF = V[v1], glideAt = t0 + (ini.k === 'liquid' ? 0.05 : 0) + (v0 !== v1 ? 0.09 : 0.001);
      const finF = FIN_LIQ.has(fin) ? V.l : null;
      startF.forEach((F, q) => {
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = F / [80, 100, 140][q];
        bp.frequency.setValueAtTime(F, t0); bp.frequency.linearRampToValueAtTime(endF[q], glideAt);
        if (finF) { bp.frequency.setValueAtTime(endF[q], t0 + d * 0.75); bp.frequency.linearRampToValueAtTime(finF[q], t0 + d * 0.88); }
        const g = ctx.createGain(); g.gain.value = [1.0, 0.55, 0.25][q] * 3; pre.connect(bp); bp.connect(g); g.connect(sum);
      });
      // ㄴ·ㅁ 첫소리: 입 다문 콧소리(낮은 웅) 뒤에 모음
      if (ini.k === 'nasal') { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = ini.m ? 300 : 380; const ng = ctx.createGain(); ng.gain.setValueAtTime(0.9, t0); ng.gain.setValueAtTime(0.9, t0 + ini.d); ng.gain.linearRampToValueAtTime(0, t0 + ini.d + 0.03); pre.connect(lp); lp.connect(ng); ng.connect(env); vowelG.gain.setValueAtTime(0.1, t0); vowelG.gain.setValueAtTime(0.1, t0 + ini.d); vowelG.gain.linearRampToValueAtTime(1, t0 + ini.d + 0.03); }
      // 콧소리 받침(ㄴ·ㅁ·ㅇ): 끝에서 입을 다묾
      if (FIN_NASAL.has(fin)) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; const ng = ctx.createGain(); ng.gain.setValueAtTime(0, t0); ng.gain.setValueAtTime(0, t0 + d * 0.65); ng.gain.linearRampToValueAtTime(0.8, t0 + d * 0.75); pre.connect(lp); lp.connect(ng); ng.connect(env); vowelG.gain.setValueAtTime(1, t0 + d * 0.65); vowelG.gain.linearRampToValueAtTime(0.15, t0 + d * 0.75); }
      env.connect(out);
      src.start(t0); src.stop(t0 + d + 0.02); vib.start(t0); vib.stop(t0 + d + 0.02);
      // 소음 자음: 박 바로 앞에 짧게 (모음은 박에 맞춤)
      if (!cont) {
        if (ini.k === 'fric') noise(Math.max(0, t0 - ini.d), ini.d + 0.01, 'highpass', ini.f, 0.7, ini.tense ? 0.3 : 0.22);
        else if (ini.k === 'affr') { noise(Math.max(0, t0 - ini.d), 0.012, 'bandpass', ini.f, 1, 0.35); noise(Math.max(0, t0 - ini.d + 0.01), ini.d, 'bandpass', ini.f, 1.2, ini.asp ? 0.22 : 0.15); }
        else if (ini.k === 'stop') { noise(Math.max(0, t0 - ini.d), 0.012, 'bandpass', ini.f, 1.5, ini.tense ? 0.45 : 0.3); if (ini.asp) noise(Math.max(0, t0 - ini.d + 0.012), ini.d, 'bandpass', V[v1][1], 1.5, 0.18); }
        else if (ini.k === 'h') noise(Math.max(0, t0 - ini.d), ini.d + 0.01, 'bandpass', V[v1][1], 1.2, 0.2);
      }
      lastVowel = v1; lastPitch = f0; sung++;
      if ((++i & 63) === 0) { onp && onp('가이드 보컬 합성 중 (모음 가이드)', k / notes.length); await DSP.sleep0(); }
    }
    const b = await ctx.startRendering();
    b.stats = { ...stats, sung };
    return b;
  }

  // ---------- microphone recording (AudioWorklet from a blob URL; works in opaque origins)
  const REC_WORKLET = `class R extends AudioWorkletProcessor{constructor(){super();this.on=false;this.port.onmessage=e=>{this.on=e.data==='start'?true:e.data==='stop'?false:this.on}}process(i){if(this.on&&i[0]&&i[0][0]){this.port.postMessage({t:currentTime,d:i[0][0].slice(0)})}return true}}registerProcessor('cham-rec',R)`;
  function micSupport() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { ok: false, why: '이 브라우저(또는 이 화면)에서는 마이크를 쓸 수 없어요.' };
    return { ok: true };
  }
  /** play accompaniment + clicks, record mic. Returns {recBuf, offsetSec, latency} */
  async function record(accBuf, clickBuf, { latencyMs = null, onLevel, onTime, stopSignal } = {}) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch (e) { const err = new Error(e.name === 'SecurityError' || e.name === 'NotAllowedError' ? 'MIC_BLOCKED' : 'MIC_FAIL'); err.detail = e.name + ': ' + e.message; throw err; }
    const ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
    const url = URL.createObjectURL(new Blob([REC_WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'cham-rec');
    const mute = ctx.createGain(); mute.gain.value = 0; src.connect(node); node.connect(mute); mute.connect(ctx.destination);
    const chunks = []; let firstT = null, peak = 0;
    node.port.onmessage = e => { if (firstT === null) firstT = e.data.t; chunks.push(e.data.d); for (const v of e.data.d) { const a = Math.abs(v); if (a > peak) peak = a; } onLevel && onLevel(peak); peak *= 0.9; };
    const t0 = ctx.currentTime + 0.3;
    const a = ctx.createBufferSource(); a.buffer = accBuf; a.connect(ctx.destination);
    const c = ctx.createBufferSource(); c.buffer = clickBuf; c.connect(ctx.destination);
    node.port.postMessage('start');
    a.start(t0); c.start(t0);
    const trackLat = (stream.getAudioTracks()[0].getSettings().latency || 0);
    const autoLat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + trackLat;
    await new Promise(res => {
      const iv = setInterval(() => { onTime && onTime(ctx.currentTime - t0); if (stopSignal && stopSignal.stop) { clearInterval(iv); res(); } }, 100);
      a.onended = () => { clearInterval(iv); res(); };
    });
    node.port.postMessage('stop'); try { a.stop(); c.stop(); } catch { }
    stream.getTracks().forEach(t => t.stop());
    await new Promise(r => setTimeout(r, 150));
    const n = chunks.reduce((s, x) => s + x.length, 0), rec = new Float32Array(n); let o = 0; for (const x of chunks) { rec.set(x, o); o += x.length; }
    const lat = latencyMs != null ? latencyMs / 1000 : autoLat;
    // recording sample k corresponds to ctx time firstT + k/sr; song time 0 = t0. Remove (t0 - firstT) + latency.
    const offset = (t0 - (firstT ?? t0)) + lat;
    const skip = Math.max(0, Math.round(offset * 44100));
    const trimmed = rec.subarray(skip);
    const out = new AudioBuffer({ length: Math.max(1, trimmed.length), sampleRate: 44100, numberOfChannels: 1 }); if (trimmed.length) out.copyToChannel(trimmed, 0);
    await ctx.close();
    return { recBuf: out, latency: lat, autoLat, captured: n / 44100 };
  }
  return { INSTR, STYLES, arrange, renderAccomp, renderAccompFast, clickBuffer, renderGuideVoice, record, micSupport, loadInstrument };
})();

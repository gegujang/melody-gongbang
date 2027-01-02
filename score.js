/* 악보 데이터: 음표 양자화, 가사 배치(한 음절 = 한 음표), MusicXML/MIDI 쓰기·읽기 */
'use strict';
const Score = (() => {
  const isHangul = c => c >= 0xAC00 && c <= 0xD7A3;

  // words [{text, t0, t1}] -> syllables [{s, t0, t1, w}]
  function toSyllables(words) {
    const out = [];
    words.forEach((w, wi) => {
      const txt = String(w.text || '').normalize('NFC').trim();
      // Match the typed-lyric parser: a contraction or number is one unit.
      const units = txt.match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*|[가-힣]/g) || [];
      if (!units.length) return;
      const t0 = w.t0;
      if (!Number.isFinite(t0) || t0 < 0 || !Number.isFinite(w.t1) || w.t1 < t0) return;
      const t1 = Math.max(w.t1, t0 + 0.05 * units.length), d = (t1 - t0) / units.length;
      units.forEach((u, i) => out.push({ s: u, t0: t0 + i * d, t1: t0 + (i + 1) * d, w: wi }));
    });
    return out;
  }

  // split notes so every syllable onset inside a long note starts a new note
  // margin 0.3초: Whisper 음절 시각이 부정확해서 음표 끝 가까이에서 자르면 오히려 나빠짐 (2.1단계 시험: 0.09→0.3)
  function splitForSyllables(notes, syl, margin = 0.3) {
    const out = [];
    for (const n of notes) {
      const cuts = [...new Set(syl.map(s => s.t0).filter(t => Number.isFinite(t) && t > n.on + margin && t < n.off - margin))].sort((a, b) => a - b);
      let a = n.on;
      for (const c of cuts) { out.push({ ...n, on: a, off: c }); a = c; }
      out.push({ ...n, on: a, off: n.off });
    }
    return out;
  }

  // monotonic DP: each syllable -> a distinct note, increasing; notes may stay without lyric
  // 2.2단계: opts.skip — 사용자가 넣은 가사는 글자를 버리지 않도록 큰 값(3). 음표에 sylIdx(몇 번째 글자) 기록
  function alignSyllables(notes, syl, opts = {}) {
    const S = syl.length, N = notes.length;
    notes.forEach(n => { delete n.lyric; delete n.sylIdx; });
    if (!S || !N) return 0;
    // Automatic transcription may hallucinate words in instrumental gaps.
    // Its match cost must exceed the skip cost for sufficiently distant notes.
    // Explicit typed-lyric callers keep their deliberately higher skip priority.
    const INF = 1e9, SKIP_SYL = opts.skip ?? 1.2, CAP = opts.cap ?? 2.5;
    const dp = Array.from({ length: S + 1 }, () => new Float32Array(N + 1).fill(INF));
    const bk = Array.from({ length: S + 1 }, () => new Uint8Array(N + 1));
    for (let j = 0; j <= N; j++) dp[0][j] = 0;
    for (let i = 1; i <= S; i++) {
      dp[i][0] = dp[i - 1][0] + SKIP_SYL; bk[i][0] = 2;
      for (let j = 1; j <= N; j++) {
        const sy = syl[i - 1], nt = notes[j - 1];
        const delta = Math.abs(sy.t0 - nt.on);
        let cost = Number.isFinite(delta) ? delta / 0.6 : INF;
        // Word timestamps often lag the actual attack. A syllable lying
        // mostly inside a held note belongs there, not on a later attack.
        // Only lower the cost when both intervals are valid and the overlap
        // covers most of the syllable. Long, uncertain ASR spans get no bonus.
        if (Number.isFinite(sy.t1) && sy.t1 > sy.t0 && Number.isFinite(nt.off) && nt.off > nt.on) {
          const overlap = Math.max(0, Math.min(sy.t1, nt.off) - Math.max(sy.t0, nt.on));
          if (overlap > 0) {
            const coverage = overlap / (sy.t1 - sy.t0);
            if (sy.t0 >= nt.on && coverage >= 0.6)
              cost = Math.min(cost, 0.08 + 0.48 * (1 - coverage) + 0.18 * Math.min(2, cost));
            else cost += 0.22 * (1 - coverage);
          } else {
            const gap = Math.max(0, nt.on - sy.t1, sy.t0 - nt.off);
            cost += 0.25 + Math.min(0.5, gap / 0.6);
          }
        }
        const c = Number.isFinite(delta) ? Math.min(CAP, cost) : INF;
        let best = dp[i - 1][j - 1] + c, b = 1;           // match
        if (dp[i][j - 1] < best) { best = dp[i][j - 1]; b = 0; }   // note without lyric
        if (dp[i - 1][j] + SKIP_SYL < best) { best = dp[i - 1][j] + SKIP_SYL; b = 2; } // drop syllable
        dp[i][j] = best; bk[i][j] = b;
      }
    }
    let i = S, j = N, placed = 0;
    while (i > 0 && j > 0) {
      const b = bk[i][j];
      if (b === 1) { notes[j - 1].lyric = syl[i - 1].s; notes[j - 1].sylIdx = syl[i - 1].ui ?? (i - 1); placed++; i--; j--; }
      else if (b === 0) j--; else i--;
    }
    return placed;
  }

  // natural octave: one global shift so the median sits near B4 (desktop app rule), plus octave blips
  function fixOctaves(notes, phraseFix = false) {
    if (!notes.length) return 0;
    for (let i = 0; i < notes.length; i++) {
      const nb = [notes[i - 1], notes[i + 1]].filter(Boolean).map(n => n.pitch);
      if (!nb.length) continue;
      const ref = nb.reduce((a, b) => a + b, 0) / nb.length;
      for (const sh of [-12, 12]) if (Math.abs(notes[i].pitch - ref) >= 9 && Math.abs(notes[i].pitch + sh - ref) <= 5) { notes[i].pitch += sh; break; }
    }
    // phrase-level: split at gaps > 0.6 s, move phrases that sit an octave away from the song median
    // 2.1단계: 기본 끔 — 41곡 시험에서 구절 옮기기를 빼는 편이 정확음 F가 높음(0.372→0.386). 실제로 부른 구절 높이를 그대로 둠
    if (phraseFix) {
    const gmed = DSP.median(notes.map(n => n.pitch)); let ph = [[notes[0]]];
    for (let i = 1; i < notes.length; i++) { if (notes[i].on - notes[i - 1].off > 0.6) ph.push([notes[i]]); else ph[ph.length - 1].push(notes[i]); }
    for (const p of ph) { const m = DSP.median(p.map(n => n.pitch)); if (Math.abs(m - gmed) >= 9) { const sh = m > gmed ? -12 : 12; if (Math.abs(m + sh - gmed) < Math.abs(m - gmed)) p.forEach(n => n.pitch += sh); } }
    }
    // 옥타브 통째 옮기기: 가운데 레(62)보다 낮게 부르면(남자 목소리) 한 옥타브 올려 높은음자리표에 맞춤,
    // 너무 높으면 내림. 그 사이면 원래 높이 그대로 (그리운 이름: 원래 높이가 사용자 악보와 같음, 2026-12-07)
    const med = DSP.median(notes.map(n => n.pitch));
    let g = 0; while (med + g < 62) g += 12; while (med + g > 83) g -= 12;
    notes.forEach(n => n.pitch += g);
    return g;
  }

  // snap out-of-key pitches that are probably intonation errors (only when raw pitch was close to a scale tone)
  // strict (기본): 사용자 규칙 '조표 정확, 임시표 금지' — 남은 반음 밖 음도 가장 가까운 음계음으로 옮김 (단조는 자연단음계)
  function snapToKey(notes, key, strict = true) {
    const scale = key.mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : strict ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 3, 5, 7, 8, 10, 11];
    let snapped = 0;
    for (const n of notes) {
      const rel = ((n.pitch - key.tonic) % 12 + 12) % 12;
      if (scale.includes(rel)) continue;
      const r = n.raw ?? n.pitch, up = n.pitch + 1, dn = n.pitch - 1;
      const inU = scale.includes(((up - key.tonic) % 12 + 12) % 12), inD = scale.includes(((dn - key.tonic) % 12 + 12) % 12);
      const p0 = n.pitch;
      if (inU && (!inD || r - n.pitch > 0)) { if (Math.abs(r - up) < 0.75) n.pitch = up; }
      else if (inD && Math.abs(r - dn) < 0.75) n.pitch = dn;
      if (n.pitch === p0 && strict) n.pitch = inU && (!inD || r >= p0) ? up : dn;
      if (n.pitch !== p0) snapped++;
    }
    return snapped;
  }

  // quantize notes (seconds) to sixteenth grid on tracked beats; returns [{p0,p1,pitch,lyric}] in 16ths
  function quantize(notes, grid, sub = 4, keepLyr = false, preserveRhythm = false) {
    let q = notes.map(n => ({ ...n, u0: Math.round(grid.pos(n.on) * sub), u1: Math.round(grid.pos(n.off) * sub) }));
    q.sort((a, b) => a.u0 - b.u0);
    const out = [];
    for (const n of q) {
      if (n.u1 <= n.u0) n.u1 = n.u0 + 1;
      const last = out[out.length - 1];
      if (last && n.u0 <= last.u0) { // same slot: keep the one with lyric or longer
        if (preserveRhythm || (keepLyr && last.lyric && n.lyric)) { // 2.2단계: 가사 글자가 둘 다 있으면 뒤 음을 16분 하나 뒤로 (글자를 잃지 않게)
          n.u0 = last.u0 + 1; if (n.u1 <= n.u0) n.u1 = n.u0 + 1; last.u1 = n.u0; out.push(n); continue;
        }
        if (!last.lyric && (n.lyric || n.u1 - n.u0 > last.u1 - last.u0)) out[out.length - 1] = n;
        continue;
      }
      if (last && last.u1 > n.u0) last.u1 = n.u0;
      out.push(n);
    }
    if (preserveRhythm) return out;
    // Only close a one-slot rounding gap when the actual silence was under half a subdivision.
    for (let i = 0; i + 1 < out.length; i++) { const g = out[i + 1].u0 - out[i].u1; if (g === 1 && grid.pos(out[i+1].on)-grid.pos(out[i].off) < .55/sub) out[i].u1 = out[i + 1].u0; }
    // merge same-pitch fragments without lyric into previous note
    const m = [];
    for (const n of out) { const l = m[m.length - 1]; if (l && !n.lyric && !n.preserveAttack && n.on-l.off < .04 && l.pitch === n.pitch && l.u1 === n.u0 && l.lyric !== undefined) { l.u1 = n.u1; l.off=n.off; continue; } m.push(n); }
    return m;
  }

  // ---------------- spelling in key
  const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], STEP_PC = [0, 2, 4, 5, 7, 9, 11];
  const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  function keyAlters(fifths) { const a = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 }; if (fifths > 0) SHARP_ORDER.slice(0, fifths).forEach(s => a[s] = 1); if (fifths < 0) SHARP_ORDER.slice().reverse().slice(0, -fifths).forEach(s => a[s] = -1); return a; }
  function spell(midi, fifths) {
    const ka = keyAlters(fifths), pc = ((midi % 12) + 12) % 12;
    for (let i = 0; i < 7; i++) { const s = STEPS[i]; if ((STEP_PC[i] + ka[s] + 12) % 12 === pc) return mk(s, ka[s]); }
    // chromatic: prefer sharps in sharp keys/C, flats in flat keys
    const pref = fifths < 0 ? [0, -1, 1] : [0, 1, -1];
    for (const alt of pref) for (let i = 0; i < 7; i++) if ((STEP_PC[i] + alt + 12) % 12 === pc) return mk(STEPS[i], alt);
    function mk(step, alter) { const oct = Math.floor((midi - alter) / 12) - 1; return { step, alter, octave: oct }; }
  }
  const TYPES = { 1: ['16th', 0], 2: ['eighth', 0], 3: ['eighth', 1], 4: ['quarter', 0], 6: ['quarter', 1], 8: ['half', 0], 12: ['half', 1], 16: ['whole', 0] };
  // 2.4단계: 데스크톱 v1.7.6 (Finale / Songscription 식) 박 나누기 — 4/4에서 마디 가운데(3박)를 넘는 음은 붙임줄로 나눔
  //   (1박에서 시작하는 2분·점2분·온음표, 2박에서 시작하는 점2분음표는 그대로). 8-4-8 당김음은 그대로.
  const VALS = [16, 12, 8, 6, 4, 3, 2, 1];
  function pieces(a, b, barLen) {
    const ok = (v, p) => {
      const r = p % 4;
      if (barLen === 16 && p < 8 && 8 < p + v && !(p === 0 || (v === 12 && p === 4))) return false;
      if (v === 16) return p === 0;
      if (v === 12) return p === 0 || p === 4;
      if (v === 8) return r === 0;
      if (v === 6 || v === 4) return p % 2 === 0;
      if (v === 3) return r === 0 || r === 1;
      if (v === 2) return r <= 2;
      return true;
    };
    const out = []; let p = a;
    while (p < b) {
      // 2.4: 뒷박(8분)에서 시작해 다음 박부터 한 음표(2분·점2분)로 끝까지 가면 8분 + 그 음표 (Songscription 77마디처럼)
      if (p % 4 === 2 && p + 2 < b && b - (p + 2) >= 8 && VALS.includes(b - (p + 2)) && b <= barLen && ok(b - (p + 2), p + 2)) { out.push([p, p + 2]); p += 2; continue; }
      let d = 1; for (const v of VALS) if (p + v <= b && p + v <= barLen && ok(v, p)) { d = v; break; } out.push([p, p + d]); p += d;
    }
    return out;
  }
  // 쉼표는 점 없이 박 단위로 (2분쉼표는 1·3박에서만, 4분쉼표는 박 위에서만) — 데스크톱 v1.7.6 rest_pieces_r
  function restPieces(a, b, barLen) {
    const out = []; let p = a;
    while (p < b) {
      let d = 1;
      for (const v of [16, 8, 4, 2, 1]) {
        if (p + v > b || p + v > barLen || p % v) continue;
        if (v === 16 && !(p === 0 && barLen === 16)) continue;
        if (v === 8 && !(p === 0 || (p === 8 && barLen === 16))) continue;
        d = v; break;
      }
      out.push([p, p + d]); p += d;
    }
    return out;
  }
  // 빔 묶기 (데스크톱 v1.7.6 beam_marks): 한 박씩. 4/4에서 반 마디가 모두 점 없는 8분음표(쉼표 포함)면 한 묶음(최대 4개),
  // 2/4는 마디 전체, 3/4는 8분음표 여섯 개면 한 묶음. 쉼표에서 끊김. 16분음표 둘째 빔은 이웃끼리, 외톨이는 갈고리.
  //   items: [{p, len, t, dot, rest}] (마디 안 위치·16분 단위) → Map(index → [[level, 'begin'|'continue'|'end'|'forward hook'|'backward hook']])
  const BLEV = { eighth: 1, '16th': 2 };
  function beamMarks(items, full, q4 = 4) {
    const plain8 = it => it.t === 'eighth' && !it.dot;
    const segLen = full % q4 ? ((full / (q4 / 2)) % 3 === 0 ? 3 * (q4 / 2) : q4) : q4;
    const seg = i => {
      const mp = items[i].p;
      if (full === 4 * q4) { const h = Math.floor(mp / (2 * q4)); if (items.filter(it => Math.floor(it.p / (2 * q4)) === h).every(plain8)) return 'h' + h; }
      else if (full === 2 * q4) { if (items.every(plain8)) return 'bar'; }
      else if (full === 3 * q4) { if (items.every(it => plain8(it) && !it.rest)) return 'bar'; }
      return 'b' + Math.floor(mp / segLen);
    };
    const groups = []; let cur = [], curSeg = null;
    items.forEach((it, i) => {
      const lev = BLEV[it.t] || 0;
      if (it.rest || !lev) { if (cur.length > 1) groups.push(cur); cur = []; curSeg = null; return; }
      const sg = seg(i);
      if (cur.length && sg !== curSeg) { if (cur.length > 1) groups.push(cur); cur = []; }
      cur.push(i); curSeg = sg;
    });
    if (cur.length > 1) groups.push(cur);
    const marks = new Map();
    for (const g of groups) {
      g.forEach((i, k) => marks.set(i, [[1, k === 0 ? 'begin' : k === g.length - 1 ? 'end' : 'continue']]));
      const top = Math.max(...g.map(i => BLEV[items[i].t]));
      for (let lv = 2; lv <= top; lv++) {
        const has = g.map(i => BLEV[items[i].t] >= lv);
        let j = 0;
        while (j < g.length) {
          if (!has[j]) { j++; continue; }
          let r = j; while (r + 1 < g.length && has[r + 1]) r++;
          if (r > j) for (let t = j; t <= r; t++) marks.get(g[t]).push([lv, t === j ? 'begin' : t === r ? 'end' : 'continue']);
          else {
            const unit = q4 / (2 ** lv);
            const hk = j === 0 ? 'forward hook' : j === g.length - 1 ? 'backward hook' : (items[g[j]].p % (2 * unit) === 0 ? 'forward hook' : 'backward hook');
            marks.get(g[j]).push([lv, hk]);
          }
          j = r + 1;
        }
      }
    }
    return marks;
  }
  // 화면 악보 다듬기 (데스크톱 v1.7.6 engrave_prep — 음표·MIDI는 그대로, 악보 그림만):
  //  · 길게 끄는 소리: 가사 없는 음이 바로 앞 가사 음과 같은 높이로 틈 없이 이어지고 뒤가 다음 가사이거나 쉼표 → 붙임줄
  //  · 멜리스마: 한 글자를 여러 음으로 (뒤 음들에 어느 줄에도 가사 없음, 틈 없음, 바로 다음 가사, 2박 안 3음 이하) → 이음줄
  const sungN = n => [n.lyric, n.lyric2, ...Object.values(n.lyricN || {})].some(x => x && x !== MEL2_);
  const MEL2_ = '\u2027';
  const lastEngrave = { beams: 0, held: 0, slurs: 0 };
  function engravePrep(notes, marks, barLen) {
    let held = 0, slurs = 0;
    if (!notes.some(n => n.lyric)) return { held, slurs };
    const N = notes.length, stopAt = new Set();
    for (const [b, m] of Object.entries(marks || {})) if (m.bwd || m.endStop || m.ds || m.tocoda || m.fine) stopAt.add((+b + 1) * barLen);
    for (const [b, m] of Object.entries(marks || {})) if (m.fwd || m.endStart || m.coda || m.segno) stopAt.add(+b * barLen);
    for (let i = 1; i < N; i++) {
      const a = notes[i - 1], b = notes[i];
      if (b.tiePrev || a.tieNext || a.inst || b.inst || b.preserveAttack) continue;
      if (a.u1 !== b.u0 || a.pitch !== b.pitch || !a.lyric || sungN(b) || stopAt.has(b.u0)) continue;
      const c = notes[i + 1];
      if (c && c.u0 === b.u1 && !sungN(c)) continue;
      a.tieNext = true; b.tiePrev = true; a._held = true; held++;
    }
    let i = 0;
    while (i < N) {
      const a = notes[i];
      if (!a.lyric || a.inst) { i++; continue; }
      let j = i;
      while (j + 1 < N && notes[j + 1].u0 === notes[j].u1 && !notes[j + 1].inst && !sungN(notes[j + 1]) && !stopAt.has(notes[j + 1].u0)) j++;
      if (j > i) {
        const run = notes.slice(i, j + 1);
        let moves = 0, cnt = 0;
        for (let k = 1; k < run.length; k++) { if (run[k].pitch !== run[k - 1].pitch) moves++; if (!(run[k].tiePrev && run[k].pitch === run[k - 1].pitch)) cnt++; }
        const nxt = notes[j + 1];
        const bounded = !!nxt && nxt.u0 === notes[j].u1 && !!nxt.lyric;
        const tail = (!nxt || nxt.u0 > notes[j].u1) && cnt <= 2 && notes[j].u1 - notes[i + 1].u0 <= 8;
        const short = cnt <= 3 && notes[j].u1 - notes[i + 1].u0 <= 8;
        if (moves && short && (bounded || tail)) { a._slurStart = true; notes[j]._slurStop = true; slurs++; }
      }
      i = j > i ? j + 1 : i + 1;
    }
    return { held, slurs };
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  const KIND = { '': 'major', 'm': 'minor', '7': 'dominant', 'maj7': 'major-seventh', 'm7': 'minor-seventh', 'sus4': 'suspended-fourth', 'sus2': 'suspended-second', '6': 'major-sixth', 'm6': 'minor-sixth', 'dim': 'diminished', 'aug': 'augmented', '9': 'dominant-ninth', m9:'minor-ninth', maj9:'major-ninth', m7b5:'half-diminished', dim7:'diminished-seventh', add9:'major' };
  // One chord vocabulary for MusicXML, accompaniment and MIDI chord export.
  const QUALITIES = Object.freeze({'': [0,4,7], m:[0,3,7], '7':[0,4,7,10], maj7:[0,4,7,11], m7:[0,3,7,10],
    sus4:[0,5,7], sus2:[0,2,7], '6':[0,4,7,9], m6:[0,3,7,9], dim:[0,3,6], aug:[0,4,8], '9':[0,4,7,10,14],
    m9:[0,3,7,10,14], maj9:[0,4,7,11,14], m7b5:[0,3,6,10], dim7:[0,3,6,9], add9:[0,4,7,14]});
  function chordIntervals(q) { return (Object.hasOwn(QUALITIES, q) ? QUALITIES[q] : QUALITIES['']).slice(); }
  function chordQuality(kind, attr) {
    const k = (kind || '').trim(), text = (attr || '').trim();
    const aliases = {min:'m','-':'m',M7:'maj7','Δ7':'maj7','ø7':'m7b5','+':'aug','°':'dim'};
    const normalized = aliases[text] ?? text;
    if (normalized && Object.hasOwn(QUALITIES, normalized)) return normalized;
    const kinds = {'major':'','minor':'m','dominant':'7','major-seventh':'maj7','minor-seventh':'m7',
      'suspended-fourth':'sus4','suspended-second':'sus2','major-sixth':'6','minor-sixth':'m6',
      'diminished':'dim','augmented':'aug','dominant-ninth':'9','minor-ninth':'m9','major-ninth':'maj9',
      'half-diminished':'m7b5','diminished-seventh':'dim7'};
    return Object.hasOwn(kinds,k) ? kinds[k] : '';
  }
  const MEL2 = '\u2027'; // 2.3단계: 2절에서 새 글자 없이 앞 글자를 늘이는 음표

  /** song: {title, fifths, mode, meter, bpm, notes:[{u0,u1,pitch,lyric}], chords:[{u, root, q}] } (16ths from bar 1 start) */
  function toMusicXML(song, opts = {}) {
    const M = song.meter || 4, barLen = M * 4, fifths = song.fifths;
    const lyricSize = 13 * Math.max(0.6, Math.min(2, Number(song.layout?.lyrics) || 1));
    const lastU = Math.max(barLen, ...song.notes.map(n => n.u1), ...(song.chords || []).map(c => c.u + 1));
    const nBars = Math.max(song.nBars || 0, Math.ceil(lastU / barLen));
    let x = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0">\n<work><work-title>${esc(song.title || '제목 없음')}</work-title></work>\n<identification><encoding><software>참아찌뮤직스튜디오 Web (데모)</software></encoding></identification>\n<defaults><word-font font-family="Noto Sans KR" font-weight="bold" font-size="13"/><lyric-font font-family="Noto Sans KR" font-weight="bold" font-size="${lyricSize}"/></defaults>\n<part-list><score-part id="P1"><part-name print-object="no">멜로디</part-name></score-part></part-list>\n<part id="P1">\n`;
    const notes = song.notes.map(n => ({ ...n })).sort((a, b) => a.u0 - b.u0), chords = (song.chords || []).slice().sort((a, b) => a.u - b.u);
    // 2.4단계: 악보 그림 다듬기 (붙임줄·이음줄) — 펼친 확인용 복사본(engrave:false)에는 안 함
    const eg = opts.engrave === false ? { held: 0, slurs: 0 } : engravePrep(notes, song.marks, barLen);
    let nBeam = 0;
    for (let m = 0; m < nBars; m++) {
      const s = m * barLen, e = s + barLen;
      const mk = (song.marks || {})[m] || {};
      x += `<measure number="${m + 1}">\n`;
      // 2.2단계: 왼쪽 세로줄 — 도돌이 시작 ‖: · 1·2번 괄호 시작
      if (mk.fwd || mk.endStart) x += `<barline location="left">${mk.fwd ? '<bar-style>heavy-light</bar-style>' : ''}${mk.endStart ? `<ending number="${mk.endStart}" type="start">${mk.endTxt || mk.endStart + '.'}</ending>` : ''}${mk.fwd ? '<repeat direction="forward"/>' : ''}</barline>\n`;
      if (m === 0) x += `<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths><mode>${song.mode || 'major'}</mode></key><time><beats>${M}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line>${song.clefOct ? `<clef-octave-change>${song.clefOct}</clef-octave-change>` : ''}</clef></attributes>\n<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(song.bpm)}</per-minute></metronome></direction-type><sound tempo="${Math.round(song.bpm)}"/></direction>\n`;
      if (m > 0 && (m % 4 === 0 || mk.coda || mk.sysBreak)) x += `<print new-system="yes"/>\n`;
      if (mk.reh) x += `<direction placement="above"><direction-type><rehearsal font-weight="bold" font-size="14" enclosure="rectangle">${esc(mk.reh)}</rehearsal></direction-type></direction>\n`;
      if (mk.segno) x += `<direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>\n`;
      if (mk.coda) x += `<direction placement="above"><direction-type><coda/></direction-type><direction-type><words font-weight="bold" font-size="13">Coda</words></direction-type><sound coda="coda"/></direction>\n`;
      // events inside bar
      const ev = [];
      for (const n of notes) { const a = Math.max(n.u0, s), b = Math.min(n.u1, e); if (b > a) ev.push({ a, b, n, first: a === n.u0, last: b === n.u1 }); }
      const els = []; let p = s;
      const curAlt = {};
      for (const v of ev) {
        if (v.a > p) restPieces(p - s, v.a - s, barLen).forEach(([a, b]) => els.push({ a: a + s, b: b + s, rest: true }));
        const ps = pieces(v.a - s, v.b - s, barLen);
        ps.forEach(([a, b], i) => els.push({ a: a + s, b: b + s, n: v.n, tieStart: !(v.last && i === ps.length - 1) || !!(v.n.tieNext && v.last && i === ps.length - 1), tieStop: !(v.first && i === 0) || !!(v.n.tiePrev && v.first && i === 0), lyric: v.first && i === 0 ? v.n.lyric : null, lyric2: v.first && i === 0 ? v.n.lyric2 : null, lyricN: v.first && i === 0 ? v.n.lyricN : null, slurStart: v.first && i === 0 && !!v.n._slurStart, slurStop: v.last && i === ps.length - 1 && !!v.n._slurStop }));
        p = v.b;
      }
      if (p < e) { if (p === s) els.push({ a: s, b: e, rest: true, whole: true }); else restPieces(p - s, e - s, barLen).forEach(([a, b]) => els.push({ a: a + s, b: b + s, rest: true })); }
      // 2.4단계: 빔 (박 단위 묶음)
      const bm = beamMarks(els.map(el => { const d = el.b - el.a, T = TYPES[d] || ['16th', 0]; return { p: el.a - s, len: d, t: el.whole ? 'whole' : T[0], dot: T[1], rest: !!el.rest }; }), barLen);
      for (const lst of bm.values()) if (lst.some(([lv, t]) => lv === 1 && t === 'begin')) nBeam++;
      // harmony placement
      const hs = chords.filter(c => c.u >= s && c.u < e);
      let hi = 0;
      let rp = mk.rehPick || null;
      els.forEach((el, ei) => {
        if (rp && el.a >= s + rp.u) { x += `<direction placement="above"><direction-type><rehearsal font-weight="bold" font-size="14" enclosure="rectangle">${esc(rp.label)}</rehearsal></direction-type></direction>\n`; rp = null; }
        while (hi < hs.length && hs[hi].u < el.b) {
          const c = hs[hi], off = c.u - el.a, sp = spell(60 + c.root, fifths);
          x += `<harmony print-frame="no"><root><root-step>${sp.step}</root-step>${sp.alter ? `<root-alter>${sp.alter}</root-alter>` : ''}</root><kind text="${esc(c.q)}">${KIND[c.q] || 'major'}</kind>${c.q === 'add9' ? '<degree print-object="no"><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree>' : ''}${off > 0 ? `<offset>${off}</offset>` : ''}</harmony>\n`;
          hi++;
        }
        const d = el.b - el.a;
        if (el.rest) {
          if (el.whole) x += `<note><rest measure="yes"/><duration>${d}</duration></note>\n`;
          else { const [t, dot] = TYPES[d]; x += `<note><rest/><duration>${d}</duration><type>${t}</type>${dot ? '<dot/>' : ''}</note>\n`; }
          return;
        }
        const sp = spell(el.n.pitch, fifths), ka = keyAlters(fifths)[sp.step], k = sp.step + sp.octave;
        const cur = k in curAlt ? curAlt[k] : ka;
        const acc = sp.alter !== cur ? `<accidental>${sp.alter === 1 ? 'sharp' : sp.alter === -1 ? 'flat' : 'natural'}</accidental>` : '';
        curAlt[k] = sp.alter;
        const [t, dot] = TYPES[d];
        x += `<note><pitch><step>${sp.step}</step>${sp.alter ? `<alter>${sp.alter}</alter>` : ''}<octave>${sp.octave}</octave></pitch><duration>${d}</duration>${el.tieStop ? '<tie type="stop"/>' : ''}${el.tieStart ? '<tie type="start"/>' : ''}<type>${t}</type>${dot ? '<dot/>' : ''}${acc}`;
        if (bm.has(ei)) x += bm.get(ei).map(([lv, tx]) => `<beam number="${lv}">${tx}</beam>`).join('');
        if (el.tieStop || el.tieStart || el.slurStart || el.slurStop) x += `<notations>${el.tieStop ? '<tied type="stop"/>' : ''}${el.tieStart ? '<tied type="start"/>' : ''}${el.slurStart ? '<slur type="start" number="1" placement="above"/>' : ''}${el.slurStop ? '<slur type="stop" number="1"/>' : ''}</notations>`;
        if (el.lyric) x += `<lyric number="1"><syllabic>single</syllabic><text font-family="Noto Sans KR" font-weight="bold" font-size="${lyricSize}">${esc(el.lyric)}</text></lyric>`;
        if (el.lyric2 === MEL2) x += `<lyric number="2"><extend/></lyric>`;
        else if (el.lyric2) x += `<lyric number="2"><syllabic>single</syllabic><text font-family="Noto Sans KR" font-weight="bold" font-size="${lyricSize}">${esc(el.lyric2)}</text></lyric>`;
        if (el.lyricN) for (const [t, ly] of Object.entries(el.lyricN)) x += ly === MEL2 ? `<lyric number="${t}"><extend/></lyric>` : `<lyric number="${t}"><syllabic>single</syllabic><text font-family="Noto Sans KR" font-weight="bold" font-size="${lyricSize}">${esc(ly)}</text></lyric>`;
        x += `</note>\n`;
      });
      // 2.2단계: 마디 끝 — To Coda · D.S. al Coda 글자(연주 정보 sound 포함) · 괄호 끝 · 도돌이 끝 :‖
      if (mk.tocoda) x += `<direction placement="above"><direction-type><words font-weight="bold" font-size="13" halign="right">To Coda</words></direction-type><direction-type><coda/></direction-type><sound tocoda="coda"/></direction>\n`;
      if (mk.fine) x += `<direction placement="above"><direction-type><words font-weight="bold" font-size="13" halign="right">Fine</words></direction-type><sound fine="yes"/></direction>\n`;
      if (mk.ds) x += `<direction placement="above"><direction-type><words font-weight="bold" font-size="13" halign="right">${typeof mk.ds === 'string' ? esc(mk.ds) : 'D.S. al Coda'}</words></direction-type><sound dalsegno="segno"/></direction>\n`;
      if (mk.bwd || mk.endStop) x += `<barline location="right"><bar-style>${mk.bwd ? 'light-heavy' : 'light-light'}</bar-style>${mk.endStop ? `<ending number="${mk.endStop[0]}" type="${mk.endStop[1]}"/>` : ''}${mk.bwd ? `<repeat direction="backward"${mk.times > 2 ? ` times="${mk.times}"` : ''}/>` : ''}</barline>\n`;
      else if (m === nBars - 1) x += `<barline location="right"><bar-style>light-heavy</bar-style></barline>\n`;
      else if (mk.ds || (song.marks && song.marks[m + 1] && song.marks[m + 1].coda)) x += `<barline location="right"><bar-style>light-light</bar-style></barline>\n`;
      x += `</measure>\n`;
    }
    lastEngrave.beams = nBeam; lastEngrave.held = eg.held; lastEngrave.slurs = eg.slurs;
    return x + `</part>\n</score-partwise>\n`;
  }

  // ---------------- ④ 가사 글자 나누기 (2.1단계)
  // 한글 한 글자 = 음표 하나 · '-' 또는 '~' = 앞 글자 늘이기(이음줄) · '_' = 부르지 않음(전주·간주)
  // 영문·숫자 덩어리 = 음표 하나 · 띄어쓰기·줄바꿈·문장부호는 무시. 각 글자의 글상자 안 위치(pos, len)도 돌려줌
  function lyricTokens(text) {
    const out = []; let latin = '', lpos = 0, i = 0;
    const flush = () => { if (latin) { out.push({ t: latin, pos: lpos, len: latin.length }); latin = ''; } };
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (isHangul(c)) { flush(); out.push({ t: ch, pos: i, len: ch.length }); }
      else if (ch === '-' || ch === '~' || ch === '_') { flush(); out.push({ t: ch === '_' ? '_' : '-', pos: i, len: 1 }); }
      else if (/[A-Za-z0-9'’]/.test(ch)) { if (!latin) lpos = i; latin += ch; }
      else flush();
      i += ch.length;
    }
    flush(); return out;
  }
  // 악보 음표의 가사 → 글상자 글: 쉼표(1박 이상)에서 줄바꿈, 가사 없는 음표는 앞 글자에 이어지면 '-', 전주·간주처럼 떨어져 있으면 '_'
  function lyricsFromScore(notes) {
    if (!notes.some(n => n.lyric && n.lyric.trim())) return '';
    const parts = []; let prevKind = null;
    notes.forEach((n, i) => {
      const prev = notes[i - 1], gap = prev ? n.q0 - prev.q1 : 99, rest = gap >= 1 - 1e-6;
      if (prev && rest) parts.push('\n');
      const ly = (n.lyric || '').trim();
      let tok;
      if (ly) tok = ly; else tok = (!rest && (prevKind === 'syl' || prevKind === '-')) ? '-' : '_';
      prevKind = ly ? 'syl' : tok;
      parts.push(tok === '-' || tok === '_' ? ' ' + tok + ' ' : tok);
    });
    // '_' 만 있는 줄(전주·간주)은 이어서 한 줄로 묶음
    const lines = parts.join('').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l), out = [];
    for (const l of lines) { const only = /^[_ ]+$/.test(l), prev = out[out.length - 1]; if (only && prev && /^[_ ]+$/.test(prev)) out[out.length - 1] = prev + ' ' + l; else out.push(l); }
    return out.join('\n');
  }
  // ---------------- MIDI writer (format 1: tempo / melody+lyrics / chords)
  function vlq(n) { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; }
  function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
  function track(events, endTick = 0) { // events [{t, bytes}]
    events.sort((a, b) => a.t - b.t || (a.o || 0) - (b.o || 0));
    const d = []; let last = 0;
    for (const e of events) { d.push(...vlq(Math.max(0, e.t - last)), ...e.bytes); last = e.t; }
    d.push(...vlq(Math.max(0, endTick - last)), 0xff, 0x2f, 0);
    return [0x4d, 0x54, 0x72, 0x6b, ...u32(d.length), ...d];
  }
  function meta(type, bytes) { return [0xff, type, ...vlq(bytes.length), ...bytes]; }
  function toMIDI(song, opts = {}) {
    const TPQ = 480, tpu = TPQ / 4, enc = new TextEncoder();
    const tempo = Math.round(60000000 / song.bpm), M = song.meter || 4;
    const t0 = [{ t: 0, bytes: meta(0x51, [(tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255]) }, { t: 0, bytes: meta(0x58, [M, 2, 24, 8]) }, { t: 0, bytes: meta(0x59, [(song.fifths + 256) & 255, song.mode === 'minor' ? 1 : 0]) }, { t: 0, bytes: meta(0x03, Array.from(enc.encode(song.title || '곡'))) }];
    const mel = [{ t: 0, bytes: meta(0x03, Array.from(enc.encode('멜로디'))) }, { t: 0, bytes: [0xc0, opts.melodyProgram ?? 0] }];
    // Explicit score ties denote a single attack. Do not infer ties here:
    // the independent raw performance export retains every detected attack.
    const melodyNotes = [];
    for (const n of song.notes.slice().sort((a,b)=>a.u0-b.u0)) {
      const last = melodyNotes[melodyNotes.length - 1];
      if (!opts.exactEnd && last && last.tieNext && n.tiePrev && !n.lyric &&
          last.pitch === n.pitch && last.u1 === n.u0) {
        last.u1 = n.u1; last.tieNext = n.tieNext;
      } else melodyNotes.push({ ...n });
    }
    for (const n of melodyNotes) {
      const a = Math.round(n.u0 * tpu), b = Math.max(a + 1, Math.round(n.u1 * tpu));
      if (n.lyric) mel.push({ t: a, o: 0, bytes: meta(0x05, Array.from(enc.encode(n.lyric))) });
      mel.push({ t: a, o: 1, bytes: [0x90, n.pitch, 90] }, { t: b, o: -1, bytes: [0x80, n.pitch, 0] });
    }
    const ch = [{ t: 0, bytes: meta(0x03, Array.from(enc.encode('코드'))) }, { t: 0, bytes: [0xc1, 0] }];
    const cs = (song.chords || []).slice().sort((a, b) => a.u - b.u);
    // A score MIDI has the same complete final measure as MusicXML.
    // A performance MIDI instead ends at the last detected note in seconds.
    const lastU = Math.max(0, ...song.notes.map(n=>n.u1), ...cs.map(c=>c.u+1));
    const endU = opts.exactEnd ? lastU : Math.max(1, song.nBars || 0, Math.ceil(lastU/(M*4)))*M*4;
    const endTick = Math.round(endU*tpu);
    cs.forEach((c, i) => {
      const a = Math.round(c.u * tpu), b = i + 1 < cs.length ? Math.round(cs[i + 1].u * tpu) : endTick;
      if (b <= a) return;
      const iv = chordIntervals(c.q);
      ch.push({ t: a, o: 0, bytes: meta(0x01, Array.from(enc.encode(DSP.pcName(c.root, song.fifths) + c.q))) });
      for (const x of iv) { const p = 48 + c.root + x; ch.push({ t: a, o: 1, bytes: [0x91, p, 60] }, { t: b, o: -1, bytes: [0x81, p, 0] }); }
    });
    const tracks = [track(t0,endTick), track(mel,endTick), track(ch,endTick)];
    const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (TPQ >> 8) & 255, TPQ & 255];
    return new Uint8Array([...head, ...tracks.flat()]);
  }

  // An independent, melody-only export with the original *detected* timing.
  // Constant tempo gives the DAW the original elapsed seconds (including
  // leading silence); it is not a claim that the detected beat map is exact.
  function toPerformanceMIDI(song, notes) {
    const bpm = Number(song.bpm);
    if (!Number.isFinite(bpm) || bpm < 10 || bpm > 500) throw new Error('템포를 확인해 주세요.');
    if (!notes.length) throw new Error('내보낼 멜로디 음표가 없어요.');
    // Use the rounded MIDI tempo to avoid cumulative time error.
    const secPerQ = Math.round(60000000 / bpm) / 1000000;
    const timed = notes.map(n => {
      if (!Number.isFinite(n.on) || !Number.isFinite(n.off) || n.on < 0 ||
          n.off <= n.on || !Number.isInteger(n.pitch) || n.pitch < 0 || n.pitch > 127)
        throw new Error('멜로디 음표 데이터가 올바르지 않아요.');
      return { ...n, u0: n.on / secPerQ * 4, u1: n.off / secPerQ * 4 };
    });
    return toMIDI({ ...song, notes: timed, chords: [] }, {exactEnd:true});
  }


  // Independent, aligned detected stem tracks (no synthetic accompaniment).
  function toStemMIDI(stems,bpm,duration,{splitDrums=false}={}){
    // Separate percussion tracks share GM channel 10. Each key must belong to only one track.
    const drumKeys=new Map();
    const instruments=new Map(Object.entries({vocals:'Vocals',piano:'Piano',guitar:'Guitar',bass:'Bass',drums:'Drums',strings:'Strings',wind:'Wind',instrumental:'Instrumental',other:'Other'}));
    const tempo=Math.round(60000000/Number(bpm)),TPQ=480,enc=new TextEncoder();
    if(!Number.isFinite(tempo)||tempo<120000||tempo>6000000||!Number.isFinite(duration)||duration<=0||duration>1800||!Array.isArray(stems)||!stems.length||stems.length>(splitDrums?16:15))throw Error('스템 MIDI 설정 오류');
    const tick=t=>Math.round(t*1000000/tempo*TPQ),end=Math.max(1,tick(duration));
    const name=t=>meta(3,Array.from(enc.encode(String(t).slice(0,100))));
    const tracks=[track([{t:0,bytes:meta(0x51,[(tempo>>16)&255,(tempo>>8)&255,tempo&255])},{t:0,bytes:name('Stem MIDI')}],end)];
    let channel=0,drumUsed=false;
    for(const stem of stems){
      const drum=stem.kind==='drums';
      if(drum&&drumUsed&&!splitDrums)throw Error('드럼 트랙은 하나만 선택하세요.');
      if(channel===9)channel++;
      const c=drum?9:channel++;if(drum)drumUsed=true;if(c>15)throw Error('MIDI 채널 초과');
      const label=String(stem.label??'').trim();
      const instrument=instruments.get(stem.kind);
      const generic=/^(?:(?:track|stem|audio|트랙|스템)[ _-]*)?\d*$/i.test(label);
      const trackLabel=generic&&instrument?instrument+(label?' - '+label:''):label;
      const events=[{t:0,bytes:name(trackLabel)}];
      if(instrument)events.push({t:0,bytes:meta(4,Array.from(enc.encode(instrument)))});
      if(!drum)events.push({t:0,bytes:[0xc0|c,Math.max(0,Math.min(127,Math.round(stem.program||0)))]});
      const byPitch=new Map();
      for(const n of stem.notes){
        if(!Number.isFinite(n.on)||!Number.isFinite(n.off)||n.on<0||n.off<=n.on||n.off>duration+.001||!Number.isInteger(n.pitch)||n.pitch<0||n.pitch>127)throw Error('스템 음표 데이터 오류');
        if(drum&&splitDrums){
          if(drumKeys.has(n.pitch)&&drumKeys.get(n.pitch)!==tracks.length)throw Error('같은 드럼 음이 여러 트랙에 지정됐습니다.');
          drumKeys.set(n.pitch,tracks.length);
        }
        if(n.on>=duration)continue;
        const a=Math.min(end-1,tick(n.on)),b=Math.min(end,Math.max(a+1,tick(n.off)));
        const v=Math.max(1,Math.min(127,Math.round(n.velocity||85)));
        if(!byPitch.has(n.pitch))byPitch.set(n.pitch,new Map());
        const starts=byPitch.get(n.pitch),prev=starts.get(a);
        // A MIDI key can only be retriggered once at a given tick.
        if(prev){prev.b=Math.max(prev.b,b);prev.v=Math.max(prev.v,v);}
        else starts.set(a,{a,b,v});
      }
      for(const [pitch,starts] of byPitch){
        const hits=Array.from(starts.values()).sort((x,y)=>x.a-y.a);
        for(let i=0;i<hits.length;i++){
          const {a,b,v}=hits[i],off=Math.min(b,hits[i+1]?.a??end);
          events.push({t:a,o:1,bytes:[0x90|c,pitch,v]},{t:off,o:-1,bytes:[0x80|c,pitch,0]});
        }
      }
      tracks.push(track(events,end));
    }
    return new Uint8Array([0x4d,0x54,0x68,0x64,0,0,0,6,0,1,0,tracks.length,TPQ>>8,TPQ&255,...tracks.flat()]);
  }

  // 악기별 편곡 MIDI 내보내기 (Type 1: 메타·원곡 멜로디·악기별 반주·드럼 분리)
  // Key signature in the exported arrangement must match the transposed pitches.
  function arrangementFifths(fifths, transpose=0) {
    const f=Number.isInteger(fifths)?Math.max(-7,Math.min(7,fifths)):0;
    const tr=Math.round(+transpose||0);
    if(tr%12===0)return f;
    const pc=((7*f+tr)%12+12)%12;
    return Array.from({length:15},(_,i)=>i-7).filter(n=>((7*n)%12+12)%12===pc)
      .sort((a,b)=>Math.abs(a)-Math.abs(b)||Math.abs(a-f)-Math.abs(b-f))[0];
  }
  // Input consists of adjacent note-on/off pairs. Resolve collisions after
  // conversion to ticks and GM mapping, independently for every key.
  function cleanPart(events,windowTicks){
    const out=[],pairs=[],last=new Map();
    for(let i=0;i<events.length;i++){
      const e=events[i];
      if((e.bytes[0]&240)===144)pairs.push([e,events[++i]]);
      else out.push(e);
    }
    pairs.sort((x,y)=>x[0].t-y[0].t);
    for(const pair of pairs){
      const [on,off]=pair,key=on.bytes[1],prev=last.get(key);
      if(prev&&prev[1].t>on.t){
        if(on.t-prev[0].t<=windowTicks){
          prev[0].bytes[2]=Math.max(prev[0].bytes[2],on.bytes[2]);
          prev[1].t=Math.max(prev[1].t,off.t);
          continue;
        }
        prev[1].t=on.t;
      }
      last.set(key,pair);out.push(on,off);
    }
    return out;
  }
  function toArrangementMIDI(song, arrangement, opts = {}) {
    if (!song || !Array.isArray(song.notes) || !arrangement || !Array.isArray(arrangement.ev)) {
      throw new Error('먼저 악보를 불러오고 반주를 만들어 주세요.');
    }
    const TPQ = 480, enc = new TextEncoder();
    // Match the rendered arrangement's seconds-per-quarter, not a potentially
    // stale BPM label. Use the same representable MIDI tempo for event ticks.
    const declaredBpm = +(arrangement.bpm || song.bpm || 90);
    const spq = arrangement.spq == null ? 60 / declaredBpm : +arrangement.spq;
    const tempo = Math.round(spq * 1000000);
    const countIn = +(arrangement.countIn ?? 0);
    if (!Number.isFinite(spq) || spq <= 0 || tempo < 1 || tempo > 0xffffff ||
        !Number.isFinite(countIn) || countIn < 0) {
      throw new Error('MIDI 템포 또는 카운트인 정보가 올바르지 않습니다.');
    }
    const midiSpq = tempo / 1000000;
    const toTick = seconds => Math.max(0, Math.round((seconds - countIn) / midiSpq * TPQ));
    const nameMeta = name => meta(0x03, Array.from(enc.encode(name)));
    const meter = Math.max(1, +(song.meter || 4));
    const beatType = Math.max(1, +(song.beatType || 4));
    const metaTrack = [
      { t: 0, bytes: meta(0x51, [(tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255]) },
      { t: 0, bytes: meta(0x58, [meter & 255, Math.round(Math.log2(beatType)) & 255, 24, 8]) },
      { t: 0, bytes: meta(0x59, [((arrangementFifths(song.fifths,opts.transpose) + 256) & 255), song.mode === 'minor' ? 1 : 0]) },
      { t: 0, bytes: nameMeta(song.title || 'Melody Gongbang') }
    ];
    const tracks = [track(metaTrack)];
    const overlapWindow=Math.min(12,Math.round(.012*TPQ/midiSpq));

    const melody = [{ t: 0, o: -10, bytes: nameMeta('Melody - Original') }];
    for (const n of song.notes) {
      if (!Number.isFinite(+n.q0) || !Number.isFinite(+n.q1) || !Number.isFinite(+n.pitch)) continue;
      const a = Math.max(0, Math.round(+n.q0 * TPQ));
      const b = Math.max(a + 1, Math.round(+n.q1 * TPQ));
      const pitch = Math.max(0, Math.min(127, Math.round(+n.pitch + (+(opts.transpose || 0)))));
      if (n.lyric) melody.push({ t: a, o: 0, bytes: meta(0x05, Array.from(enc.encode(String(n.lyric)))) });
      melody.push(
        { t: a, o: 1, bytes: [0x90, pitch, 92] },
        { t: b, o: -1, bytes: [0x80, pitch, 0] }
      );
    }
    if (opts.melodyGuide !== false) tracks.push(track(cleanPart(melody,0)));

    const gm = { piano: 0, epiano: 4, guitar: 24, eguitar: 27, strings: 48, bass: 33, wind: 66, flute: 73, accordion: 21, percussion: null };
    const names = { piano: 'Piano', epiano: 'Electric Piano', guitar: 'Acoustic Guitar', eguitar: 'Electric Guitar', strings: 'Strings', bass: 'Bass', wind: 'Saxophone', flute: 'Flute', accordion: 'Accordion', percussion: 'Percussion' };
    const parts=opts.melodyGuide===false?arrangement.ev:arrangement.ev.filter(e=>!e.guide);
    const instruments = [...new Set(parts.map(e => e.inst))].filter(k => Object.prototype.hasOwnProperty.call(gm, k));
    let channel = 1; // Channel 0 belongs to the original melody.
    for (const inst of instruments) {
      if (channel === 9) channel++;
      if (channel > 15) throw new Error('MIDI 악기 트랙이 너무 많습니다.');
      const hand=inst==='percussion';
      const ch=hand?9:channel++;
      const events = [
        { t: 0, o: -10, bytes: nameMeta(names[inst] || String(inst)) },
        ...(hand?[]:[{ t: 0, bytes: [0xC0 | ch, gm[inst]] }])
      ];
      for (const e of parts) {
        if (e.inst !== inst || !Number.isFinite(+e.t)) continue;
        const a = toTick(+e.t);
        const b = Math.max(a + 1, toTick(+e.t + Math.max(0, +(e.d ?? 0.2))));
        const key = Math.max(0, Math.min(127, Math.round(+e.p)));
        if(!Number.isFinite(key))continue;
        // GM percussion channel: high/low bongo and cabasa for the shaker.
        const p=hand?(key>=70?69:key>=59?60:61):key;
        const v = Math.max(1, Math.min(127, Math.round(e.v == null ? 88 : +e.v)));
        if (!Number.isFinite(p)) continue;
        if(inst==='piano'&&Number.isFinite(e.pedalEnd)){
          const up=toTick(e.pedalEnd)-1;
          if(up>a+2)events.push({t:a+1,o:2,bytes:[0xB0|ch,64,100]},{t:up,o:-2,bytes:[0xB0|ch,64,0]});
        }
        events.push(
          { t: a, o: 1, bytes: [0x90 | ch, p, v] },
          { t: b, o: -1, bytes: [0x80 | ch, p, 0] }
        );
      }
      tracks.push(track(cleanPart(events,overlapWindow)));
    }

    if (Array.isArray(arrangement.drum) && arrangement.drum.length) {
      const drum = [{ t: 0, o: -10, bytes: nameMeta('Drums') }];
      const notes = { kick: 36, snare: 38, hat: 42, floorLow: 41, floorHigh: 43, tom: 45, tomMid: 47, tomHigh: 48, tomTop: 50, crash: 49, rim: 37, click: 37, clickHi: 37 };
      for (const d of arrangement.drum) {
        const p = notes[d.k];
        if (p == null || !Number.isFinite(+d.t)) continue;
        const a = toTick(+d.t), b = a + 48;
        const v = Math.max(1, Math.min(127, Math.round((d.v == null ? 0.8 : +d.v) * 100)));
        drum.push(
          { t: a, o: 1, bytes: [0x99, p, v] },
          { t: b, o: -1, bytes: [0x89, p, 0] }
        );
      }
      tracks.push(track(cleanPart(drum,overlapWindow)));
    }

    const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1,
      (tracks.length >> 8) & 255, tracks.length & 255, (TPQ >> 8) & 255, TPQ & 255];
    return new Uint8Array([...head, ...tracks.flat()]);
  }

  // ---------------- readers (feature 4)
  // 2.2단계: 되돌이표(‖: :‖)·1·2번 괄호·D.S./D.C. al Coda/al Fine·𝄋·To Coda·𝄌 를 따라 연주 순서대로 펼쳐 읽음.
  //   가사가 여러 줄(1절·2절)이면 반복 회차에 맞는 줄을 씀. 결과의 unroll = {order:[[악보 마디, 회차]], folded}
  function parseMusicXML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('MusicXML 해석 실패');
    const title = doc.querySelector('work-title')?.textContent || doc.querySelector('movement-title')?.textContent || '';
    const part = doc.querySelector('part'); if (!part) throw new Error('파트 없음');
    let div = 1, fifths = 0, mode = 'major', beats = 4, beatType = 4, bpm = 0;
    const meas = [];
    let openEnding = null;
    for (const me of part.querySelectorAll(':scope > measure')) {
      let mpos = 0, maxPos = 0, lastStart = 0; const notes = [], chords = []; let reh = '';
      const info = { fwd: false, bwd: false, times: 2, ending: null };
      for (const el of me.children) {
        const tn = el.tagName;
        if (tn === 'attributes') {
          const d = el.querySelector('divisions'); if (d) div = +d.textContent;
          const f = el.querySelector('key fifths'); if (f) fifths = +f.textContent;
          const mo = el.querySelector('key mode'); if (mo) mode = mo.textContent.trim();
          const b = el.querySelector('time beats'); if (b) beats = +b.textContent;
          const bt = el.querySelector('time beat-type'); if (bt) beatType = +bt.textContent;
        } else if (tn === 'barline') {
          const r = el.querySelector('repeat');
          if (r) { if (r.getAttribute('direction') === 'forward') info.fwd = true; if (r.getAttribute('direction') === 'backward') { info.bwd = true; if (r.getAttribute('times')) info.times = Math.max(2, +r.getAttribute('times') || 2); } }
          const e = el.querySelector('ending');
          if (e) {
            const nums = ((e.getAttribute('number') || '1').match(/\d+/g) || ['1']).map(Number);
            if (e.getAttribute('type') === 'start') openEnding = nums;
            info.ending = openEnding || nums;
            if (/stop|discontinue/.test(e.getAttribute('type'))) { info.ending = info.ending || nums; info._close = true; }
          }
        } else if (tn === 'direction' || tn === 'sound') {
          const s = tn === 'sound' ? el : el.querySelector('sound');
          if (s && s.getAttribute('tempo') && !bpm) bpm = +s.getAttribute('tempo');
          const pm = el.querySelector('per-minute'); if (pm && !bpm) bpm = +pm.textContent;
          let hasSnd = false;
          if (s) for (const k of ['segno', 'coda', 'tocoda', 'dalsegno', 'dacapo', 'fine']) if (s.getAttribute(k)) { hasSnd = true; info[k === 'dalsegno' ? 'ds' : k === 'dacapo' ? 'dc' : k] = true; }
          if (tn === 'direction') {
            const w = [...el.querySelectorAll('words')].map(x => x.textContent).join(' ').trim();
            const rh = el.querySelector('rehearsal'); if (rh) reh = rh.textContent.trim();
            if (!hasSnd) { // 소리 정보가 없으면 적힌 글자로 판단
              if (/\bD\.?\s?S\.?|dal\s+segno/i.test(w)) info.ds = true;
              else if (/\bD\.?\s?C\.?|da\s+capo/i.test(w)) info.dc = true;
              else if (/to\s+coda/i.test(w)) info.tocoda = true;
              else if (/^\s*fine\s*$/i.test(w)) info.fine = true;
              else if (el.querySelector('segno')) info.segno = true;
              else if (el.querySelector('coda') || /^\s*coda\s*$/i.test(w)) info.coda = true;
            }
          }
        } else if (tn === 'harmony') {
          const step = el.querySelector('root-step')?.textContent, alt = +(el.querySelector('root-alter')?.textContent || 0);
          if (step) {
            const kind = el.querySelector('kind'); const k = kind?.textContent || 'major';
            let q = chordQuality(k, kind?.getAttribute('text'));
            // MusicXML writers can describe add9 structurally, without a
            // display-text attribute. Interpret the supported exact degree.
            const degrees = [...el.querySelectorAll('degree')];
            if (k.trim() === 'major' && q === '' && degrees.length === 1) {
              const d = degrees[0];
              if (d.querySelector('degree-value')?.textContent.trim() === '9' &&
                  d.querySelector('degree-alter')?.textContent.trim() === '0' &&
                  d.querySelector('degree-type')?.textContent.trim() === 'add') q = 'add9';
            }
            const off = +(el.querySelector('offset')?.textContent || 0) / div;
            chords.push({ q4: mpos + off, root: (STEP_PC[STEPS.indexOf(step)] + alt + 12) % 12, q });
          }
        } else if (tn === 'backup') { mpos -= +el.querySelector('duration').textContent / div; }
        else if (tn === 'forward') { mpos += +el.querySelector('duration').textContent / div; }
        else if (tn === 'note') {
          const dur = +(el.querySelector('duration')?.textContent || 0) / div;
          const isChord = !!el.querySelector('chord'), voice = el.querySelector('voice')?.textContent || '1', staff = el.querySelector('staff')?.textContent || '1';
          const start = isChord ? lastStart : mpos;
          if (!isChord) { lastStart = mpos; mpos += dur; }
          if (el.querySelector('grace')) continue;
          if (voice !== '1' || staff !== '1' || isChord) { maxPos = Math.max(maxPos, mpos); continue; }
          const p = el.querySelector('pitch');
          if (p) {
            const step = p.querySelector('step').textContent, alt = +(p.querySelector('alter')?.textContent || 0), oct = +p.querySelector('octave').textContent;
            const midi = (oct + 1) * 12 + STEP_PC[STEPS.indexOf(step)] + alt;
            const ties = [...el.querySelectorAll('tie')].map(t => t.getAttribute('type'));
            const lys = {};
            for (const ly of el.querySelectorAll('lyric')) {
              const raw = (ly.getAttribute('number') || '').trim() || '1';
              if (!/^\d+$/.test(raw) || !Number.isSafeInteger(+raw) || +raw < 1) continue;
              const num = String(+raw);
              if (num in lys) continue;
              const t = [...ly.querySelectorAll('text')].map(x => x.textContent).join('').trim().normalize('NFC');
              if (t && !/^[-_~—–]$/.test(t)) lys[num] = t;
              else if (ly.querySelector('extend')) lys[num] = '';
            }
            notes.push({ q0: start, q1: start + dur, pitch: midi, lys, tieStart: ties.includes('start'), tieStop: ties.includes('stop') });
          }
        }
        maxPos = Math.max(maxPos, mpos);
      }
      if (!info.ending && openEnding) info.ending = openEnding;
      if (info._close) openEnding = null;
      meas.push({ notes, chords, len: maxPos > 0 ? maxPos : beats * 4 / beatType, info, reh });
    }
    const info = meas.map(m => m.info);
    const folded = info.some(f => f.fwd || f.bwd || f.ending || f.ds || f.dc || f.segno || f.coda || f.tocoda);
    const order = folded ? Form.playbackOrder(info) : meas.map((_, i) => [i, 1]);
    const notes = [], chords = [], measureStarts = [], sections = []; let pos = 0, openTie = false;
    for (const [mi, pass] of order) {
      const m = meas[mi]; measureStarts.push(pos);
      if (m.reh) sections.push({ q4: pos, label: m.reh, measure: mi + 1 });
      for (const n of m.notes) {
        const keys = Object.keys(n.lys);
        let ly = n.lys[String(pass)];
        // Only a lone first verse is shared across repeats. Later verses may start on a rest in verse one.
        if (ly == null) ly = keys.length === 1 && keys[0] === '1' ? n.lys['1'] : '';
        // 2절 가사가 있는 음은 이음줄을 끊고 다시 부름
        const prev = notes[notes.length - 1], s0 = pos + n.q0;
        // A stop without a matching start is not evidence of a tie.
        // This also avoids joining an unrelated same-pitch attack at a repeat.
        // An explicit later-verse extender can span several attacks in verse one.
        // Keep the original attacks on all other passes and across jumps.
        const heldVerse = pass > 1 && n.lys[String(pass)] === '' && !!n.lys['1'] &&
          prev?.pass === pass && !!prev.lyric && (prev.measure === mi+1 || prev.measure === mi);
        if (((openTie && n.tieStop) || heldVerse) && !ly && prev && prev.pitch === n.pitch && Math.abs(prev.q1 - s0) < 1e-6) {
          prev.q1 = pos + n.q1; openTie = n.tieStart; continue;
        }
        notes.push({ q0: s0, q1: pos + n.q1, pitch: n.pitch, lyric: ly || '', measure: mi + 1, pass });
        openTie = n.tieStart;
      }
      for (const c of m.chords) chords.push({ ...c, q4: pos + c.q4 });
      pos += m.len;
    }
    return { title, fifths, mode, meter: beats, beatType, bpm: bpm || 90, notes, chords, lengthQ: pos, measureStarts, sections, unroll: { order: order.map(([i, p]) => [i + 1, p]), folded, printedBars: meas.length } };
  }

  function parseMIDI(buf, options = {}) {
    const d = new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength); let p = 0;
    const invalid=msg=>{throw new Error('MIDI 파일 오류: '+msg);};
    const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); return s; };
    if(d.byteLength<14||d.byteLength>20000000||str(4)!=='MThd')invalid('헤더 또는 파일 크기');
    const hlen=d.getUint32(4),format=d.getUint16(8),ntr=d.getUint16(10),tpq=d.getUint16(12);
    if(hlen<6||8+hlen>d.byteLength||format>1||!ntr||ntr>256||(format===0&&ntr!==1)||!tpq||(tpq&0x8000))invalid('지원하지 않는 MIDI 헤더/시간 형식');
    p=8+hlen;
    const tracks=[];let tempo=500000,tempoFound=false,beats=4,beatType=4,fifths=0,mode='major',title='',totalNotes=0;
    const decode = bytes => { const u = new Uint8Array(bytes); try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { try { return new TextDecoder('euc-kr').decode(u); } catch { return ''; } } };
    for (let t=0;t<ntr;t++){
      if(p+8>d.byteLength||str(4)!=='MTrk')invalid('트랙 헤더');
      const len=d.getUint32(p+4);let q=p+8;const end=q+len;p=end;
      if(end>d.byteLength)invalid('잘린 트랙');
      let tick=0,run=0;const on=new Map(),notes=[],lyr=[],texts=[];let name='',instrument='',prog=0,chn=0;
      const byte=()=>{if(q>=end)invalid('잘린 이벤트');return d.getUint8(q++);};
      const dataByte=()=>{const x=byte();if(x&0x80)invalid('잘못된 채널 이벤트');return x;};
      const rv=()=>{let v=0;for(let i=0;i<4;i++){const x=byte();v=(v<<7)|(x&127);if(!(x&128))return v;}invalid('가변 길이 값이 너무 큼');};
      while(q<end){
        tick+=rv();if(q>=end)invalid('이벤트 상태 없음');
        let st=d.getUint8(q);if(st&128)q++;else{if(!run)invalid('누락된 러닝 상태');st=run;}
        if(st===0xff){
          run=0;const ty=byte(),l=rv();if(l>end-q)invalid('잘린 메타 이벤트');
          const bytes=new Uint8Array(d.buffer,d.byteOffset+q,l);q+=l;
          if(ty===0x2f){if(l!==0)invalid('잘못된 트랙 종료');break;}
          if(ty===0x51&&t<=1&&!tempoFound){
            if(l!==3)invalid('잘못된 템포');tempo=(bytes[0]<<16)|(bytes[1]<<8)|bytes[2];if(!tempo)invalid('템포 0');tempoFound=true;
          }else if(ty===0x58){if(l<2||!bytes[0]||bytes[0]>32||bytes[1]>5)invalid('잘못된 박자');beats=bytes[0];beatType=2**bytes[1];}
          else if(ty===0x59){if(l!==2)invalid('잘못된 조표');const k=bytes[0]>127?bytes[0]-256:bytes[0];if(k<-7||k>7||bytes[1]>1)invalid('조표 범위');fifths=k;mode=bytes[1]?'minor':'major';}
          else if(ty===0x04)instrument=decode(bytes).trim().slice(0,100);
          else if(ty===0x03){name=decode(bytes).slice(0,500);if(t===0)title=name;}
          else if(ty===0x01 && name==='코드') { if(texts.length>=100000)invalid('코드가 너무 많음');texts.push({tick,s:decode(bytes).slice(0,100)}); }
          else if(ty===0x05||(ty===0x01&&/[\uAC00-\uD7A3]/.test(decode(bytes)))){const s=decode(bytes).replace(/[\r\n\/\\]/g,'').trim().slice(0,1000);if(s){if(lyr.length>=100000)invalid('가사가 너무 많음');lyr.push({tick,s});}}
        }else if(st===0xf0||st===0xf7){
          run=0;const l=rv();if(l>end-q)invalid('잘린 SysEx 이벤트');q+=l;
        }else{
          if(st<0x80||st>=0xf0)invalid('지원하지 않는 상태');
          run=st;const type=st&0xf0,c=st&15;chn=c;
          const a=dataByte(),b=(type===0xc0||type===0xd0)?0:dataByte(),k=c*128+a;
          if(type===0xc0)prog=a;
          if(type===0x90&&b>0){const list=on.get(k)||[];if(list.length>=128)invalid('겹친 노트온이 너무 많음');list.push(tick);on.set(k,list);}
          else if(type===0x80||(type===0x90&&b===0)){const list=on.get(k);if(list?.length){const start=list.shift();if(!list.length)on.delete(k);if(tick>start){if(++totalNotes>100000)invalid('음표가 너무 많음');notes.push({t0:start,t1:tick,pitch:a,ch:c});}}}
        }
      }
      tracks.push({name,instrument,notes,lyr,texts,endTick:tick,prog,ch:chn});
    }
    // melody: track with lyrics, else highest-mean monophonic non-drum track
    // The workshop's own score export names both tracks, so even an
    // instrumental or low-register melody cannot be mistaken for the chords.
    const ownChords = tracks.find(t=>t.name==='코드');
    const ownMelody = ownChords && tracks.find(t=>t.name==='멜로디' && t.notes.length);
    // Stem exports assign GM program 54 to vocals even when the user named the file differently.
    const stemExport = format===1 && tracks[0].name==='Stem MIDI' && !tracks[0].notes.length;
    const stemVoice = stemExport && tracks.find(t=>t.prog===54 && t.notes.some(n=>n.ch!==9));
    let mel = ownMelody || stemVoice || tracks.find(t => t.name === 'Melody - Original' && t.notes.length) || tracks.find(t => t.lyr.length && t.notes.some(n=>n.ch!==9)) || tracks.filter(t => t.notes.some(n=>n.ch!==9)).sort((a, b) => avg(b) - avg(a))[0];
    function avg(t) { return t.notes.reduce((s, n) => s + n.pitch, 0) / t.notes.length; }
    const automatic=mel;
    if(options.trackIndex!=null){
      const i=options.trackIndex;
      if(!Number.isInteger(i)||!tracks[i]?.notes.some(n=>n.ch!==9))invalid('선율 트랙을 선택하세요.');
      mel=tracks[i];
    }
    if (!mel && totalNotes && tracks.every(t=>t.notes.every(n=>n.ch===9)))
      throw new Error('드럼 전용 MIDI입니다. 주선율 악보에는 보컬이나 선율 악기가 포함된 MIDI를 선택하세요.');
    if (!mel) throw new Error('음표 없음');
    if(!mel.notes.some(n=>n.ch!==9))invalid('선율 음표가 없습니다.');
    let lyrTrack = mel.lyr.length ? mel : tracks.find(t => t.lyr.length && (mel===automatic || !t.notes.length));
    const ns = mel.notes.filter(n=>n.ch!==9).sort((a, b) => a.t0 - b.t0 || b.pitch - a.pitch).filter((n, i, A) => i === 0 || n.t0 !== A[i - 1].t0);
    const notes = ns.map(n => ({ q0: n.t0 / tpq, q1: n.t1 / tpq, pitch: n.pitch, lyric: '' }));
    if(lyrTrack)for(const l of lyrTrack.lyr){
      const target=l.tick/tpq;let lo=0,hi=notes.length;
      while(lo<hi){const mid=(lo+hi)>>1;if(notes[mid].q0<=target-.05)lo=mid+1;else hi=mid;}
      if(lo<notes.length&&Math.abs(notes[lo].q0-target)<.05&&!notes[lo].lyric)notes[lo].lyric=l.s;
    }
    const lengthQ = Math.max(notes.reduce((m,n)=>Math.max(m,n.q1),0), stemExport ? Math.max(...tracks.map(t=>t.endTick))/tpq : ownMelody ? Math.max(ownMelody.endTick,tracks[0].endTick)/tpq : 0);
    const chords = [];
    if (ownMelody) for (const {tick,s} of ownChords.texts) {
      const m = /^([A-G])([#b]?)(.*)$/.exec(s);
      if (!m || !Object.hasOwn(QUALITIES,m[3]) || tick/tpq >= lengthQ) continue;
      chords.push({q4:tick/tpq,root:(STEP_PC[STEPS.indexOf(m[1])]+(m[2]==='#'?1:m[2]==='b'?-1:0)+12)%12,q:m[3]});
    }
    const result = { title, fifths, mode, meter: beats, beatType, bpm: 60000000 / tempo, notes, chords, lengthQ };
    if(options.listTracks){
      result.melodyChoices=tracks.map((t,index)=>{
        const pitched=t.notes.filter(n=>n.ch!==9);
        const display=t.instrument&&!t.name.toLowerCase().includes(t.instrument.toLowerCase())?
          [t.instrument,t.name].filter(Boolean).join(' · '):t.name;
        return {index,name:t.name,display,channel:pitched[0]?.ch+1,count:pitched.length,selected:t===mel};
      }).filter(t=>t.count);
    }
    if(stemExport){
      result.midiTracks=tracks.slice(1).map(t=>({
        name:t.name,instrument:t.instrument,program:t.prog,channel:t.notes.length?t.notes[0].ch+1:null,
        noteCount:t.notes.length,melody:t===mel
      }));
    }
    return result;
  }

  // Use MusicXML's actual measure boundaries (including pickup/short measures).
  function arrangementBarStarts(sc) {
    const barQ = Number(sc.meter ?? 4) * 4 / Number(sc.beatType ?? 4);
    const len = Number(sc.lengthQ);
    if (!Number.isFinite(barQ) || barQ <= 0 || !Number.isFinite(len) || len <= 0) return [];
    const ms = sc.measureStarts;
    if (Array.isArray(ms) && ms.length && ms[0] === 0 && ms.every((q, i) => Number.isFinite(q) && q >= 0 && q < len && (!i || q > ms[i - 1]))) return ms.slice();
    return Array.from({ length: Math.ceil(len / barQ) }, (_, i) => i * barQ);
  }

  // Staff preview for a parsed MIDI: retain the real measure boundaries,
  // including a partial final measure, and use sound ties for bar crossings.
  // This is a read-only representation; the original performance is unchanged.
  function toPreviewXML(sc, title) {
    const div = 480, meter = sc.meter || 4, beatType = sc.beatType || 4, fifths = sc.fifths || 0;
    const len = Number(sc.lengthQ);
    if (!Number.isFinite(len) || len <= 0 || len / (meter * 4 / beatType) > 10000)
      throw new Error('악보 길이 또는 마디 정보가 올바르지 않아요.');
    const ms = arrangementBarStarts(sc);
    const tick = q => Math.round(q * div);
    const types = [[1920,'whole',0],[1440,'half',1],[960,'half',0],[720,'quarter',1],[480,'quarter',0],
      [360,'eighth',1],[240,'eighth',0],[180,'16th',1],[120,'16th',0],[90,'32nd',1],[60,'32nd',0],[30,'64th',0]];
    const typeXML = d => {
      const t = types.find(v=>v[0]===d);
      if (t) return '<type>'+t[1]+'</type>'+(t[2]?'<dot/>':'');
      const trip = types.find(v=>!v[2]&&v[0]*2===d*3);
      return trip ? '<type>'+trip[1]+'</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : '';
    };
    const split = d => {
      if (typeXML(d) || d % 120 !== 0) return [d];
      const out=[]; while(d>0){const v=types.find(t=>t[0]<=d && t[0]%120===0)[0];out.push(v);d-=v;}return out;
    };
    const limit=tick(len);
    const ns=(sc.notes||[]).filter(n=>Number.isFinite(n.q0)&&Number.isFinite(n.q1)&&n.q1>n.q0&&Number.isInteger(n.pitch)&&n.pitch>=0&&n.pitch<=127)
      .map(n=>({...n,a:Math.max(0,tick(n.q0)),b:Math.min(limit,tick(n.q1))})).sort((a,b)=>a.a-b.a||b.pitch-a.pitch)
      .filter((n,i,A)=>n.b>n.a&&(!i||n.a!==A[i-1].a));
    for(let i=0;i+1<ns.length;i++)ns[i].b=Math.min(ns[i].b,ns[i+1].a);
    const cs=(sc.chords||[]).filter(c=>Number.isFinite(c.q4)&&c.q4>=0&&c.q4<len&&Number.isInteger(c.root)&&c.root>=0&&c.root<12&&Object.hasOwn(KIND,c.q)).sort((a,b)=>a.q4-b.q4);
    let x='<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>'+esc(title||sc.title||'악보')+'</work-title></work><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list><part id="P1">';
    const rest=(d,whole=false)=>whole?'<note><rest measure="yes"/><duration>'+d+'</duration></note>':split(d).map(v=>'<note><rest/><duration>'+v+'</duration>'+typeXML(v)+'</note>').join('');
    let ni=0,ci=0;
    ms.forEach((q,i)=>{
      const a=tick(q),b=tick(ms[i+1]??len);
      if(b<=a)return;
      x+='<measure number="'+(i+1)+'">';
      if(i===0)x+='<attributes><divisions>'+div+'</divisions><key><fifths>'+fifths+'</fifths><mode>'+(sc.mode==='minor'?'minor':'major')+'</mode></key><time><beats>'+meter+'</beats><beat-type>'+beatType+'</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><sound tempo="'+Math.round(sc.bpm||120)+'"/>';
      while(ci<cs.length&&tick(cs[ci].q4)<b){
        const c=cs[ci++],off=Math.max(0,tick(c.q4)-a),sp=spell(60+c.root,fifths);
        x+='<harmony><root><root-step>'+sp.step+'</root-step>'+(sp.alter?'<root-alter>'+sp.alter+'</root-alter>':'')+'</root><kind text="'+c.q+'">'+KIND[c.q]+'</kind>'+
          (c.q==='add9'?'<degree print-object="no"><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree>':'')+(off?'<offset>'+off+'</offset>':'')+'</harmony>';
      }
      while(ni<ns.length&&ns[ni].b<=a)ni++;
      let cur=a;
      for(let j=ni;j<ns.length&&ns[j].a<b;j++){
        const n=ns[j],start=Math.max(a,n.a,cur),end=Math.min(b,n.b);
        if(end<=start)continue;
        if(start>cur)x+=rest(start-cur);
        const ds=split(end-start),sp=spell(n.pitch,fifths);
        ds.forEach((d,k)=>{
          const stop=start>n.a||k>0,begin=end<n.b||k<ds.length-1;
          x+='<note><pitch><step>'+sp.step+'</step>'+(sp.alter?'<alter>'+sp.alter+'</alter>':'')+'<octave>'+sp.octave+'</octave></pitch><duration>'+d+'</duration>'+
            (stop?'<tie type="stop"/>':'')+(begin?'<tie type="start"/>':'')+typeXML(d)+
            (stop||begin?'<notations>'+(stop?'<tied type="stop"/>':'')+(begin?'<tied type="start"/>':'')+'</notations>':'')+
            (!stop&&n.lyric?'<lyric><text>'+esc(n.lyric)+'</text></lyric>':'')+'</note>';
        });
        cur=end;
      }
      if(cur<b)x+=rest(b-cur,cur===a);
      x+='</measure>';
    });
    return x+'</part></score-partwise>';
  }

  // chords from melody when the score has none: best diatonic triad per bar
  function chordsFromMelody(sc) {
    const minor = sc.mode === 'minor';
    const major = ((Number(sc.fifths || 0)*7)%12+12)%12;
    const tonic = (major + (minor ? 9 : 0))%12;
    const degrees = minor ? [[0,'m'],[5,'m'],[7,'m'],[7,'7'],[3,''],[8,''],[10,'']] : [[0,''],[5,''],[7,''],[9,'m'],[2,'m'],[4,'m'],[7,'7']];
    const cands = degrees.map(([r,q])=>({root:(tonic+r)%12,q}));
    const out = [], starts = arrangementBarStarts(sc);
    for (let b = 0; b < starts.length; b++) {
      const a = starts[b], e = starts[b + 1] ?? sc.lengthQ, w = new Float32Array(12);
      for (const n of sc.notes) { const o = Math.min(e, n.q1) - Math.max(a, n.q0); if (o > 0) w[n.pitch % 12] += o * (n.q0 >= a && (n.q0 - a) % 1 === 0 ? 1.5 : 1); }
      let best = out.length ? out[out.length - 1] : cands[0], bs = -1;
      for (const c of cands) { const iv = c.q === '7' ? [0, 4, 7, 10] : c.q === 'm' ? [0, 3, 7] : [0, 4, 7]; let s = 0; for (const x of iv) s += w[(c.root + x) % 12]; s -= 0.1 * w.reduce((p, v) => p + v, 0) * (c.q === '7' ? 1 : 0); if (out.length && out[out.length - 1].root === c.root && out[out.length - 1].q === c.q) s += 0.05; if (s > bs) { bs = s; best = c; } }
      out.push({ q4: a, root: best.root, q: best.q });
    }
    return out;
  }

  return { chordIntervals, chordQuality, lyricTokens, lyricsFromScore, toSyllables, splitForSyllables, alignSyllables, fixOctaves, snapToKey, quantize, toMusicXML, toMIDI, toPerformanceMIDI, toStemMIDI, toArrangementMIDI, arrangementFifths, parseMusicXML, parseMIDI, toPreviewXML, chordsFromMelody, arrangementBarStarts, spell, pieces, restPieces, beamMarks, engravePrep, lastEngrave };
})();


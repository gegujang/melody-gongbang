/* 멜로디공방 2.3단계 — (1) MusicXML(capella·MuseScore 등) 악보를 기준으로 악보 만들기
   (2) 반복 구간 정리: 데스크톱 앱 v1.7.4 (protrans_sheet.py) 방식을 그대로 옮김
       - 구간 태그로 반복 후보 찾기, 마디가 똑같으면 ‖: :‖ (1·2번 괄호) 또는 D.S. al Coda / al Fine
       - 채보가 조금 다른 2절(같은 음·반 박 이내로 셈, 구간별 60%·블록 65%, 가사 줄당 음절 차 ≤3)은 1절 음표로 통일해 접음
       - 녹음에 없는 반복 구간(예: 2번째 Pre-Chorus)은 선율로 확인해 건너뜀, 1절에만 있는 구간은 반복 안 「1.」 괄호
   단위: u = 16분음표 (1마디 = 박자×4). 음표 {u0,u1,pm,ly,ly2,sec,lin,inst} */
'use strict';
const Sheet = (() => {
  const UNIT = /[A-Za-z][A-Za-z']*|[\uAC00-\uD7A3]/g;
  const unitsOf = s => String(s || '').match(UNIT) || [];
  const MEL2 = '\u2027';           // 2절에는 새 글자 없이 앞 글자를 늘이는 음표 표시
  const RES = 1;                   // 16분음표 단위
  const pct = x => Math.round(x * 100) + '%';
  const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const LY_SKIP = new Set(['', '-', '_', '—', '–', '~']);
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
  const cp = e => ({ ...e });

  // =============================================================== MusicXML 읽기
  const kids = (el, tag) => [...el.children].filter(c => c.tagName === tag);
  const txt = (el, sel) => { const x = el.querySelector(sel); return x ? x.textContent.trim() : null; };
  function midiOf(e) { const p = e.querySelector('pitch'); return 12 * (+txt(p, 'octave') + 1) + STEP_PC[txt(p, 'step')] + Math.round(+(txt(p, 'alter') || 0)); }
  function lyricsOf(e) { // {1: 글자, 2: 글자 또는 MEL2(늘임만)}
    const out = {};
    for (const ly of kids(e, 'lyric')) {
      const num = (ly.getAttribute('number') || '').trim() || '1';
      if (!/^\d+$/.test(num) || !Number.isSafeInteger(+num) || +num < 1) continue;
      const k = String(+num);
      if (k in out) continue;
      const t = kids(ly, 'text').map(x => x.textContent).join('').trim().normalize('NFC');
      if (LY_SKIP.has(t)) { if (k !== '1' && ly.querySelector('extend')) out[k] = MEL2; continue; }
      out[k] = t;
    }
    return out;
  }
  function qualOf(kindText, kindAttr) {
    const q = Score.chordQuality(kindText, kindAttr);
    return q || ((kindAttr ?? '').trim() && !['major','none'].includes(kindText) ? (kindAttr ?? '').trim() : '');
  }
  function readXML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('MusicXML 해석 실패 — 파일이 깨졌거나 MusicXML 파일이 아니에요');
    const root = doc.documentElement;
    if (root.tagName === 'score-timewise') throw new Error('이 MusicXML(timewise 형식)은 아직 못 읽어요. MuseScore에서 다시 저장해 주세요.');
    if (root.tagName !== 'score-partwise') throw new Error('MusicXML 악보가 아니에요');
    const okT = t => { t = (t || '').replace(/\s+/g, ' ').trim(); return t && !['#', 'Score', 'score', 'Title', 'Untitled', 'Composer'].includes(t) && !/^[^\p{L}]+$/u.test(t) ? t : ''; };
    let title = okT(txt(root, 'work > work-title')) || okT(txt(root, 'movement-title'));
    if (!title) {
      const cw = [...doc.querySelectorAll('credit')].flatMap(c => [...c.querySelectorAll('credit-words')].map(w => ({ type: txt(c, 'credit-type') || '', t: okT(w.textContent), fs: +(w.getAttribute('font-size') || 0), j: w.getAttribute('justify') || w.getAttribute('halign') || '' }))).filter(x => x.t);
      const tt = cw.filter(x => x.type === 'title');
      title = (tt[0] || cw.filter(x => !x.type && x.j === 'center').sort((a, b) => b.fs - a.fs)[0] || {}).t || '';
    }
    const composer = [...doc.querySelectorAll('identification > creator')].map(c => okT(c.textContent)).filter(Boolean).join(' · ');
    const partEls = {}; for (const p of kids(root, 'part')) partEls[p.getAttribute('id')] = p;
    const parts = [...doc.querySelectorAll('part-list > score-part')].map(sp => ({ id: sp.getAttribute('id'), name: (txt(sp, 'part-name') || '').trim() })).filter(p => partEls[p.id]);
    if (!parts.length) for (const id of Object.keys(partEls)) parts.push({ id, name: '' });
    return { parts, partEls, title, composer };
  }
  /** 한 파트 → 마디별 음표(첫 성부·첫 줄의 맨 위 음) · 코드 · 되돌이표 정보 */
  function readPart(partEl) {
    let div = 1, beats = 4, beatType = 4, fifths = null, mode = null, tempo = null, openEnding = null;
    const meas = [];
    for (const m of kids(partEl, 'measure')) {
      let cur = 0, mx = 0, last = null, reh = '';
      const notes = [], harm = [], info = { fwd: false, bwd: false, times: 2, ending: null };
      for (const e of m.children) {
        const t = e.tagName;
        if (t === 'attributes') {
          const d = txt(e, 'divisions'); if (d) div = +d;
          const b = txt(e, 'time > beats'), bt = txt(e, 'time > beat-type'); if (b) beats = parseInt(b) || 4; if (bt) beatType = +bt || 4;
          const f = txt(e, 'key > fifths'); if (f != null && fifths == null) fifths = +f;
          const mo = txt(e, 'key > mode'); if (mo && mode == null) mode = mo.toLowerCase();
        } else if (t === 'direction' || t === 'sound') {
          const s = t === 'sound' ? e : e.querySelector('sound');
          if (tempo == null && s && +s.getAttribute('tempo')) tempo = +s.getAttribute('tempo');
          if (t === 'direction') { const pm = txt(e, 'metronome > per-minute'); if (tempo == null && pm && +pm) tempo = +pm; }
          let hasSnd = false;
          if (s) for (const k of ['segno', 'coda', 'tocoda', 'dalsegno', 'dacapo', 'fine']) if (s.getAttribute(k)) { hasSnd = true; info[k === 'dalsegno' ? 'ds' : k === 'dacapo' ? 'dc' : k] = true; }
          if (t === 'direction') {
            const w = [...e.querySelectorAll('words')].map(x => x.textContent).join(' ').trim();
            const rh = e.querySelector('rehearsal'); if (rh) reh = rh.textContent.trim();
            if (!hasSnd) {
              if (/\bD\.?\s?S\.?|dal\s+segno/i.test(w)) info.ds = true;
              else if (/\bD\.?\s?C\.?|da\s+capo/i.test(w)) info.dc = true;
              else if (/to\s+coda/i.test(w)) info.tocoda = true;
              else if (/^\s*fine\s*$/i.test(w)) info.fine = true;
              else if (e.querySelector('segno')) info.segno = true;
              else if (e.querySelector('coda') || /^\s*coda\s*$/i.test(w)) info.coda = true;
            }
          }
        } else if (t === 'barline') {
          const r = e.querySelector('repeat');
          if (r) { if (r.getAttribute('direction') === 'forward') info.fwd = true; if (r.getAttribute('direction') === 'backward') { info.bwd = true; if (r.getAttribute('times')) info.times = Math.max(2, +r.getAttribute('times') || 2); } }
          const en = e.querySelector('ending');
          if (en) {
            const nums = ((en.getAttribute('number') || '1').match(/\d+/g) || ['1']).map(Number);
            if (en.getAttribute('type') === 'start') openEnding = nums;
            info.ending = openEnding || nums;
            if (/stop|discontinue/.test(en.getAttribute('type'))) info._close = true;
          }
        } else if (t === 'harmony') {
          const st = txt(e, 'root > root-step');
          if (st && st in STEP_PC) {
            const r = (STEP_PC[st] + Math.round(+(txt(e, 'root > root-alter') || 0)) + 120) % 12, k = e.querySelector('kind');
            harm.push({ q: (cur + +(txt(e, 'offset') || 0)) / div, root: r, qual: qualOf(k ? k.textContent.trim() : 'major', k ? k.getAttribute('text') : null) });
          }
        } else if (t === 'backup') cur -= +(txt(e, 'duration') || 0);
        else if (t === 'forward') { cur += +(txt(e, 'duration') || 0); mx = Math.max(mx, cur); }
        else if (t === 'note') {
          if (e.querySelector('grace')) continue;
          const d = +(txt(e, 'duration') || 0), isCh = !!e.querySelector('chord');
          const v = txt(e, 'voice'), sf = txt(e, 'staff'), other = (v != null && v !== '1') || (sf != null && sf !== '1');
          if (isCh) { if (!other && last && e.querySelector('pitch')) last.pitch = Math.max(last.pitch, midiOf(e)); continue; }
          if (other) { cur += d; mx = Math.max(mx, cur); continue; }
          const q0 = cur / div;
          if (!e.querySelector('rest') && e.querySelector('pitch')) {
            const ties = [...e.querySelectorAll('tie')].map(x => x.getAttribute('type'));
            last = { q0, q1: q0 + d / div, pitch: midiOf(e), lys: lyricsOf(e), tieStop: ties.includes('stop'), tuplet: !!e.querySelector('time-modification') };
            notes.push(last);
          } else last = null;
          cur += d; mx = Math.max(mx, cur);
        }
      }
      if (!info.ending && openEnding) info.ending = openEnding;
      if (info._close) openEnding = null;
      const nominal = beats * 4 / beatType;
      const len = m.getAttribute('implicit') === 'yes' && mx > 0 ? mx / div : nominal;
      meas.push({ number: m.getAttribute('number'), len, nominal, actual: mx / div, notes, harm, info, reh });
    }
    return { meas, fifths, mode, tempo, beats, beatType };
  }
  /** 연주 순서대로 이어 붙이기. order [[마디 번호(0부터), 회차]] → 음표(q 절대), 마디 [{q0,len,number}] , 코드, 연습기호 */
  function linearize(PR, order) {
    const notes = [], bars = [], harm = [], reh = []; let pos = 0;
    for (const [mi, pass] of order) {
      const m = PR.meas[mi]; if (!m) continue;
      bars.push({ q0: pos, len: m.len, nominal: m.nominal, actual: m.actual, number: m.number, mi, pass });
      if (m.reh) reh.push({ q: pos, label: m.reh });
      for (const n of m.notes) {
        let ly = n.lys[String(pass)];
        if (ly == null) ly = pass === 1 ? n.lys['1'] : (Object.keys(n.lys).length === 1 && n.lys['1'] ? n.lys['1'] : '');
        if (ly === MEL2) ly = '';
        const prev = notes[notes.length - 1], s0 = pos + n.q0;
        if (n.tieStop && !ly && prev && prev.pitch === n.pitch && Math.abs(prev.q1 - s0) < 1e-3) { prev.q1 = pos + n.q1; continue; }
        notes.push({ q0: s0, q1: pos + n.q1, pitch: n.pitch, ly: ly || '', tuplet: n.tuplet });
      }
      for (const h of m.harm) harm.push({ ...h, q: pos + h.q });
      pos += m.len;
    }
    notes.sort((a, b) => a.q0 - b.q0);
    const clean = [];
    for (const n of notes) { const l = clean[clean.length - 1]; if (l && n.q0 < l.q1 - 1e-3) { if (n.q0 <= l.q0 + 1e-3) continue; l.q1 = n.q0; } clean.push(n); }
    return { notes: clean, bars, harm, reh };
  }
  /** 파트 목록 + 자동으로 고른 노래 파트 (이름에 vocal·voice·보컬·노래·sing, 없으면 음표가 있는 첫 파트) */
  function partsOf(text) {
    const X = readXML(text), R = {};
    for (const p of X.parts) R[p.id] = readPart(X.partEls[p.id]);
    const has = id => R[id] && R[id].meas.some(m => m.notes.length);
    const low = X.parts.map(p => [p.id, p.name.toLowerCase()]);
    let vid = (low.find(([id, n]) => has(id) && ['vocal', 'voice', 'voc', '보컬', '노래', 'sing'].some(w => n.includes(w))) || [])[0];
    if (!vid) vid = (X.parts.find(p => has(p.id)) || X.parts[0] || {}).id;
    return { X, R, vid, parts: X.parts.map(p => ({ ...p, notes: R[p.id].meas.reduce((s, m) => s + m.notes.length, 0), lyrics: R[p.id].meas.reduce((s, m) => s + m.notes.filter(n => n.lys['1']).length, 0) })) };
  }

  // =============================================================== 구절 · 가사 배치 (v1.7.4 place_lyrics)
  function phrasesU(ev, gap = 4 * RES, bySrc = true) {
    const ph = []; let cur = [];
    for (const e of ev) {
      if (cur.length && (e.u0 - cur[cur.length - 1].u1 >= gap || (bySrc && !!e.inst !== !!cur[cur.length - 1].inst))) { ph.push(cur); cur = []; }
      cur.push(e);
    }
    if (cur.length) ph.push(cur);
    return ph;
  }
  function fillInstr(voc, ins, totalU, minGap) {
    const gaps = []; let t = 0;
    for (const e of voc) { if (e.u0 - t >= minGap) gaps.push([t, e.u0]); t = Math.max(t, e.u1); }
    if (totalU - t >= minGap) gaps.push([t, totalU]);
    const add = [];
    for (const [a, b] of gaps) for (const c of ins) if (a <= c.u0 && c.u0 < b) { const c2 = { ...c, u1: Math.min(c.u1, b), inst: true }; delete c2.ly; delete c2.ly2; if (c2.u1 - c2.u0 >= RES) add.push(c2); }
    return add;
  }
  function octaveInstr(add, voc) {
    if (!add.length || !voc.length) return;
    const tgt = median(voc.map(e => e.pm)) + 2;
    for (const p of phrasesU(add, 8, false)) { const k = Math.round((tgt - median(p.map(e => e.pm))) / 12); for (const e of p) e.pm += 12 * k; }
  }
  const W_MEL = 0.35, W_SHORT = 1.6, W_TRUNC = 0.5, W_SKIP_INTRO = 0.02, W_LINE_SKIP = 4.0, LEAP = 7;
  const W_MIDSTART = 2.0, W_MIDEND = 1.6, W_WEAK = 0.3, W_INNER = 0.6, W_SKIP_MID = 0.9, W_SKIP_EDGE = 0.05, W_SKIP_START = 0.6, TRUNC_JOIN = 4;
  /** 줄의 음절을 음표에 붙임 (음표 길이·높이는 그대로). 음표가 남으면 늘임(멜리스마), 모자라면 마지막 음표에 남은 음절을 붙임. syl: [{u,si,first,li}] */
  function melismaFit(notes, syl, trunc = false, split = true) {
    notes = notes.map(cp);
    if (split && syl.length > notes.length) {
      // Allocate extra attacks to the longest remaining subdivisions.
      const parts = notes.map(() => 1);
      for (let left = syl.length - notes.length; left > 0; left--) {
        let best = -1, width = 0;
        notes.forEach((x,i) => {
          const len = x.u1-x.u0;
          if (x.inst || x.tiePrev || x.tieNext || len < (parts[i]+1)*RES) return;
          if (len/parts[i] > width) { best=i; width=len/parts[i]; }
        });
        if (best < 0) break;
        parts[best]++;
      }
      notes = notes.flatMap((x,i) => {
        const count=parts[i], at=j=>x.u0+Math.round((x.u1-x.u0)*j/count);
        return count===1 ? [x] : Array.from({length:count}, (_,j) =>
          ({...x,u0:at(j),u1:at(j+1),preserveAttack:true}));
      });
    }
    const k = notes.length, n = syl.length;
    if (!k || !n) return [notes, 0];
    if (n >= k) {
      notes.forEach((x, i) => x.ly = syl[i]);
      if (trunc && n - k > TRUNC_JOIN) return [notes, k];
      if (n > k) { const t0 = notes[k - 1].ly; notes[k - 1].ly = { ...t0, u: t0.u + syl.slice(k).map(t => t.u).join('') }; }
      return [notes, n];
    }
    const extra = k - n, cand = [];
    for (let j = 1; j < k; j++) cand.push(j);
    const key = j => [-(j === k - 1 ? 1 : 0), notes[j].u1 - notes[j].u0, -(Math.abs(notes[j].pm - notes[j - 1].pm) <= 2 ? 1 : 0), j];
    cand.sort((a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; });
    const mel = new Set(cand.slice(0, extra));
    let it = 0;
    notes.forEach((x, j) => { if (!mel.has(j)) x.ly = syl[it++]; });
    return [notes, n];
  }
  /** 음표 단위 DP: 가사 한 줄 = 이어진 음표 k개 (k ≈ 음절 수). 줄 시작·끝은 쉼표·긴 음·큰 도약을 좋아함 */
  function applyLyrics3(ev, lines, start = 0, intro = false, atEnd = true) {
    const N = ev.length, L = lines.length;
    if (!N || !L) return [ev, 0];
    const gapB = [99 * RES]; for (let i = 1; i < N; i++) gapB.push(ev[i].u0 - ev[i - 1].u1);
    const held = ev.map(e => e.u1 - e.u0 >= 6 * RES), leap = ev.map((e, i) => i > 0 && Math.abs(e.pm - ev[i - 1].pm) >= LEAP);
    const bstart = i => { const g = gapB[i]; if (g >= 4 * RES) return 0; return (g >= 2 * RES || (i > 0 && held[i - 1]) || leap[i]) ? W_WEAK : W_MIDSTART; };
    const bend = i => { const g = i + 1 < N ? gapB[i + 1] : 99 * RES; if (g >= 4 * RES) return 0; return (g >= 2 * RES || held[i] || (i + 1 < N && leap[i + 1])) ? W_WEAK : W_MIDEND; };
    const strong = [0]; for (let i = 0; i < N; i++) strong.push(strong[i] + (gapB[i] >= 4 * RES ? 1 : 0));
    const W = L + 1, INF = 1e18, D = new Float64Array((N + 1) * W).fill(INF), B = new Int32Array((N + 1) * W * 3);
    D[0] = 0;
    const setB = (ii, jj, i, j, k) => { const o = (ii * W + jj) * 3; B[o] = i; B[o + 1] = j; B[o + 2] = k; };
    for (let i = 0; i <= N; i++) for (let j = 0; j <= L; j++) {
      const v = D[i * W + j]; if (v >= INF) continue;
      if (i < N) {
        const c = j === L ? W_SKIP_EDGE : (j === 0 ? ((intro || i < start) ? W_SKIP_INTRO : W_SKIP_START) : W_SKIP_MID);
        if (v + c < D[(i + 1) * W + j]) { D[(i + 1) * W + j] = v + c; setB(i + 1, j, i, j, 0); }
      }
      if (j < L) {
        const sN = lines[j].length, cs = W_LINE_SKIP + sN * 0.6;
        if (v + cs < D[i * W + j + 1]) { D[i * W + j + 1] = v + cs; setB(i, j + 1, i, j, -1); }
        if (i < start) continue;
        const kmax = Math.min(N - i, 2 * sN + 4), bs = i < N ? bstart(i) : 0, kmin = Math.max(1, Math.floor(sN / 2));
        let ks = []; for (let k = kmin; k <= kmax; k++) ks.push(k);
        if (N - i > 0 && N - i < kmin) ks = [N - i];
        for (const k of ks) {
          const e = i + k - 1;
          let cnt;
          if (k >= sN) cnt = W_MEL * (k - sN);
          else if (i + k === N && atEnd) cnt = W_TRUNC * (sN - k);
          else cnt = W_SHORT * (sN - k);
          const c = cnt + bs + bend(e) + W_INNER * (strong[e + 1] - strong[i + 1]);
          if (v + c < D[(i + k) * W + j + 1]) { D[(i + k) * W + j + 1] = v + c; setB(i + k, j + 1, i, j, k); }
        }
      }
    }
    let i = N, j = L; const steps = [];
    while (i !== 0 || j !== 0) { const o = (i * W + j) * 3, pi = B[o], pj = B[o + 1], k = B[o + 2]; steps.push([pi, pj, k]); i = pi; j = pj; }
    const out = []; let used = 0;
    for (const [pi, pj, k] of steps.reverse()) {
      if (k === 0) { out.push(ev[pi]); continue; }
      if (k === -1) continue;
      const [ns, n] = melismaFit(ev.slice(pi, pi + k), lines[pj], atEnd && pi + k === N && k < lines[pj].length);
      out.push(...ns); used += n;
    }
    return [out, used];
  }
  function vocalEntry(voc, entryU) { if (entryU == null) return 0; for (let i = 0; i < voc.length; i++) if (voc[i].u0 >= entryU - 2 * RES) return i; return voc.length; }
  /** 한두 음짜리 외톨이(앞뒤로 한 마디 이상 쉼) — 악기 소리가 새어 든 것. 가사를 붙이지 않음 */
  function stray(grp, barU) {
    const out = new Set(); let i = 0; const n = grp.length;
    while (i < n) {
      let j = i;
      while (j + 1 < n && grp[j + 1].u0 - grp[j].u1 < 2 * RES && j + 1 - i < 3) j++;
      const before = grp[i].u0 - (i ? grp[i - 1].u1 : -1e9), after = (j + 1 < n ? grp[j + 1].u0 : 1e9) - grp[j].u1;
      if (j - i < 2 && grp[j].u1 - grp[i].u0 <= 4 * RES && before >= barU && after >= barU) for (let k = i; k <= j; k++) out.add(grp[k]);
      i = j + 1;
    }
    return out;
  }
  function placeGroup(grp, secs, run, intro, barU, skip, atEnd, inst) {
    const lines = [], owner = [];
    for (const si of run) { if (skip && skip.has(si)) continue; secs[si].lines.forEach((l, li) => { lines.push(l); owner.push([si, li]); }); }
    if (!grp.length) return [[], 0];
    if (!lines.length) return [grp.map(cp), 0];
    let st = !atEnd ? stray(grp, barU) : new Set();
    if (!st.size && atEnd && inst && inst.length) {
      const s0 = stray(grp, barU); st = new Set();
      for (const e of s0) if (inst.some(c => c.u0 < e.u1 + barU && c.u1 > e.u0 - barU)) st.add(e);
    }
    const sing = grp.filter(e => !st.has(e)).map(cp);
    const tagged = lines.map((l, q) => l.map((u, k) => ({ u, si: owner[q][0], first: owner[q][1] === 0 && k === 0, li: owner[q][1] })));
    let [evg, n] = applyLyrics3(sing, tagged, 0, intro, atEnd);
    evg = evg.concat(grp.filter(e => st.has(e)).map(cp));
    for (const e of evg) if (e.ly && typeof e.ly === 'object') { const L = e.ly; e.ly = L.u; e.sec = L.si; e.lin = L.si + ':' + L.li; }
    return [evg.sort((a, b) => a.u0 - b.u0), n];
  }
  function barIndex(barsU, u) {
    if (u < barsU[0][0]) return 0;
    let lo = 0, hi = barsU.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (barsU[m][0] <= u) lo = m; else hi = m - 1; }
    return lo;
  }
  function barOf(barsU, u) { const k = barIndex(barsU, u), [a, l] = barsU[k]; return (u - a) > l * 0.5 && k + 1 < barsU.length ? k + 1 : k; }
  const MELO_TOL = 2, MELO_MIN = 0.6;
  /** 너그러운 선율 비교: 같은 음이 8분음표 안 차이로 다시 나오는 비율 (블록 전체, 일대일) → [점수, 음 수1, 음 수2, 마디별] */
  function meloBlock(ev, barsU, b1, b2, n) {
    if (n <= 0 || b1 + n > barsU.length || b2 + n > barsU.length) return [0, 0, 0, []];
    const ons = b => { const a0 = barsU[b][0], a1 = barsU[b + n - 1][0] + barsU[b + n - 1][1]; return ev.filter(e => a0 <= e.u0 && e.u0 < a1 && !e.inst).map(e => [e.u0 - a0, e.pm, barIndex(barsU, e.u0) - b]); };
    const A = ons(b1), Bv = ons(b2), tol = MELO_TOL * 2 * RES, used = new Set();
    const hit = Array(n).fill(0), c1 = Array(n).fill(0), c2 = Array(n).fill(0);
    for (const x of Bv) c2[x[2]]++;
    let m = 0;
    for (const [u, p, k] of A) {
      c1[k]++;
      let best = null;
      for (let q = 0; q < Bv.length; q++) { if (used.has(q)) continue; const [v, pp] = Bv[q]; const d = Math.abs(u - v); if (d <= tol && pp === p && (!best || d < best[0] || (d === best[0] && q < best[1]))) best = [d, q]; }
      if (best) { used.add(best[1]); m++; hit[k]++; }
    }
    const per = []; for (let k = 0; k < n; k++) { const mx = Math.max(c1[k], c2[k]); per.push(mx ? hit[k] / mx : 1); }
    return [m / Math.max(A.length, Bv.length, 1), A.length, Bv.length, per];
  }
  function secExtent(out, si, barsU) {
    const ly = out.filter(e => e.sec === si && e.ly); if (!ly.length) return null;
    const u0 = Math.min(...ly.map(e => e.u0)), u1 = Math.max(...ly.map(e => e.u0));
    return [barOf(barsU, u0), u0, barIndex(barsU, u1)];
  }
  const linesEq = (a, b) => a.length === b.length && a.every((l, i) => l.length === b[i].length && l.every((u, k) => u === b[i][k]));
  /** 섹션 태그 가사를 음표에 배치. → {ev, used, anchors, skipped:Map(si→이유)} */
  function placeLyrics(voc, secs, barU, log, entryU, barsU, inst) {
    const skipped = new Map();
    if (!secs.length) return { ev: voc, used: 0, anchors: {}, skipped };
    const runs = [];
    secs.forEach((s, i) => { if (s.lines.length) { if (!runs.length || runs[runs.length - 1][runs[runs.length - 1].length - 1] !== i - 1 || !secs[i - 1].lines.length) runs.push([]); runs[runs.length - 1].push(i); } });
    if (!runs.length) return { ev: voc, used: 0, anchors: {}, skipped };
    const intro = !secs[0].lines.length && voc.length > 0 && voc[0].u0 < barU;
    if (intro && entryU == null) entryU = Math.max(voc[0].u0, barU - 4 * RES) + 2 * RES;
    const e0 = vocalEntry(voc, entryU), head = voc.slice(0, e0), vocS = voc.slice(e0);
    const ph = phrasesU(vocS);
    let core = []; ph.forEach((p, k) => { if (p.length > 2 || p[p.length - 1].u1 - p[0].u0 >= barU) core.push(k); });
    if (!core.length) core = ph.map((_, k) => k);
    let cuts = [];
    if (runs.length > 1) {
      const gaps = []; for (let j = 0; j + 1 < core.length; j++) gaps.push([ph[core[j + 1]][0].u0 - ph[core[j]][ph[core[j]].length - 1].u1, core[j + 1]]);
      gaps.sort((a, b) => (b[0] - a[0]) || (b[1] - a[1]));
      cuts = gaps.slice(0, runs.length - 1).map(g => g[1]).sort((a, b) => a - b);
    }
    const bounds = [0, ...cuts, ph.length];
    const grps = runs.map((_, g) => ph.slice(bounds[g], bounds[g + 1]).flat());
    let res = runs.map((run, g) => placeGroup(grps[g], secs, run, intro && g === 0, barU, null, g === runs.length - 1, inst));
    let out = head.map(cp).concat(res.flatMap(r => r[0]));
    if (barsU) {
      const r2 = relocateByTune(out, grps, runs, res, secs, barsU, barU, intro, log, inst, skipped);
      if (r2) { res = r2; out = head.map(cp).concat(res.flatMap(r => r[0])); }
    }
    const used = res.reduce((s, r) => s + r[1], 0);
    const anchors = {};
    for (const e of out) if (e.ly && e.sec != null) { if (!anchors[e.sec] || e.u0 < anchors[e.sec].u0) anchors[e.sec] = e; }
    const lyU = out.filter(e => e.ly).map(e => e.u0), first = lyU.length ? Math.min(...lyU) : null;
    log(`④ 가사: 가사 구간 묶음 ${runs.length}개 ↔ 보컬 구절 ${ph.length}개 · ${used}음절 배치 (한 음절 = 한 음표, 음표 길이·음높이는 원본 그대로)` + (first != null ? ` · 노래 시작 전 ${out.filter(e => e.u0 < first).length}음은 연주(가사 없음)` : ''));
    return { ev: out.sort((a, b) => a.u0 - b.u0), used, anchors, skipped };
  }
  /** 2·3번째 구간은 1번째 선율이 다시 나오는 곳에 놓음. 선율이 아무 데도 없고 앞뒤 구간이 이미 마디를 채우면 '녹음에 없음'으로 건너뜀 */
  function relocateByTune(out, grps, runs, res, secs, barsU, barU, intro, log, inst, SKIP) {
    SKIP.clear();
    const nb = barsU.length, order = runs.flat(), base = {}, ext = {};
    for (const si of order) { base[si] = secs[si].kind; ext[si] = secExtent(out, si, barsU); }
    const firstOf = {}, notes = [], found = new Map(), skipped = new Map(); let moved = false;
    order.forEach((si, k) => {
      const b = base[si];
      if (!(b in firstOf)) { firstOf[b] = si; return; }
      const f = firstOf[b]; if (!ext[f]) return;
      const [fs, fu, fl] = ext[f], Ls = fl - fs + 1; if (Ls < 2) return;
      let cands = [];
      for (let b2 = fl + 1; b2 <= nb - Ls; b2++) { const sc = meloBlock(out, barsU, fs, b2, Ls)[0]; if (sc >= MELO_MIN) cands.push([sc, b2]); }
      const mxFound = Math.max(-1, ...[...found.values()].map(v => v[0]));
      cands = cands.filter(c => c[1] > mxFound);
      if (cands.length) {
        const top = Math.max(...cands.map(c => c[0])), init = ext[si] ? ext[si][0] : null;
        let pick = null, pk = Infinity;
        for (const c of cands) if (c[0] >= top - 0.1) { const kk = init != null ? Math.abs(c[1] - init) : c[1]; if (kk < pk) { pk = kk; pick = c; } }
        const [sc, b2] = pick;
        found.set(si, [b2, sc, f, fs, fu - barsU[fs][0]]);
        if (init == null || Math.abs(init - b2) > 1) moved = true;
        const nth = order.slice(0, k + 1).filter(x => base[x] === b).length;
        notes.push(`${secs[si].label}${secs[si].label === secs[f].label ? `(${nth}번째)` : ''} → ${b2 + 1}마디 (${secs[f].label} ${fs + 1}마디와 선율 ${pct(sc)})` + (init == null || Math.abs(init - b2) <= 1 ? '' : ` · 처음 배치 ${init + 1}마디에서 옮김`));
      } else skipped.set(si, order.slice(0, k).some(x => base[x] === b && linesEq(secs[x].lines, secs[si].lines)));
    });
    if (!found.size) return null;
    for (const [si, same] of skipped) {
      if (!same) continue;
      const k = order.indexOf(si);
      const prv = [...order.slice(0, k)].reverse().find(x => found.has(x)), nxt = order.slice(k + 1).find(x => found.has(x));
      if (prv == null || nxt == null) continue;
      const f = found.get(prv)[2], fo = order.indexOf(f);
      let full = null; if (fo + 1 < order.length && ext[order[fo + 1]]) full = ext[order[fo + 1]][0] - ext[f][0];
      if (full == null) continue;
      const room = found.get(nxt)[0] - (found.get(prv)[0] + full), e1 = ext[firstOf[base[si]]];
      const need = e1 ? e1[2] - e1[0] + 1 : 2;
      if (room < Math.max(2, Math.floor(need / 2))) {
        SKIP.set(si, `${secs[si].label}(2번째)는 녹음에 없음: ${secs[prv].label}가 끝나자마자 ${secs[nxt].label}(${found.get(nxt)[0] + 1}마디)가 시작되고 이 구간 선율이 다른 곳에 없음 → 가사 칸의 이 부분은 건너뜀`);
        moved = true;
      }
    }
    if (!moved) return null;
    const nw = [];
    runs.forEach((run, g) => {
      const grp = grps[g];
      if (!run.some(si => found.has(si) || SKIP.has(si))) { nw.push(res[g]); return; }
      const cuts = [0], segs = [[]];
      for (const si of run) {
        if (found.has(si) && segs[segs.length - 1].length) {
          const [b2, , , , lead] = found.get(si), u = barsU[b2][0] + lead - 2 * RES;
          let ci = grp.findIndex(e => e.u0 >= u); if (ci < 0) ci = grp.length;
          if (ci > cuts[cuts.length - 1]) { cuts.push(ci); segs.push([]); }
        }
        segs[segs.length - 1].push(si);
      }
      cuts.push(grp.length);
      let evs = [], n = 0;
      segs.forEach((seg, q) => { const [e_, n_] = placeGroup(grp.slice(cuts[q], cuts[q + 1]), secs, seg, intro && g === 0 && q === 0, barU, SKIP, g === runs.length - 1 && q === segs.length - 1, inst); evs = evs.concat(e_); n += n_; });
      nw.push([evs.sort((a, b) => a.u0 - b.u0), n]);
    });
    log('  구간 위치를 선율로 확인 (반복 구간은 첫 번째와 같은 선율이 나오는 곳): ' + notes.join(' · '));
    for (const why of SKIP.values()) log('  ⚠ ' + why);
    return nw;
  }
  /** 악보에 이미 가사가 있을 때: 가사 칸의 태그 글을 악보 가사에 순서대로 맞춰 구간 시작을 찾음 (글자 단위 LCS) */
  function anchorsFromLyrics(secs, ev) {
    const ref = [], owner = [];
    secs.forEach((s, si) => s.lines.forEach(l => l.forEach(u => { ref.push(u); owner.push(si); })));
    const hyp = [], hown = [];
    ev.forEach((e, i) => { if (e.ly) for (const u of (unitsOf(e.ly).length ? unitsOf(e.ly) : [e.ly])) { hyp.push(u); hown.push(i); } });
    const n = ref.length, m = hyp.length, W = m + 1, D = new Int32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i * W + j] = ref[i] === hyp[j] ? D[(i + 1) * W + j + 1] + 1 : Math.max(D[(i + 1) * W + j], D[i * W + j + 1]);
    let i = 0, j = 0, hit = 0;
    while (i < n && j < m) { if (ref[i] === hyp[j]) { const e = ev[hown[j]]; if (e.sec == null) e.sec = owner[i]; hit++; i++; j++; } else if (D[(i + 1) * W + j] >= D[i * W + j + 1]) i++; else j++; }
    const anchors = {};
    for (const e of ev) if (e.sec != null && (!anchors[e.sec] || e.u0 < anchors[e.sec].u0)) anchors[e.sec] = e;
    return [anchors, hit / Math.max(1, n)];
  }
  /** 구간이 시작하는 마디 → [[si, 마디]] (가사 구간 = 첫 가사 음, 연주 구간 = 앞 구간 끝 뒤 악기 멜로디) */
  function sectionBars(secs, anchors, ev, barsU) {
    const out = []; let prevEnd = null;
    secs.forEach((s, si) => {
      let b = null;
      if (s.lines.length && anchors[si]) {
        b = barOf(barsU, anchors[si].u0);
        const lev = ev.filter(e => e.sec === si); if (lev.length) prevEnd = Math.max(...lev.map(e => e.u1));
      } else if (!s.lines.length) {
        if (si === 0) b = 0;
        else if (prevEnd != null) {
          const nxt = ev.filter(e => e.inst && e.u0 >= prevEnd - 1), u = nxt.length ? nxt[0].u0 : prevEnd;
          let k = 0; barsU.forEach(([a], i) => { if (a <= u) k = i; });
          b = barsU[k][0] >= prevEnd - 1 || k + 1 >= barsU.length ? k : k + 1;
        }
      }
      if (b != null && (!out.length || b > out[out.length - 1][1])) out.push([si, b]);
    });
    return out;
  }

  // =============================================================== 반복 구간 찾기 (v1.7.4 find_section_repeats)
  const DS_MIN_SHARE = 0.6, DS_MIN_BARS = 6, UNI_MIN = 0.65, UNI_SEC_MIN = 0.6, UNI_SYL = 3, ADJ_TUNE = 0.55, ADJ_RHY = 0.85;
  const barNotes = (ev, a, l, lyrOnly) => ev.filter(e => a <= e.u0 && e.u0 < a + l && !e.inst && (e.ly || !lyrOnly));
  function barSim(ev, b1, b2) {
    const a=barNotes(ev,...b1), b=barNotes(ev,...b2);
    if (b1[1]===b2[1] && a.length!==b.length && a.filter(x=>x.ly).length!==b.filter(x=>x.ly).length) {
      const edges=(ns,start)=>ns.flatMap(x=>[x.u0-start,x.u1-start]);
      const times=[...edges(a,b1[0]),...edges(b,b2[0])].filter(t=>t<b1[1]);
      if(times.every(t=>sounding(a,b1[0]+t)===sounding(b,b2[0]+t))) return 1;
    }
    const s1 = new Map(), s2 = new Map();
    for (const e of barNotes(ev, b1[0], b1[1])) s1.set((e.u0 - b1[0]) + ':' + e.pm, [e.u0 - b1[0], e.pm]);
    for (const e of barNotes(ev, b2[0], b2[1])) s2.set((e.u0 - b2[0]) + ':' + e.pm, [e.u0 - b2[0], e.pm]);
    if (!s1.size && !s2.size) return 1;
    let soft = 0; const B2 = [...s2.values()];
    for (const x of s1.values()) if (B2.some(y => Math.abs(x[0] - y[0]) <= RES && x[1] === y[1])) soft++;
    return soft / Math.max(s1.size, s2.size);
  }
  const sounding = (ns, u) => { for (const e of ns) if (e.u0 <= u && u < e.u1) return e.pm; return null; };
  /** 2번째 마디 가사를 1번째 마디 음표 밑으로. 음표 수가 다르면 같은 음이 울리는 곳에 한해 붙임줄로 나눔 → {ok, pairs:[{x, at, syl}], why} */
  function lyricMap(ev, b1, b2) {
    const n1 = barNotes(ev, b1[0], b1[1]), n2 = barNotes(ev, b2[0], b2[1]);
    const s1 = n1.filter(e => e.ly), s2 = n2.filter(e => e.ly);
    if (s1.length === s2.length) return { ok: true, pairs: s1.map((x, i) => ({ x, at: null, syl: s2[i].ly })), why: '' };
    const d = b2[0] - b1[0];
    const on = [...new Set(n1.map(e => e.u0).concat(n2.map(e => e.u0 - d)))].sort((a, b) => a - b);
    if (on.some(u => sounding(n1, u) !== sounding(n2, u + d))) return { ok: false, pairs: [], why: `가사 음표 수 다름 (1번째 ${s1.length}개 / 2번째 ${s2.length}개, 음·리듬이 달라 붙임줄로도 못 맞춤)` };
    const pairs = [];
    for (const y of s2) {
      const u = y.u0 - d, x = n1.find(e => e.u0 <= u && u < e.u1);
      if (!x) return { ok: false, pairs: [], why: '2번째 가사 자리에 1번째 음표가 없음' };
      pairs.push({ x, at: x.u0 === u ? null : u, syl: y.ly });
    }
    if (s2.length) for (const x of s1) {
      if (x.u0 > s2[0].u0-d && !pairs.some(p=>p.x===x && p.at===null)) pairs.push({x,at:null,syl:MEL2});
    }
    return { ok: true, pairs, why: `붙임줄로 맞춤 (1번째 ${s1.length}개 / 2번째 ${s2.length}개)` };
  }
  /** secs [{label,kind,lines}], sb [[si, 마디]], ev, barsU → plans. style: auto | rep | ds */
  function findSectionRepeats(secs, sb, ev, barsU, thr, log, style = 'auto', unify = true) {
    const nb = barsU.length, st = sb.map(x => x[1]).concat([nb]);
    const names = sb.map(([si]) => secs[si].kind), sung = sb.map(([si]) => secs[si].lines.length > 0), lab = k => secs[sb[k][0]].label;
    const span = (i, w) => `${Array.from({ length: w }, (_, k) => lab(i + k)).join('·')} (${st[i] + 1}–${st[i + w]}마디)`;
    const report = [], repHits = [], dsC = [], cands = [];
    for (let w = Math.min(4, Math.floor(sb.length / 2)); w >= 1; w--)
      for (let i = 0; i + w <= sb.length; i++) for (let j = i + w; j + w <= sb.length; j++)
        if (names.slice(i, i + w).every((x, k) => x === names[j + k]) && sung.slice(i, i + w).some(Boolean) && sung.slice(j, j + w).some(Boolean)) cands.push([i, j, w]);
    const barsEval = (a1, a2, n) => { const sims = [], maps = []; for (let k = 0; k < n; k++) { sims.push(barSim(ev, barsU[a1 + k], barsU[a2 + k])); maps.push(lyricMap(ev, barsU[a1 + k], barsU[a2 + k])); } return [sims, maps]; };
    for (const [i, j, w] of cands) {
      const a1 = st[i], a2 = st[j], L1 = st[i + w] - a1, L2 = st[j + w] - a2;
      let head = `  반복 후보 ${span(i, w)} ↔ ${span(j, w)}: `;
      let instBetween = j > i + w; for (let k = i + w; k < j; k++) if (sung[k]) instBetween = false;
      if (j === i + w || instBetween) {
        const inter = Array.from({ length: j - i - w }, (_, k) => lab(i + w + k)).join('·');
        const tryRep = b2 => {
          const [sims, maps] = barsEval(a1, b2, L1); let first = null;
          for (const e of [0, 1, 2]) {
            if (L1 - e < 2) continue;
            const sim = mean(sims.slice(0, L1 - e)); let bad = null; for (let k = 0; k < L1 - e; k++) if (!maps[k].ok) { bad = k; break; }
            const why = `선율 유사도 ${pct(sim)}` + (sim < thr ? ` < 기준 ${pct(thr)}` : '') + (e ? ` (끝 ${e}마디는 1·2번 괄호)` : '') + (bad != null ? `, ${a1 + bad + 1}마디 ${maps[bad].why}` : ', 가사 음표 수 맞음');
            if (sim >= thr && bad == null) return [true, e, why, maps, sim];
            if (!first) first = [false, e, why, maps, sim];
          }
          return first;
        };
        const tries = [];
        if (L1 >= 2) for (const b2 of (L1 === L2 ? [a2] : [a2, a2 + 1, a2 - 1, a2 + 2, a2 - 2])) {
          if (b2 < a1 + L1 || b2 + L1 > nb || Math.abs(L1 - L2) > 2) continue;
          let sg = 0; for (let k = a1 + L1; k < b2; k++) if (barNotes(ev, barsU[k][0], barsU[k][1], true).length) sg++;
          if (sg > 1) continue;
          const r = tryRep(b2); if (r) tries.push([r[0] ? 1 : 0, r[4], -Math.abs(b2 - a2), b2, r]);
        }
        if (!tries.length) {
          const msg = (L1 !== L2 ? `길이 다름 ${L1} vs ${L2}마디` : '너무 짧음 (1마디)') + ' → 되돌이표(‖: :‖) 안 됨';
          if (j === i + w) { report.push([head + msg, null]); continue; }
          report.push([head + msg + ` (사이 연주 ${inter})`, null]);
        } else {
          tries.sort((x, y) => (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]) || (y[3] - x[3]));
          const [, , , b2, r] = tries[0]; const [ok, e, why0, maps] = r; let why = why0;
          const G = b2 - (a1 + L1);
          if (b2 !== a2) why = `길이 ${L1} vs ${L2}마디 → 2번째를 ${b2 + 1}마디부터로 맞춤 · ` + why;
          if (G) why += ` · 사이 ${inter ? inter + ' ' : ''}${G}마디는 1번 괄호 안으로`;
          if (ok) {
            report.push([head + why, 'rep']);
            repHits.push([i, j, w, { kind: 'rep', a: a1, L: L1, e, maps: maps.slice(0, L1 - e), G, skip: [], uni: null }, report.length - 1]);
            if (j === i + w) continue;
          } else {
            report.push([head + why + ' → 되돌이표 안 됨', null]);
            if (j === i + w) continue;
          }
        }
        head = '    └ 같은 두 구간을 D.S.로 접기: ';
      }
      const n0 = Math.min(L1, L2);
      if (n0 < 2) { report.push([head + '너무 짧음 (1마디)', null]); continue; }
      let best = null;
      for (const dl of [0, -1, 1]) {
        const b2 = a2 + dl, n = Math.min(n0, nb - b2);
        if (b2 <= a1 + 1 || n < 2) continue;
        const [sims, maps] = barsEval(a1, b2, n);
        let K = 0, whyStop = '';
        for (let k = 0; k < n; k++) {
          if (a1 + k + 1 >= b2) break;
          if (!maps[k].ok) { whyStop = `${a1 + k + 1}마디 ${maps[k].why}`; break; }
          if (mean(sims.slice(0, k + 1)) >= thr && sims[k] >= thr) K = k + 1;
        }
        if (K < n && !whyStop) whyStop = `${a1 + K + 1}마디부터 선율 다름`;
        const sim = K ? mean(sims.slice(0, K)) : mean(sims);
        if (!best || K > best[0]) best = [K, dl, b2, n, sims, maps, whyStop, sim];
      }
      if (!best) { report.push([head + '사이에 다른 마디가 없음', null]); continue; }
      const [K, dl, b2, n, , maps, whyStop, sim] = best;
      const need = Math.max(DS_MIN_BARS, Math.ceil(DS_MIN_SHARE * n0));
      const lens = L1 === L2 ? `길이 같음 ${L1}마디` : `길이 다름 ${L1} vs ${L2}마디`;
      const sh = dl ? ` (2번째를 1마디 ${dl < 0 ? '앞' : '뒤'}에서 시작한 것으로 맞춤)` : '';
      if (K >= need) {
        const nt = maps.slice(0, K).filter(m => m.why).length;
        report.push([head + `${lens} · 앞 ${K}마디 선율 유사도 ${pct(sim)}, 가사 음표 수 맞음` + sh + (nt ? ` (붙임줄로 맞춘 마디 ${nt}개)` : '') + (K < n ? ` · 나머지는 Coda로 (${whyStop})` : ''), 'ds']);
        dsC.push([K, -b2, { kind: 'ds', a1, a2: b2, K, maps: maps.slice(0, K) }, report.length - 1]);
      } else report.push([head + `${lens} · 선율 유사도 ${pct(sim)}` + (sim < thr ? ` < 기준 ${pct(thr)}` : '') + (whyStop ? ` · ${whyStop}` : '') + (K ? ` → 안 됨 (같은 부분 ${K}마디 < 필요 ${need}마디)` : ' → 안 됨'), null]);
    }
    // 되돌이표 묶음 (겹치지 않게) vs D.S. 하나: 더 많이 줄이는 쪽, 같으면 되돌이표
    const repPlans = [], repRi = new Set(), used = new Set();
    for (const [i, j, w, plan, ri] of repHits.slice().sort((x, y) => (x[0] - y[0]) || (y[2] - x[2]))) {
      const rng = []; for (let k = i; k < j + w; k++) rng.push(k);
      if (rng.some(k => used.has(k))) continue;
      rng.forEach(k => used.add(k)); repPlans.push(plan); repRi.add(ri);
    }
    repPlans.sort((x, y) => x.a - y.a);
    const repSave = repPlans.reduce((s, p) => s + p.L - p.e, 0);
    const dsBest = dsC.length ? dsC.slice().sort((x, y) => (y[0] - x[0]) || (y[1] - x[1]))[0] : null, dsSave = dsBest ? dsBest[0] : 0;
    let plans = [], chosen = new Set(), why = '';
    if (style === 'ds' && dsBest) { plans = [dsBest[2]]; chosen = new Set([dsBest[3]]); why = `「D.S. al Coda 우선」 설정 → D.S.가 ${dsSave}마디를 줄임` + (repPlans.length ? ` (되돌이표였다면 ${repSave}마디)` : ''); }
    else if (style === 'rep' && repPlans.length) { plans = repPlans; chosen = repRi; why = `「되돌이표 우선」 설정 → 되돌이표가 ${repSave}마디를 줄임` + (dsBest ? ` (D.S.였다면 ${dsSave}마디)` : ''); }
    else if (repPlans.length && repSave >= dsSave) { plans = repPlans; chosen = repRi; why = `되돌이표(‖: :‖)가 ${repSave}마디를 줄임` + (dsBest ? ` (D.S.는 ${dsSave}마디` + (dsSave === repSave ? ' · 같으면 읽기 쉬운 되돌이표' : '') + ')' : ''); }
    else if (dsBest) { plans = [dsBest[2]]; chosen = new Set([dsBest[3]]); why = `D.S.가 ${dsSave}마디를 줄임` + (repPlans.length ? ` (되돌이표는 ${repSave}마디)` : ' (두 번째 앞에 다른 음악이 있어 되돌이표로는 못 접음)'); }
    if (style === 'ds' && !dsBest && repPlans.length) why += (why ? ' · ' : '') + '「D.S. al Coda 우선」이지만 D.S.로 접을 수 있는 곳이 없음';
    report.forEach((r, k) => {
      if (r[1] === 'rep') r[0] += chosen.has(k) ? ' → ✔ 되돌이표(‖: :‖)로 접음' : ' → 가능 (선택 안 함)';
      else if (r[1] === 'ds') r[0] += chosen.has(k) ? (plans[0].a2 + plans[0].K >= nb ? ' → ✔ D.S. al Fine으로 접음' : ' → ✔ D.S. al Coda로 접음') : ' → 가능 (선택 안 함)';
    });
    if (!report.length) report.push(['  반복 후보 없음: 같은 이름의 구간(예: Chorus가 두 번)이 없어요', null]);
    report.slice(0, 24).forEach(r => log(r[0])); if (report.length > 24) log(`  … 후보 ${report.length - 24}개 더`);
    if (unify) {
      const cur = plans.length ? (plans[0].kind === 'rep' ? repSave : dsSave) : 0;
      const [ub, ulines] = findUnifiedRepeats(secs, sb, ev, barsU);
      if (ulines.length && (!plans.length || (ub && ub[0] > cur))) {
        log('  └ 채보가 조금 다른 같은 선율 확인 (박자 반 박 이내·같은 음이면 같은 음으로 셈):');
        ulines.slice(0, 12).forEach(l => log('  ' + l)); if (ulines.length > 12) log(`    … ${ulines.length - 12}개 더`);
      }
      if (ub && ub[0] > cur && !(style === 'ds' && plans.length && plans[0].kind === 'ds')) {
        plans = [ub[2]];
        why = `채보 차이를 1번째 음표로 통일한 되돌이표가 ${ub[0]}마디를 줄임` + (cur ? ` (음표가 똑같은 반복은 ${cur}마디)` : '') + (style === 'ds' ? ' · D.S.로는 접을 수 없는 모양이라 되돌이표로' : '');
      }
    }
    // v1.7.5: 같은 구간을 바로 이어 부름 (Verse 1 → Verse 2, Chorus 1 → Chorus 2, 3번 이상도)
    if (unify) {
      const ds0 = plans.find(p => p.kind === 'ds'), taken = new Set();
      for (const p of plans) if (p.kind === 'ds') planBars(p).forEach(b => taken.add(b));
      if (ds0) for (let b = ds0.a1; b < nb; b++) taken.add(b);
      const [aplans, alines] = findAdjacentRepeats(secs, sb, ev, barsU, taken);
      const keepA = [];
      for (const ap of aplans) {
        const apB = planBars(ap), ov = plans.filter(p => [...planBars(p)].some(b => apB.has(b)));
        if (!ov.length) { keepA.push(ap); continue; }
        const so = ov.reduce((t, p) => t + planSave(p), 0);
        if (planSave(ap) > so) { plans = plans.filter(p => !ov.includes(p)); keepA.push(ap); why = ''; alines.push(`  → 위 되돌이표(${so}마디 줄임) 대신 이것으로 (${planSave(ap)}마디 줄임)`); }
        else alines.push(`  → ${ap.a + 1}마디부터의 바로 반복은 위에서 찾은 되돌이표가 같거나 더 많이 줄여서(${so}마디) 그쪽을 씀`);
      }
      if (alines.length) { log('  └ 같은 구간을 바로 다시 부름 (2번째에 음 몇 개를 바꿔 부르는 일이 많아 선율과 리듬을 함께 봄):'); alines.forEach(l => log('  ' + l)); }
      if (keepA.length) {
        const asave = keepA.reduce((t, p) => t + planSave(p), 0);
        why = ((why && plans.length) ? why + ' + ' : '') + `바로 반복되는 구간을 되돌이표로 ${asave}마디 줄임 (1번째 음표로 통일)` + (style === 'ds' ? ' · 바로 이어 부르는 반복은 사이에 다른 음악이 없어 D.S.로는 접을 수 없음' : '');
        plans = plans.concat(keepA).sort((x, y) => (x.a ?? x.a1) - (y.a ?? y.a1));
        const names = sb.map(([si]) => secs[si].kind), sung = sb.map(([si]) => secs[si].lines.length > 0), stt = sb.map(x => x[1]).concat([nb]);
        for (const p of keepA) {
          const r0 = stt.indexOf(p.a);
          for (let x = r0 + p.k; x < sb.length; x++) {
            if (names[x] !== names[r0] || !sung[x] || taken.has(stt[x])) continue;
            const n_ = Math.min(p.L, stt[x + 1] - stt[x]), per = n_ > 0 ? meloBlock(ev, barsU, p.a, stt[x], n_)[3] : [];
            let K = 0; while (K < per.length && (per[K] >= 0.5 || (K + 1 < per.length && per[K + 1] >= 0.5))) K++;
            const betw = [...new Set(sb.slice(r0 + p.k, x).map(([si]) => secs[si].label))].join('·');
            log(`  ${secs[sb[x][0]].label} (${stt[x] + 1}마디~)는 ${secs[sb[r0][0]].label} 선율의 ${p.k + 1}번째지만 사이에 ${betw}가 있어 ‖: :‖로는 못 접음 · D.S. al Coda로 접으면 약 ${K}마디를 더 줄이지만, 이미 ‖: :‖ 안에 있는 곳으로 돌아가 되돌이표·1번 괄호를 건너뛰고 To Coda로 빠져야 하고 가사가 ${p.k + 1}줄이 되어 읽기 어려움 → 펼쳐 씀 (읽기 쉬움 우선)`);
          }
        }
      }
    }
    if (why) log(`  선택: ${why}`);
    return plans;
  }
  function lineNotes(ev, si, li) {
    const key = si + ':' + li, tg = ev.filter(e => e.lin === key && !e.inst); if (!tg.length) return [];
    const a = Math.min(...tg.map(e => e.u0)), b = Math.max(...tg.map(e => e.u0));
    return ev.filter(e => a <= e.u0 && e.u0 <= b && !e.inst);
  }
  /** 채보가 조금 다른 같은 선율 → [best | null, 설명 줄]. best = [줄인 마디, -i, plan] */
  function findUnifiedRepeats(secs, sb, ev, barsU) {
    const nb = barsU.length, st = sb.map(x => x[1]).concat([nb]);
    const names = sb.map(([si]) => secs[si].kind), sung = sb.map(([si]) => secs[si].lines.length > 0), lab = k => secs[sb[k][0]].label;
    const rep = [], all = []; let best = null;
    for (let i = 0; i < sb.length; i++) {
      if (!sung[i]) continue;
      for (let w1 = 1; w1 <= 5; w1++) {
        if (i + w1 > sb.length || !sung.slice(i, i + w1).every(Boolean)) break;
        let j = i + w1; while (j < sb.length && !sung[j]) j++;
        for (let w2 = w1; w2 >= 1; w2--) {
          if (j + w2 > sb.length || !sung.slice(j, j + w2).every(Boolean)) continue;
          const b1 = [], b2 = []; for (let k = i; k < i + w1; k++) b1.push(k); for (let k = j; k < j + w2; k++) b2.push(k);
          if (names[b1[0]] !== names[b2[0]] || names[b1[b1.length - 1]] !== names[b2[b2.length - 1]]) continue;
          const pair = []; let q = 0;
          for (const p of b1) if (q < w2 && names[p] === names[b2[q]]) { pair.push([p, b2[q]]); q++; }
          if (q < w2 || (w1 > 1 && pair.length < 2 && w2 > 1)) continue;
          if (pair[0][0] !== b1[0] || pair[pair.length - 1][0] !== b1[b1.length - 1]) continue;
          const inPair = new Set(pair.map(x => x[0])), skipS = b1.filter(p => !inPair.has(p));
          const span1 = `${b1.map(lab).join('·')} (${st[i] + 1}–${st[i + w1]}마디)`, span2 = `${b2.map(lab).join('·')} (${st[j] + 1}–${st[j + w2]}마디)`;
          const head = `  같은 선율(채보 차이 허용) ${span1} ↔ ${span2}: `;
          let why = null;
          const lens = pair.map(([p, q2]) => [st[p + 1] - st[p], st[q2 + 1] - st[q2]]);
          // 2.3: 1번째 마지막 구간 끝에 가사 없는 마디가 1~2개 더 있으면(연주로 잇는 마디) 그 마디는 1번 괄호(간주)로 보냄
          const trim = 0;
          const len1 = k => lens[k][0];
          if (lens.some(([x, y]) => x !== y)) why = '구간 길이 다름 ' + pair.map(([p], k) => lens[k][0] !== lens[k][1] ? `${lab(p)} ${lens[k][0]} vs ${lens[k][1]}마디` : null).filter(Boolean).join(', ');
          const sims = [];
          // 바로 이어지는 같은 구간 하나(Verse 1 → Verse 2)이고 가사 줄 수·음절 수가 맞으면 기준을 낮춤 (서로 다른 선율은 20% 안팎)
          const adj = false, tMin = UNI_MIN, tSec = UNI_SEC_MIN;
          if (!why) {
            pair.forEach(([p, q2], k) => { const [sc, n1, n2, per] = meloBlock(ev, barsU, st[p], st[q2], len1(k)); sims.push([sc, n1 + n2, per, p, q2]); });
            const tot = sims.reduce((s, x) => s + x[0] * x[1], 0) / Math.max(1, sims.reduce((s, x) => s + x[1], 0));
            const low = sims.filter(x => x[0] < tSec);
            if (tot < tMin || low.length) { why = tot < tMin ? `선율 ${pct(tot)} < ${pct(tMin)}` : ''; if (low.length) why += (why ? ' · ' : '') + low.map(x => `${lab(x[3])} ${pct(x[0])}`).join(', '); }
          }
          if (!why) for (const [p, q2] of pair) {
            const l1 = secs[sb[p][0]].lines, l2 = secs[sb[q2][0]].lines;
            if (l1.length !== l2.length) { why = `${lab(q2)} 가사 줄 수 다름 (${l1.length} vs ${l2.length}줄)`; break; }
            const d = l1.map((x, k) => [k, x.length, l2[k].length]).filter(([, a, b]) => Math.abs(a - b) > UNI_SYL);
            if (d.length) { why = `${lab(q2)} ${d[0][0] + 1}번째 줄 음절 수 차이 큼 (${d[0][1]} vs ${d[0][2]})`; break; }
            if (l1.some((_, k) => !lineNotes(ev, sb[p][0], k).length)) { why = `${lab(p)}에 음표가 없는 가사 줄이 있음`; break; }
          }
          const own2 = new Set(pair.map(([, q2]) => sb[q2][0]));
          const end1b = st[i + w1] - trim, Gx = st[j] - end1b;
          // 2번째의 못갖춘마디(앞 마디 끝 첫 가사)는 1번 괄호 안에 둠 → 끝 1마디 이상 1·2번 괄호
          const early = ev.filter(e => own2.has(e.sec) && e.ly && e.u0 < barsU[st[j]][0]);
          const eMin = 0;
          if (!why && early.length) why = `2번째 첫 음이 ${st[j]}마디(앞 구간)에 걸림`;
          let eOk = null;
          if (!why) {
            for (const e of [0, 1, 2]) {
              if (e < eMin) continue;
              const lo = st[j], hi = st[j + w2] - e;
              if (hi - 1 < lo) continue;
              const foreign = ev.filter(x => barsU[lo][0] <= x.u0 && x.u0 < barsU[hi - 1][0] + barsU[hi - 1][1] && x.ly && !own2.has(x.sec));
              if (!foreign.length) { eOk = e; break; }
            }
            if (eOk == null) why = '2번째 끝 마디들에 다음 구간 가사가 섞여 있음';
          }
          if (why) { rep.push(head + why + ' → 안 됨'); continue; }
          // 2번째 가사를 1번째 음표에 줄마다 다시 맞춤
          const maps = [], uni = []; let nmel = 0, nmulti = 0;
          const end1 = barsU[end1b - eOk] ? barsU[end1b - eOk][0] : 1e12, end2 = eOk ? barsU[st[j + w2] - eOk][0] : 1e12;
          const start1 = barsU[st[i]][0], start2 = barsU[st[j]][0];
          for (const [p, q2] of pair) {
            const s1 = sb[p][0], s2 = sb[q2][0];
            secs[s2].lines.forEach((l2o, k) => {
              const tail = ev.filter(x => x.lin === s2 + ':' + k && x.ly && x.u0 >= end2).reduce((s, x) => s + (unitsOf(x.ly).length || 1), 0);
              const head0 = ev.filter(x => x.lin === s2 + ':' + k && x.ly && x.u0 < start2).reduce((s, x) => s + (unitsOf(x.ly).length || 1), 0);
              const l2 = l2o.slice(head0, l2o.length - tail);
              const ns = lineNotes(ev, s1, k).filter(x => x.u0 < end1 && x.u0 >= start1);
              if (!l2.length) return;
              const syl = l2.map(u => ({ u, si: s2, first: false, li: k }));
              const [fit] = melismaFit(ns.map(x => { const y = { ...x }; delete y.ly; delete y.ly2; return y; }), syl, false, false);
              const pairs = [];
              ns.forEach((x, z) => { const y = fit[z]; if (y && y.ly) { pairs.push({ x, at: null, syl: y.ly.u }); if (unitsOf(y.ly.u).length > 1) nmulti++; } else if (x.ly) { pairs.push({ x, at: null, syl: MEL2 }); nmel++; } });
              maps.push({ ok: true, pairs, why: '' });
            });
          }
          pair.forEach(([p, q2], kk) => { for (let k = 0; k < len1(kk); k++) if (st[q2] + k < st[j + w2] - eOk) uni.push([st[p] + k, st[q2] + k]); });
          const L = end1b - st[i], G = Gx, skip = skipS.map(p => [st[p], st[p + 1] - st[p]]), L2 = st[j + w2] - st[j], save = L2 - eOk;
          const diff = uni.filter(([x, y]) => meloBlock(ev, barsU, x, y, 1)[0] < 0.999).map(([, y]) => String(y + 1));
          const t = head + sims.map(x => `${lab(x[3])} ${pct(x[0])}`).join(' · ') + ` (기준 ${pct(tMin)}${adj ? ' — 바로 이어지는 같은 구간·가사 줄 맞음' : ''})` + (trim ? ` · 1번째 끝 가사 없는 ${trim}마디는 1번 괄호로` : '') + (early.length ? ` · 2번째 첫 가사 ${early.length}음(못갖춘마디)은 1번 괄호 안` : '')
            + (skipS.length ? ` · 1번째에만 있는 ${skipS.map(lab).join('·')}는 「1.」 괄호` : '') + (G ? ` · 간주 ${G}마디는 1번 괄호 안으로` : '') + (eOk ? ` · 끝 ${eOk}마디는 1·2번 괄호` : '')
            + (diff.length ? ` · 2번째 채보와 다른 마디 ${diff.length}개 (${diff.slice(0, 12).join(', ')}${diff.length > 12 ? ' …' : ''}마디)` : ' · 2번째 채보와 음표가 같음')
            + ' → 1번째 음표로 통일, 2번째 가사는 줄마다 다시 맞춤'
            + ((nmel || nmulti) ? ' (' + [nmel ? `2번째에 음이 남는 곳 ${nmel}개는 앞 음절을 늘임` : '', nmulti ? `음절이 남는 곳 ${nmulti}개는 한 음표에 두 음절` : ''].filter(Boolean).join(', ') + ')' : '');
          rep.push(t);
          const cand = [save, -i, { kind: 'rep', a: st[i], L, e: eOk, maps, G, skip, uni, desc: `${b1.map(lab).join('·')} ↔ ${b2.map(lab).join('·')}` }];
          all.push(cand);
          if (!best || cand[0] > best[0] || (cand[0] === best[0] && cand[1] > best[1])) best = cand;
        }
      }
    }
    return [best, rep, all];
  }
  // ---------- v1.7.5: 같은 구간을 바로 이어 부름 (find_adjacent_repeats)
  const ORD_KO = { 2: '둘째', 3: '셋째', 4: '넷째', 5: '다섯째', 6: '여섯째' };
  /** 리듬만 비교: 1번째 마디들의 노래 시작점이 2번째에도 8분음표 안 차이로 있는 비율 (음높이 무시) */
  function rhythmBlock(ev, barsU, b1, b2, n) {
    if (n <= 0 || b1 + n > barsU.length || b2 + n > barsU.length) return 0;
    const ons = b => { const a0 = barsU[b][0], a1 = barsU[b + n - 1][0] + barsU[b + n - 1][1]; return ev.filter(e => a0 <= e.u0 && e.u0 < a1 && !e.inst).map(e => e.u0 - a0); };
    const A = ons(b1), B = ons(b2), tol = MELO_TOL * 2 * RES, used = new Set(); let m = 0;
    for (const u of A) { let best = null; B.forEach((v, q) => { if (used.has(q)) return; const d = Math.abs(u - v); if (d <= tol && (!best || d < best[0])) best = [d, q]; }); if (best) { used.add(best[1]); m++; } }
    return m / Math.max(A.length, B.length, 1);
  }
  /** 노래 음표마다 (구간, 줄): 넣은 가사로 배치했으면 그 정보, 악보에 가사가 있었으면 가사 칸 글과 순서대로 맞춤 */
  function lineOwner(secs, ev) {
    const sung = ev.filter(e => e.ly && !e.inst).sort((a, b) => a.u0 - b.u0), own = new Map();
    if (sung.some(e => e.lin != null)) { for (const e of sung) if (e.lin != null) own.set(e, e.lin.split(':').map(Number)); }
    else {
      const ref = [], owner = [];
      secs.forEach((s, si) => s.lines.forEach((l, li) => l.forEach(u => { ref.push(u); owner.push([si, li]); })));
      const hyp = [], hown = [];
      for (const e of sung) for (const u of (unitsOf(e.ly).length ? unitsOf(e.ly) : [e.ly])) { hyp.push(u); hown.push(e); }
      const n = ref.length, m = hyp.length, W = m + 1, D = new Int32Array((n + 1) * W);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i * W + j] = ref[i] === hyp[j] ? D[(i + 1) * W + j + 1] + 1 : Math.max(D[(i + 1) * W + j], D[i * W + j + 1]);
      let i = 0, j = 0;
      while (i < n && j < m) { if (ref[i] === hyp[j]) { if (!own.has(hown[j])) own.set(hown[j], owner[i]); i++; j++; } else if (D[(i + 1) * W + j] >= D[i * W + j + 1]) i++; else j++; }
    }
    let prev = null;
    for (const e of sung) { if (own.has(e)) prev = own.get(e); else if (prev) own.set(e, prev); }
    return own;
  }
  /** 나중 회차 가사(음표마다 한 덩어리)를 1번째 같은 줄 음표에 → [pairs[{x,syl}], 늘인 음, 두 음절 음] */
  function fitWords(tgLy, tgAll, syl) {
    if (syl.length === tgLy.length) return [tgLy.map((x, i) => ({ x, at: null, syl: syl[i] })), 0, syl.filter(s => unitsOf(s).length > 1).length];
    const units = syl.flatMap(s => unitsOf(s).length ? unitsOf(s) : [s]);
    if (units.length === tgLy.length) return [tgLy.map((x, i) => ({ x, at: null, syl: units[i] })), 0, 0];
    const [fit] = melismaFit(tgAll.map(x => { const y = { ...x }; delete y.ly; delete y.ly2; return y; }), syl.map(u => ({ u })), false, false);
    const pairs = []; let nmel = 0, nmulti = 0;
    tgAll.forEach((x, z) => { const y = fit[z]; if (y && y.ly) { pairs.push({ x, at: null, syl: y.ly.u }); if (unitsOf(y.ly.u).length > 1) nmulti++; } else if (x.ly) { pairs.push({ x, at: null, syl: MEL2 }); nmel++; } });
    return [pairs, nmel, nmulti];
  }
  /** → [plans, 설명 줄]. plan {kind:'repn', a, L, e, k, lv: {회차: pairs}, uni: [[1번째 마디, t번째 마디, t]]} */
  function findAdjacentRepeats(secs, sb, ev, barsU, taken) {
    const nb = barsU.length, st = sb.map(x => x[1]).concat([nb]);
    const names = sb.map(([si]) => secs[si].kind), sung = sb.map(([si]) => secs[si].lines.length > 0), lab = x => secs[sb[x][0]].label;
    let own = null; const plans = [], rep = [];
    const lyn = b => ev.filter(x => barsU[b][0] <= x.u0 && x.u0 < barsU[b][0] + barsU[b][1] && x.ly && !x.inst);
    let i = 0;
    while (i < sb.length) {
      if (!sung[i]) { i++; continue; }
      let j = i + 1; while (j < sb.length && names[j] === names[i] && sung[j]) j++;
      const k = j - i;
      if (k < 2) { i++; continue; }
      const run = []; for (let x = i; x < j; x++) run.push(x); i = j;
      const a = st[run[0]], lens = run.map(x => st[x + 1] - st[x]), L = lens[0];
      const head = `  바로 반복 ${run.map(lab).join(' → ')} (${a + 1}–${st[j]}마디, ${k}번 연속, 각 ${L}마디): `;
      let why = null, note = '';
      let tk = false; for (let b = a; b < st[j]; b++) if (taken.has(b)) tk = true;
      if (tk) { rep.push(head + '이미 다른 되돌이표로 접힘'); continue; }
      const lenTxt = () => '구간 길이 다름 (' + run.map((x, q) => `${lab(x)} ${lens[q]}마디`).join(', ') + ')';
      if (L < 2 || lens.slice(0, -1).some(x => x !== L)) why = lenTxt();
      else if (lens[lens.length - 1] !== L) {
        const d = L - lens[lens.length - 1];
        const nxt = j < sb.length ? ev.filter(x => x.sec === sb[j][0] && x.ly) : [], uN = nxt.length ? Math.min(...nxt.map(x => x.u0)) : null;
        if (d === 1 && uN != null && barsU[st[j]][0] <= uN && uN - barsU[st[j]][0] >= barsU[st[j]][1] * 0.5) note = `${lab(run[run.length - 1])}는 ${st[j] + 1}마디(다음 ${lab(j)}의 못갖춘 시작이 있는 마디)까지 ${L}마디로 봄 · `;
        else if (d < 0 && -d <= 2) note = `${lab(run[run.length - 1])}의 뒤 ${-d}마디는 반복 뒤에 그대로 씀 · `;
        else why = lenTxt();
      }
      if (!why && a + k * L > nb) why = '곡 끝을 넘음';
      if (!why) {
        const l1 = secs[sb[run[0]][0]].lines;
        for (const x of run.slice(1)) {
          const lx = secs[sb[x][0]].lines;
          if (lx.length !== l1.length) { why = `${lab(x)} 가사 줄 수 다름 (${l1.length} vs ${lx.length}줄)`; break; }
          const dd = l1.map((p_, q) => [q, p_.length, lx[q].length]).filter(([, p_, r_]) => Math.abs(p_ - r_) > UNI_SYL);
          if (dd.length) { why = `${lab(x)} ${dd[0][0] + 1}번째 줄 음절 수 차이 큼 (${dd[0][1]} vs ${dd[0][2]})`; break; }
        }
      }
      let e = 0, scs = '';
      if (!why) {
        own = own || lineOwner(secs, ev);
        const secn = x => own.has(x) ? own.get(x)[0] : x.sec;
        for (let t = 0; t < k; t++) { const sT = sb[run[t]][0], aT = a + t * L; for (let b = aT; b < aT + L; b++) if (lyn(b).some(x => secn(x) !== sT)) e = Math.max(e, aT + L - b); }
        if (e === 0 && meloBlock(ev, barsU, a + L - 1, a + (k - 1) * L + L - 1, 1)[0] < 0.5) e = 1;
        if (e > 2 || e >= L - 1) why = `끝 ${e}마디에 다른 구간 가사가 섞여 있음`;
      }
      const n = L - e;
      if (!why) {
        const sc = []; for (let t = 1; t < k; t++) sc.push([meloBlock(ev, barsU, a, a + t * L, n)[0], rhythmBlock(ev, barsU, a, a + t * L, n)]);
        scs = sc.map(([s_, r_], t) => `${t + 2}번째 선율 ${pct(s_)} 리듬 ${pct(r_)}`).join(' · ');
        if (sc.some(([s_, r_]) => !(s_ >= UNI_MIN || (s_ >= ADJ_TUNE && r_ >= ADJ_RHY)))) why = scs + ` (기준: 선율 ${pct(UNI_MIN)}, 또는 선율 ${pct(ADJ_TUNE)}+리듬 ${pct(ADJ_RHY)})`;
      }
      const lv = {}, uni = []; let nmel = 0, nmulti = 0;
      if (!why) {
        const s1 = sb[run[0]][0], inSh = (x, t) => barsU[a + t * L][0] <= x.u0 && x.u0 < barsU[a + t * L + n - 1][0] + barsU[a + t * L + n - 1][1];
        const ownIs = (x, si, li) => own.has(x) && own.get(x)[0] === si && own.get(x)[1] === li;
        for (let t = 1; t < k && !why; t++) {
          const sT = sb[run[t]][0]; let pairs = [];
          for (let li = 0; li < secs[sT].lines.length; li++) {
            const src = ev.filter(x => x.ly && !x.inst && inSh(x, t) && ownIs(x, sT, li)).sort((p_, q_) => p_.u0 - q_.u0);
            if (!src.length) continue;
            const tgLy = ev.filter(x => x.ly && !x.inst && inSh(x, 0) && ownIs(x, s1, li)).sort((p_, q_) => p_.u0 - q_.u0);
            if (!tgLy.length) { why = `${secs[s1].label} ${li + 1}번째 줄이 반복 안 마디에 없음`; break; }
            let tgAll = ev.filter(x => !x.inst && inSh(x, 0) && tgLy[0].u0 <= x.u0 && x.u0 <= tgLy[tgLy.length - 1].u0).sort((p_, q_) => p_.u0 - q_.u0);
            if (src.length > tgLy.length) {
              const lastU = tgLy[tgLy.length - 1].u0, nx = ev.filter(x => !x.inst && inSh(x, 0) && x.u0 > lastU && !x.ly);
              const nl = ev.filter(x => x.ly && inSh(x, 0) && x.u0 > lastU).map(x => x.u0), nxtLy = nl.length ? Math.min(...nl) : 1e12;
              tgAll = tgAll.concat(nx.filter(x => x.u0 < nxtLy).sort((p_, q_) => p_.u0 - q_.u0).slice(0, src.length - tgLy.length));
            }
            const [p_, m_, u_] = fitWords(tgLy, tgAll, src.map(x => x.ly)); pairs = pairs.concat(p_); nmel += m_; nmulti += u_;
          }
          if (why) break;
          const inT = ev.filter(x => x.ly && !x.inst && inSh(x, t));
          if (inT.length !== inT.filter(x => own.has(x) && own.get(x)[0] === sT).length) { why = `${secs[sT].label} 반복 안 마디에 다른 구간 가사가 있음`; break; }
          if (e && t < k - 1) for (let q = 0; q < e; q++) {   // 가운데 회차의 끝 = 함께 쓰는 1번 괄호: 그 가사를 1번 괄호 음표에
            const b1 = a + L - e + q, bt = a + (t + 1) * L - e + q;
            const tg = ev.filter(x => barsU[b1][0] <= x.u0 && x.u0 < barsU[b1][0] + barsU[b1][1] && !x.inst).sort((p1, q1) => p1.u0 - q1.u0);
            const sy = lyn(bt).sort((p1, q1) => p1.u0 - q1.u0).map(x => x.ly);
            if (sy.length) { if (!tg.length) { why = `${b1 + 1}마디(1번 괄호)에 음표가 없음`; break; } const [p1, m1, u1] = fitWords(tg.filter(x => x.ly).length ? tg.filter(x => x.ly) : tg, tg, sy); pairs = pairs.concat(p1); nmel += m1; nmulti += u1; }
            uni.push([b1, bt, t + 1]);
          }
          if (why) break;
          lv[t + 1] = pairs;
          for (let q = 0; q < n; q++) uni.push([a + q, a + t * L + q, t + 1]);
        }
      }
      if (why) { rep.push(head + note + why + ' → 안 됨'); continue; }
      const save = (k - 1) * L - e;
      const diff = [...new Set(uni.filter(([b1, b2]) => meloBlock(ev, barsU, b1, b2, 1)[0] < 0.999).map(([, b2]) => b2 + 1))].sort((x, y) => x - y);
      const tn = Array.from({ length: k - 1 }, (_, q) => q + 2).join('·') + '번째', ln = Array.from({ length: k - 1 }, (_, q) => ORD_KO[q + 2] || `${q + 2}째`).join('·') + ' 줄';
      const ends = e ? ` · 끝 ${e}마디는 ` + (k === 2 ? '1·2번 괄호' : `${Array.from({ length: k - 1 }, (_, q) => q + 1).join('·')}번 / ${k}번 괄호`) : '';
      rep.push(head + note + scs + ends + (diff.length ? ` · ${tn} 채보와 음표가 다른 마디 ${diff.length}개 (${diff.slice(0, 14).join(', ')}${diff.length > 14 ? ' …' : ''}마디)` : ' · 음표 같음')
        + ` → 1번째 음표로 통일, ${tn} 가사는 ${ln}` + ((nmel || nmulti) ? ' (' + [nmel ? `남는 음 ${nmel}개는 앞 음절을 늘임` : '', nmulti ? `한 음표에 두 음절 ${nmulti}곳` : ''].filter(Boolean).join(', ') + ')' : '') + ` · ${save}마디 줄임`);
      plans.push({ kind: 'repn', a, L, e, k, lv, uni, desc: run.map(lab).join(' → ') });
    }
    return [plans, rep];
  }
  function planBars(p) {
    const out = new Set(), add = (a, b) => { for (let x = a; x < b; x++) out.add(x); };
    if (p.kind === 'repn') add(p.a, p.a + p.k * p.L);
    else if (p.kind === 'rep') add(p.a, p.a + 2 * p.L + p.G - p.skip.reduce((s, x) => s + x[1], 0));
    else { add(p.a1, p.a1 + p.K); add(p.a2, p.a2 + p.K); }
    return out;
  }
  function planSave(p) {
    if (p.kind === 'repn') return (p.k - 1) * p.L - p.e;
    if (p.kind === 'rep') return p.L - p.skip.reduce((s, x) => s + x[1], 0) - p.e;
    return p.K;
  }

  // =============================================================== 접기 (v1.7.4 fold)
  function fold(ev, barsU, chords, plans) {
    const nb = barsU.length, keep = Array(nb).fill(true), marks = {}, ly2 = new Map(), cut = new Map();
    const lyN = new Map();   // v1.7.5: 음표 → {회차: 글자} (가사 3줄 이상)
    for (const p of plans) {
      let drop;
      if (p.kind === 'repn') {
        for (let b = p.a + p.L; b < p.a + p.k * p.L - p.e; b++) keep[b] = false;
        for (const [t, prs] of Object.entries(p.lv)) for (const { x, syl } of prs) { if (!lyN.has(x)) lyN.set(x, {}); lyN.get(x)[t] = syl; }
        continue;
      }
      if (p.kind === 'rep') { const L2 = p.L - p.skip.reduce((s, x) => s + x[1], 0); drop = [p.a + p.L + p.G, p.a + p.L + p.G + L2 - p.e]; }
      else drop = [p.a2, p.a2 + p.K];
      for (let b = drop[0]; b < drop[1]; b++) keep[b] = false;
      for (const m of p.maps) for (const { x, at, syl } of m.pairs) { if (at != null) { if (!cut.has(x)) cut.set(x, new Map()); cut.get(x).set(at, syl); } else ly2.set(x, syl); }
    }
    const newi = {}; let c = 0;
    keep.forEach((k, i) => { if (k) newi[i] = c++; });
    const mk = i => (marks[i] = marks[i] || {});
    for (const p of plans) {
      if (p.kind === 'repn') {
        const { a, L, e, k } = p;
        mk(newi[a]).fwd = true;
        if (e === 0) { const m = mk(newi[a + L - 1]); m.bwd = true; if (k > 2) m.times = k; }
        else {
          const nums = k === 2 ? 1 : Array.from({ length: k - 1 }, (_, q) => q + 1).join(', ');
          let m = mk(newi[a + L - e]); m.endStart = nums; m.endTxt = Array.from({ length: k - 1 }, (_, q) => (q + 1) + '.').join('');
          m = mk(newi[a + L - 1]); m.endStop = [nums, 'stop']; m.bwd = true; if (k > 2) m.times = k;
          mk(newi[a + k * L - e]).endStart = k; mk(newi[a + k * L - 1]).endStop = [k, 'discontinue'];
        }
        continue;
      }
      if (p.kind === 'rep') {
        const { a, L, e, G, skip } = p, L2 = L - skip.reduce((s, x) => s + x[1], 0);
        mk(newi[a]).fwd = true;
        for (const [s0, n0] of skip) { mk(newi[s0]).endStart = 1; mk(newi[s0 + n0 - 1]).endStop = [1, 'discontinue']; }
        if (e === 0 && G === 0) mk(newi[a + L - 1]).bwd = true;
        else {
          const s1 = newi[a + L - e], e1 = newi[a + L + G - 1];
          mk(s1).endStart = 1; const m = mk(e1); m.endStop = [1, 'stop']; m.bwd = true;
          let s2 = null, e2 = null;
          if (e) { s2 = newi[a + L + G + L2 - e]; e2 = newi[a + L + G + L2 - 1]; }
          else if (a + L + G + L2 < nb) s2 = e2 = newi[a + L + G + L2];
          if (s2 != null) { mk(s2).endStart = 2; mk(e2).endStop = [2, 'discontinue']; }
        }
      } else {
        const { a1, a2, K } = p, fine = a2 + K >= nb;
        mk(newi[a1]).segno = true;
        mk(newi[a2 - 1]).ds = fine ? 'D.S. al Fine' : 'D.S. al Coda';
        if (fine) mk(newi[a1 + K - 1]).fine = true;
        else { mk(newi[a1 + K - 1]).tocoda = true; mk(newi[a2 + K]).coda = true; }
      }
    }
    const outEv = [], outBars = [], outCh = []; let cur = barsU[0][0];
    barsU.forEach(([us, ul], i) => {
      if (!keep[i]) return;
      const d = cur - us, nxtDrop = i + 1 < nb && !keep[i + 1];
      for (const x of ev) {
        if (!(us <= x.u0 && x.u0 < us + ul)) continue;
        const y = { ...x, u0: x.u0 + d, u1: (nxtDrop ? Math.min(x.u1, us + ul) : x.u1) + d };
        if (ly2.has(x)) y.ly2 = ly2.get(x);
        if (lyN.has(x)) { y.lyn = { ...lyN.get(x) }; if (y.lyn[2] != null) y.ly2 = y.lyn[2]; }
        const sp = cut.get(x);
        if (sp) {
          const pts = [...sp.keys()].filter(u => x.u0 < u && u < x.u1).sort((a, b) => a - b);
          const edges = [x.u0, ...pts, nxtDrop ? Math.min(x.u1, us + ul) : x.u1];
          for (let k = 0; k + 1 < edges.length; k++) {
            const z = { ...y, u0: edges[k] + d, u1: edges[k + 1] + d };
            if (k > 0) { z.tiePrev = true; delete z.ly; delete z.ly2; if (sp.get(edges[k])) z.ly2 = sp.get(edges[k]); }
            if (k < edges.length - 2) z.tieNext = true;
            outEv.push(z);
          }
        } else outEv.push(y);
      }
      for (const ch of chords) if (us <= ch.u && ch.u < us + ul) outCh.push({ ...ch, u: ch.u + d });
      outBars.push([cur, ul]); cur += ul;
    });
    return { ev: outEv, bars: outBars, chords: outCh, marks, newi, keep };
  }
  /** 통일한 반복: 접힌 악보가 뜻하는 펼친 곡 (나중 회차 마디 = 1번째 음표 + 그 회차 가사). uni3 [[b1, b2, t]], lmaps {t: Map(음표→글자)} */
  function writtenOut(evFull, barsFull, uni3, lmaps) {
    const b2s = new Set(uni3.map(x => x[1])), pairs = new Set(uni3.map(x => x[0] + ':' + x[1]));
    const inb = (e, b) => barsFull[b][0] <= e.u0 && e.u0 < barsFull[b][0] + barsFull[b][1];
    const keep = evFull.filter(e => ![...b2s].some(b => inb(e, b))), add = [];
    for (const [b1, b2, t] of uni3) {
      const l2m = lmaps[t] || new Map(), d = barsFull[b2][0] - barsFull[b1][0]; let q = 0;
      while (pairs.has((b1 + q + 1) + ':' + (b2 + q + 1))) q++;
      const lim = barsFull[b2 + q][0] + barsFull[b2 + q][1];
      for (const e of evFull) if (inb(e, b1)) {
        const y = { ...e }; delete y.ly; delete y.ly2; delete y.lyn; delete y.sec; delete y.lin;
        y.u0 += d; y.u1 = Math.min(y.u1 + d, lim);
        const s = l2m.get(e); if (s && s !== MEL2) y.ly = s;
        y.unified = true; add.push(y);
      }
    }
    const out = keep.concat(add).sort((a, b) => a.u0 - b.u0);
    for (let k = 0; k + 1 < out.length; k++) if (out[k].u1 > out[k + 1].u0) out[k].u1 = Math.max(out[k].u0 + 1, out[k + 1].u0);
    return out;
  }
  /** 마디 표시 → 연주 순서 계산용 정보 (Form.playbackOrder) */
  function marksToInfo(marks, n) {
    const info = []; let open = null;
    for (let i = 0; i < n; i++) {
      const m = marks[i] || {}, f = { fwd: !!m.fwd, bwd: !!m.bwd, times: m.times || 2, ending: null, segno: !!m.segno, coda: !!m.coda, tocoda: !!m.tocoda, ds: !!m.ds, dc: false, fine: !!m.fine };
      if (m.endStart) open = String(m.endStart).match(/\d+/g).map(Number);
      if (open) f.ending = open;
      if (m.endStop) open = null;
      info.push(f);
    }
    return info;
  }

  // =============================================================== 화면 악보(song)로 바꾸기
  function expandVerseNotes(e) {
    if (e.inst || e.tiePrev || e.tieNext) return [e];
    const words={1:e.ly,2:e.ly2,...e.lyn};
    const rows=Object.entries(words).filter(([,s])=>s).map(([t,s])=>[t,/^[가-힣]+$/.test(s)?Array.from(s):[s]]);
    const count=Math.max(1,...rows.map(([,w])=>w.length));
    if(count===1 || count>e.u1-e.u0) return [e];
    const at=i=>e.u0+Math.round((e.u1-e.u0)*i/count);
    return Array.from({length:count},(_,i)=>{
      const n={...e,u0:at(i),u1:at(i+1),preserveAttack:true,lyn:{}};
      for(const [t,w] of rows){
        if(t==='1') n.ly=w[i]||'';
        else if(t==='2') n.ly2=w[i]||MEL2;
        else n.lyn[t]=w[i]||MEL2;
      }
      if(i && !n.ly) n.tiePrev=true;
      if(i<count-1 && i+1>=(e.ly||'').length) n.tieNext=true;
      return n;
    });
  }
  function toSong(ev, barsU, chords, meta, marks) {
    const notes = ev.flatMap(expandVerseNotes).map(e => {
      const n = { u0: e.u0, u1: e.u1, pitch: e.pm, lyric: e.ly || '' };
      if (e.ly2) n.lyric2 = e.ly2;
      if (e.lyn) for (const [t, sy] of Object.entries(e.lyn)) if (+t >= 3) (n.lyricN = n.lyricN || {})[t] = sy;
      if (e.inst) n.inst = true;
      if (e.preserveAttack) n.preserveAttack=true;
      if (e.tieNext) n.tieNext = true;
      if (e.tiePrev) n.tiePrev = true;
      if (e.unified) n.unified = true;
      return n;
    });
    return { title: meta.title, fifths: meta.fifths, mode: meta.mode, meter: meta.meter, bpm: meta.bpm, clefOct: meta.clefOct || 0, notes, chords: chords.map(c => ({ u: c.u, root: c.root, q: c.q, name: DSP.pcName(c.root, meta.fifths) + c.q })), nBars: barsU.length, marks: marks || {} };
  }

  // =============================================================== MusicXML → 악보 준비 (가사 배치까지)
  /** opts: {partId, lyricsText, entryU, log} → ctx (접기 전 상태). 접기는 foldCtx */
  function fromMusicXML(text, opts = {}) {
    const lines = [], log = s => lines.push(s);
    const P = opts.parsed || partsOf(text), { X, R } = P;
    const vid = opts.partId && R[opts.partId] ? opts.partId : P.vid;
    const pname = id => (X.parts.find(p => p.id === id) || {}).name || id;
    const low = X.parts.map(p => [p.id, p.name.toLowerCase()]);
    const iid = (low.find(([id, n]) => id !== vid && R[id].meas.some(m => m.notes.length) && (n.includes('instr') || n.includes('melody') || n.includes('멜로디') || n.includes('lead'))) || [])[0] || null;
    const PV = R[vid];
    log(`① MusicXML 읽기… 파트: ${X.parts.map(p => p.name || p.id).join(', ')} → 노래 파트 「${pname(vid)}」` + (opts.partId && opts.partId !== P.vid ? ' (직접 고름)' : ' (자동)') + (iid ? ` · 전주·간주는 「${pname(iid)}」` : ''));
    const info = PV.meas.map(m => m.info);
    const hasMarks = info.some(f => f.fwd || f.bwd || f.ending || f.ds || f.dc || f.segno || f.coda || f.tocoda);
    let order = PV.meas.map((_, i) => [i, 1]);
    if (hasMarks) { order = Form.playbackOrder(info); log(`  악보에 되돌이표·D.S. 표시가 있어 연주 순서대로 펼쳐 읽음 (${PV.meas.length}마디 → ${order.length}마디)`); }
    const LV = linearize(PV, order), LI = iid ? linearize(R[iid], order.filter(([mi]) => mi < R[iid].meas.length)) : { notes: [], bars: [], harm: [] };
    let harm = LV.harm; if (!harm.length) for (const p of X.parts) { const h = linearize(R[p.id], order.filter(([mi]) => mi < R[p.id].meas.length)).harm; if (h.length) { harm = h; break; } }
    let bars = LV.bars;
    if (!bars.length || !LV.notes.length) throw new Error(`「${pname(vid)}」 파트에서 음표를 찾지 못했어요`);
    // 맨 앞 빈 '0번' 마디(capella) 버림 · 못갖춘마디(음표 있음)는 앞을 쉼표로 채워 온마디로
    let b0 = 0;
    const notesIn = (b, ns) => ns.some(n => n.q0 < b.q0 + b.len - 1e-6 && n.q1 > b.q0 + 1e-6);
    if (bars.length > 1 && bars[0].number === '0' && !notesIn(bars[0], LV.notes) && !notesIn(bars[0], LI.notes)) { b0 = 1; log('  맨 앞 빈 마디(0번)는 뺌'); }
    let qOrg = bars[b0].q0;
    const first = bars[b0];
    if (first.actual > 0 && first.actual < first.nominal - 1e-6 && first.number === '0' && notesIn(first, LV.notes)) { qOrg = first.q0 + first.actual - first.nominal; log('  못갖춘마디로 시작 → 첫 마디 앞을 쉼표로 채움'); }
    bars = bars.slice(b0);
    const beats = PV.beats, beatType = PV.beatType, meter = beats * 4 / beatType;
    if (beatType !== 4) log(`  ⚠ ${beats}/${beatType}박자는 ${meter}/4박자로 바꿔 그려요`);
    const barLen = Math.round(meter * 4);
    const U = q => Math.round((q - qOrg) * 4);
    let offGrid = 0;
    const toEv = ns => {
      const ev = [];
      for (const n of ns) {
        if (n.q0 < qOrg - 1e-6) continue;
        if (Math.abs((n.q0 - qOrg) * 4 - Math.round((n.q0 - qOrg) * 4)) > 1e-3 || Math.abs((n.q1 - qOrg) * 4 - Math.round((n.q1 - qOrg) * 4)) > 1e-3) offGrid++;
        const u0 = U(n.q0), e = { u0, u1: Math.max(u0 + 1, U(n.q1)), pm: n.pitch };
        if (n.ly) e.ly = n.ly;
        ev.push(e);
      }
      ev.sort((a, b) => a.u0 - b.u0);
      for (let i = 1; i < ev.length; i++) if (ev[i].u0 <= ev[i - 1].u0) { ev[i].u0 = ev[i - 1].u0 + 1; if (ev[i].u1 <= ev[i].u0) ev[i].u1 = ev[i].u0 + 1; }
      for (let i = 0; i + 1 < ev.length; i++) if (ev[i].u1 > ev[i + 1].u0) ev[i].u1 = Math.max(ev[i].u0 + 1, ev[i + 1].u0);
      return ev;
    };
    let voc = toEv(LV.notes); const ins = toEv(LI.notes);
    // 마디 (모두 같은 길이로)
    const irregular = bars.filter((b, k) => k > 0 && Math.abs(b.len * 4 - barLen) > 1e-3).length;
    if (irregular) log(`  ⚠ 길이가 다른 마디 ${irregular}개가 있어요 — 마디 번호가 조금 어긋날 수 있어요`);
    const lastU = Math.max(...voc.map(e => e.u1), ...ins.map(e => e.u1), U(bars[bars.length - 1].q0 + bars[bars.length - 1].len));
    const nBars = Math.max(1, Math.ceil(lastU / barLen - 1e-9));
    const barsU = []; for (let i = 0; i < nBars; i++) barsU.push([i * barLen, barLen]);
    const nVocIn = LV.notes.length;
    log(`  보컬 음표 ${voc.length}개 · 악기 멜로디 ${ins.length}개 · 마디 ${nBars}개 · 코드 ${harm.length}개 · 원래 조표 ${PV.fifths ?? '없음'}` + (offGrid ? ` · 셋잇단음표 등 16분음표 칸에 안 맞는 음 ${offGrid}개는 가장 가까운 16분음표로 맞춤` : ' · 리듬 그대로'));
    // 조성: 악보의 조표를 그대로. 장조/나란한 단조만 정함 (악보 표시 · 마지막 코드 · 마지막 음)
    let fifths = PV.fifths, mode = 'major', keyWhy = '';
    if (fifths == null) {
      const k = DSP.keyFromNotes(voc.map(e => ({ pitch: e.pm, on: e.u0, off: e.u1 }))); fifths = DSP.keyFifths(k); mode = k.mode; keyWhy = '악보에 조표가 없어 음표로 판정';
    } else {
      const kM = ((fifths * 7) % 12 + 12) % 12, km = (kM + 9) % 12; let wM = 0, wm = 0; const why = [];
      if (PV.mode === 'minor') { wm += 1.5; why.push('악보에 단조(minor) 표시'); }
      const lastH = harm.length ? harm[harm.length - 1] : null;
      if (lastH) { if (lastH.root === kM && !/^m(?!aj)/.test(lastH.qual)) wM += 1; if (lastH.root === km && /^m(?!aj)/.test(lastH.qual)) wm += 1; why.push('마지막 코드 ' + DSP.pcName(lastH.root, fifths) + lastH.qual); }
      const lp = voc.length ? voc[voc.length - 1].pm % 12 : null;
      if (lp === kM) wM += 0.5; if (lp === km) wm += 0.5; if (lp === kM || lp === km) why.push('마지막 음 ' + DSP.pcName(lp, fifths));
      mode = wm > wM ? 'minor' : 'major';
      keyWhy = `악보의 조표 ${fifths > 0 ? '+' : ''}${fifths}를 그대로 따름 → ${mode === 'minor' ? '단조' : '장조'}는 ` + (why.length ? why.join(', ') : '음 분포') + '로 판단';
    }
    const tonic = mode === 'minor' ? ((([0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5][(fifths % 12 + 12) % 12]) + 9) % 12) : [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5][(fifths % 12 + 12) % 12];
    const keyName = DSP.pcName(tonic, fifths) + (mode === 'minor' ? 'm' : '');
    log(`② 조성: ${keyName} (조표 ${fifths > 0 ? '+' : ''}${fifths}) · ${keyWhy}`);
    log('③ 음높이·리듬: 악보 그대로 (옥타브·박자를 바꾸지 않음)');
    let add = [];
    if (ins.length) { add = fillInstr(voc, ins, nBars * barLen, barLen); octaveInstr(add, voc); log(`  전주·간주·후주: 「${pname(iid)}」 음표 ${add.length}개로 채움 (보컬이 한 마디 이상 쉬는 곳만)`); }
    // 가사
    const LP = opts.lyricsText && opts.lyricsText.trim() ? Form.parseLyrics(opts.lyricsText) : null;
    const hasTags = !!(LP && LP.hasTags);
    const secs = LP ? secsFromLP(LP) : [];
    if (LP && LP.fixes && LP.fixes.length) log('  구간 표시 읽기: ' + LP.fixes.slice(0, 12).join(' · '));
    const inLy = voc.filter(e => e.ly);
    let nly = 0, anchors = {}, skipped = new Map(), lyrSource = 'none';
    let replace = !!opts.replaceLyrics;
    if (inLy.length && !replace && LP && LP.units.length) { // 악보 가사가 가사 칸 글과 거의 다르면(일치 50% 미만) 가사 칸 글로 바꿈
      const [, fit0] = anchorsFromLyrics(secs.length ? secs : [{ lines: LP.sections.flatMap(x => x.lines) }], voc.map(cp));
      if (fit0 < 0.5) { replace = true; log(`  악보에 있던 가사가 가사 칸 글과 많이 달라요(글자 일치 ${pct(fit0)}) → 가사 칸 글로 바꿔 씀`); }
    }
    if (inLy.length && !replace) {
      nly = inLy.length; lyrSource = 'file';
      log(`④ 가사: 악보에 있던 가사 ${nly}음절을 그대로 사용 (첫 가사 「${inLy[0].ly}」 ${Math.floor(inLy[0].u0 / barLen) + 1}마디)` + (LP && LP.units.length ? ' — 가사 칸의 글은 구간 이름(태그)을 찾는 데만 써요' : ''));
      if (hasTags) {
        log('  가사 구간: ' + secs.map(s => s.lines.length ? `${s.label}(${s.lines.length}줄)` : `${s.label}(연주)`).join(' · '));
        const [an, fit] = anchorsFromLyrics(secs, voc); anchors = an;
        log(`  구간 표시는 가사 칸의 태그를 악보 가사에 맞춰 붙임 (글자 일치 ${pct(fit)})`);
      }
    } else if (LP && LP.units.length) {
      let entryU = null;
      if (inLy.length) { entryU = inLy[0].u0; voc.forEach(e => { delete e.ly; }); log('  악보에 있던 가사를 가사 칸 내용으로 바꿈'); }
      else if (opts.entryU != null && hasTags && !secs[0].lines.length) { entryU = opts.entryU; log(`  음원에서 노래가 시작하는 곳 ${Math.floor(entryU / barLen) + 1}마디 → 그 앞 음표에는 가사를 넣지 않음`); }
      if (hasTags) {
        log('  가사 구간: ' + secs.map(s => s.lines.length ? `${s.label}(${s.lines.length}줄)` : `${s.label}(연주)`).join(' · '));
        const r = placeLyrics(voc, secs, barLen, log, entryU, barsU, add); voc = r.ev; nly = r.used; anchors = r.anchors; skipped = r.skipped;
      } else {
        const e0 = vocalEntry(voc, entryU);
        const ln = secs.flatMap((s, si) => s.lines.map((l, li) => l.map((u, k) => ({ u, si, first: k === 0, li }))));
        const [v2, n] = applyLyrics3(voc.slice(e0).map(cp), ln);
        voc = voc.slice(0, e0).map(cp).concat(v2); nly = n;
        for (const e of voc) if (e.ly && typeof e.ly === 'object') { const L = e.ly; e.ly = L.u; e.sec = L.si; e.lin = L.si + ':' + L.li; }
        log(`④ 가사 ${nly}음절 배치 (구간 태그 없음 → 전체를 한 번에 배치, 구절 길이 유지)`);
      }
      lyrSource = 'typed';
    } else log('④ 가사: 없음 (악보에도 가사 칸에도 가사가 없어요)');
    const nmulti = voc.filter(e => e.ly && unitsOf(e.ly).length > 1).length;
    if (nmulti && lyrSource === 'typed') log(`  음표보다 음절이 많은 곳 ${nmulti}군데는 한 음표에 두 음절 이상을 붙였어요 (음표는 그대로)`);
    const ev = voc.concat(add).sort((a, b) => a.u0 - b.u0);
    for (let k = 0; k + 1 < ev.length; k++) if (ev[k].u1 > ev[k + 1].u0) ev[k].u1 = Math.max(ev[k].u0 + 1, ev[k + 1].u0);
    // 코드
    const chords = []; let prev = null;
    for (const h of harm) { if (h.q < qOrg - 1e-6) continue; const key = h.root + h.qual; if (key === prev) continue; chords.push({ u: U(h.q), root: h.root, q: h.qual }); prev = key; }
    log(`⑤ 코드 ${chords.length}개` + (chords.length ? ' (악보 그대로, 조에 맞게 다시 표기)' : ' — 악보에 코드가 없어요'));
    const vmed = median(ev.filter(e => !e.inst).map(e => e.pm)), clefOct = vmed < 60 ? -1 : 0;
    if (clefOct) log(`  음자리표: 높은음자리표 8vb (남성 음역, 실제 음높이 그대로) · 보컬 가운데 음 MIDI ${Math.round(vmed)}`);
    const sb = secs.length && hasTags ? sectionBars(secs, anchors, ev, barsU) : [];
    const title = X.title || '';
    const bpm = PV.tempo || 90;
    return { ev, barsU, barLen, chords, secs, sb, hasTags, LP, log: lines, skipped, nly, lyrSource,
      meta: { title, composer: X.composer, fifths, mode, keyName, tonic, meter, bpm, clefOct, tempoFromFile: !!PV.tempo, vid, iid, parts: P.parts, nVocIn, offGrid, nInstFill: add.length, hadMarks: hasMarks } };
  }
  function secsFromLP(LP) {
    return LP.sections.map((s, si) => ({ label: s.label || (s.tag ? s.tag : (s.kind === 'verse' ? 'Verse' : s.kind)), kind: s.kind === 'other' ? String(s.tag || '').toLowerCase().replace(/[\s\d]+$/, '') : s.kind, lines: s.lines, si }));
  }
  // =============================================================== 2.4단계: 음원 경로 접기 준비
  /** 소리 선율 닮음: 두 블록(마디 a, b부터 n마디)의 16분음표 칸마다 울리는 음이 같은지 (옥타브 무시, 앞뒤 한 칸 허용).
      채보(음표 나누기)가 회차마다 달라도 실제로 부른 선율이 같으면 높게 나옴 */
  function soundSim(notes, barLen, a, b, n) {
    const P = new Map();
    for (const x of notes) if (!x.inst) for (let u = x.u0; u < x.u1; u++) P.set(u, x.pitch);
    const at = u => P.has(u) ? P.get(u) : null, same = (p, q) => p != null && q != null && ((p - q) % 12 + 12) % 12 === 0;
    let cnt = 0, hit = 0;
    for (let t = 0; t < n * barLen; t++) {
      const pa = at(a * barLen + t), pb = at(b * barLen + t);
      if (pa == null && pb == null) continue;
      cnt++;
      const ok = pa != null ? [-1, 0, 1].some(d => same(pa, at(b * barLen + t + d))) : [-1, 0, 1].some(d => same(pb, at(a * barLen + t + d)));
      if (ok) hit++;
    }
    return cnt ? hit / cnt : 0;
  }
  const REG_SIM = 0.5, REG_MIN = 0.26, REG_MARGIN = 0.08;
  /** 음원 경로(가사 칸에 구간 이름이 있을 때). song: 16분 단위 음표(sylIdx = 넣은 가사 글자 번호), LP, marks: Form.sectionBars, anch: 글자마다 받아쓰기로 시각을 찾았는지
      (1) 녹음에 없는 반복 구간(가사가 앞 구간과 똑같은데 받아쓰기에서 거의 못 찾음) → 가사·구간 표시를 뺌 (데스크톱 v1.7.4와 같은 생각)
      (2) o.unify: 같은 이름의 나중 구간이 음원 선율로 1번째와 닮았으면(채보가 회차마다 조금 달라도) 1번째 음표로 맞추고 그 회차 가사를 다시 붙임 → 접기 엔진이 되돌이표·D.S.로 접음
      → {flat, reg, marks, lines} */
  function audioPrep(song, LP, marks, anch, o = {}) {
    const barLen = (song.meter || 4) * 4, U = LP.units, secs = LP.sections, lines = [];
    const nBars = Math.max(song.nBars || 0, Math.ceil(Math.max(barLen, ...song.notes.map(n => n.u1)) / barLen));
    const secOf = n => (n.sylIdx != null && U[n.sylIdx] && n.lyric) ? U[n.sylIdx].sec : null;
    const lab = (si, k) => (secs[si].label || secs[si].kind) + (k > 1 ? `(${k}번째)` : '');
    const nth = si => secs.slice(0, si + 1).filter(x => x.kind === secs[si].kind && x.n).length;
    const sameLines = (a, b) => a.length === b.length && a.every((l, i) => l.join('') === b[i].join(''));
    // (1) 녹음에 없는 반복 구간
    const skipped = new Set();
    if (anch && anch.length === U.length) secs.forEach((s2, si) => {
      if (!s2.n) return;
      const s1i = secs.findIndex((x, k) => k < si && x.kind === s2.kind && x.n && sameLines(x.lines, s2.lines));
      if (s1i < 0) return;
      const a2 = anch.slice(s2.i0, s2.i1).filter(Boolean).length, a1 = anch.slice(secs[s1i].i0, secs[s1i].i1).filter(Boolean).length;
      if (a2 <= Math.max(1, 0.15 * s2.n) && a1 >= 0.4 * secs[s1i].n) {
        skipped.add(si);
        lines.push(`  ⚠ ${lab(si, nth(si))}는 녹음에 없는 것 같아요: 가사가 ${lab(s1i, 1)}와 똑같은데 받아쓰기에서 ${s2.n}글자 중 ${a2}글자만 찾음 → 가사 칸의 이 부분은 건너뜀`);
      }
    });
    const strip = n => { if (secOf(n) != null && skipped.has(secOf(n))) { const y = { ...n, lyric: '' }; delete y.sylIdx; return y; } return n; };
    const flat = { ...song, notes: song.notes.map(strip) };
    let mk = marks.filter(m => !(m.si >= 0 && skipped.has(m.si))).map(m => ({ ...m }));
    if (!o.unify) return { flat, reg: flat, marks: mk, lines, skipped: [...skipped] };
    // (2) 나중 회차를 1번째 음표로 맞춤
    let notes = flat.notes.slice();
    const ext = si => {
      const ly = notes.filter(n => secOf(n) === si); if (!ly.length) return null;
      const m = mk.find(x => x.si === si), u0 = Math.min(...ly.map(n => n.u0)), u1 = Math.max(...ly.map(n => n.u0));
      const start = m ? m.bar : Math.floor(u0 / barLen) + ((u0 % barLen) > barLen / 2 ? 1 : 0);
      return { start, last: Math.floor(u1 / barLen), u0 };
    };
    const firstOf = {}, lastOff = {};
    secs.forEach((s2, si) => {
      if (!s2.n || skipped.has(si)) return;
      if (!(s2.kind in firstOf)) { firstOf[s2.kind] = si; return; }
      const s1 = firstOf[s2.kind], e1 = ext(s1), e2 = ext(si), name = `${lab(si, nth(si))} ↔ ${lab(s1, 1)}`;
      if (!e1 || !e2) return;
      const n = e1.last - e1.start + 1;
      if (n < 2) return;
      const l1 = secs[s1].lines, l2 = s2.lines;
      if (l1.length !== l2.length) { lines.push(`  음원 선율 맞추기 ${name}: 가사 줄 수 다름 (${l1.length} vs ${l2.length}줄) → 그대로 둠`); return; }
      const dl = l1.findIndex((l, k) => Math.abs(l.length - l2[k].length) > UNI_SYL);
      if (dl >= 0) { lines.push(`  음원 선율 맞추기 ${name}: ${dl + 1}번째 줄 음절 수 차이 큼 (${l1[dl].length} vs ${l2[dl].length}) → 그대로 둠`); return; }
      // 2번째 자리: 가사로 찾은 시작 마디 ±3마디 안에서 선율이 가장 닮은 곳 (받아쓰기 시각이 몇 마디 어긋나는 일이 있어서).
      //   바로 앞 노래 구간을 이미 맞췄으면 같은 간격(1번째→2번째 마디 차이)을 우선
      let best = null, pv = si - 1;
      while (pv >= 0 && (!secs[pv].n || skipped.has(pv))) pv--;
      const pref = pv >= 0 && lastOff[pv] != null && secs[pv].kind !== s2.kind ? e1.start + lastOff[pv] : null;
      for (let d = -3; d <= 3; d++) {
        const b2 = e2.start + d;
        if (b2 <= e1.last || b2 + n > nBars) continue;
        const sim = soundSim(notes, barLen, e1.start, b2, n);
        const key = sim + (b2 === pref ? 0.1 : 0) - 0.01 * Math.abs(d);
        if (!best || key > best[3]) best = [sim, b2, d, key];
      }
      if (!best) return;
      const [sim, b2] = best;
      // 기준: 같은 1번째 마디들을 곡의 다른 자리들과 비교한 값(우연히 닮은 정도)보다 뚜렷이 높아야 함.
      //   채보 잡음이 많은 음원(간이 분리)은 진짜 반복도 30~50%쯤이라 고정 기준 대신 곡마다 잼 (가사 칸의 같은 구간 이름·줄 수가 이미 반복이라고 말해 줌)
      const nulls = [];
      for (let b = 0; b + n <= nBars; b++) if (Math.abs(b - b2) > 2 && Math.abs(b - e1.start) >= n) nulls.push(soundSim(notes, barLen, e1.start, b, n));
      nulls.sort((x, y) => x - y);
      const p90 = nulls.length ? nulls[Math.floor(0.9 * (nulls.length - 1))] : 0, thr = Math.min(REG_SIM, Math.max(REG_MIN, p90 + REG_MARGIN)) - (b2 === pref ? 0.04 : 0);
      const head = `  음원 선율 맞추기 ${name} (${b2 + 1}–${b2 + n}마디 ↔ ${e1.start + 1}–${e1.start + n}마디): 부른 선율 ${pct(sim)} (다른 자리와는 보통 ${pct(p90)} 이하 → 기준 ${pct(thr)})`;
      if (sim < thr) { lines.push(head + ` → 그대로 둠`); return; }
      // 2번째 자리: 다른 구간 가사 음표가 시작하는 곳 앞까지
      const A0 = e1.start * barLen, B0 = b2 * barLen, D = B0 - A0;
      const otherU = notes.filter(x => x.lyric && secOf(x) !== si && secOf(x) != null && x.u0 >= B0).map(x => x.u0);
      const endU = Math.min((b2 + n) * barLen, ...(otherU.length ? [Math.min(...otherU)] : []));
      // 1번째의 못갖춘마디(앞 마디 끝에서 시작하는 첫 가사)도 같이 옮김 → 2번째도 같은 자리에서 시작
      const pk1 = notes.filter(x => secOf(x) === s1 && x.u0 < A0 && x.u0 >= A0 - barLen / 2);
      const C0 = pk1.length ? Math.min(...pk1.map(x => x.u0)) + D : B0;
      // 2번째 가사 중 바로 앞 반 마디 안(못갖춘마디)에 있는 글자는 그대로(1번째에 못갖춘마디가 없을 때만), 나머지(자리 밖으로 어긋난 것 포함)는 1번째 음표 복사본에 줄마다 다시 붙임
      const lo2 = pk1.length ? C0 : B0 - barLen / 2;
      const keepOut = notes.filter(x => !(x.u0 >= C0 && x.u0 < endU && (secOf(x) === si || secOf(x) == null))).map(x => {
        if (secOf(x) === si && !(x.u0 >= lo2 && x.u0 < endU)) { const y = { ...x, lyric: '' }; delete y.sylIdx; return y; }
        if (x.u0 < C0 && x.u1 > C0) return { ...x, u1: C0 };
        return x;
      });
      const keptU = new Set(keepOut.filter(x => secOf(x) === si).map(x => x.sylIdx));
      const copies = notes.filter(x => x.u0 + D >= C0 && x.u0 + D < endU && (secOf(x) === s1 || (secOf(x) == null && x.u0 >= A0)) && !x.inst).map(x => {
        const y = { ...x, u0: x.u0 + D, u1: Math.min(x.u1 + D, endU), unified: true, src: x }; y.lyric = ''; delete y.sylIdx; return y;
      });
      let ok = true, nsyl = 0, why = '';
      for (let li = 0; li < l2.length && ok; li++) {
        const want = U.map((u, ui) => ({ u: u.s, ui })).filter(x => U[x.ui].sec === si && U[x.ui].line === li && !keptU.has(x.ui));
        if (!want.length) continue;
        const own = copies.map((c, k) => [c, k]).filter(([c]) => secOf(c.src) === s1 && U[c.src.sylIdx].line === li);
        if (!own.length) { ok = false; why = `${lab(s1, 1)} ${li + 1}번째 줄 음표가 2번째 자리에 없음`; break; }
        const k0 = own[0][1], k1 = own[own.length - 1][1];
        const span = copies.slice(k0, k1 + 1);
        const [fit] = melismaFit(span.map(c => ({ ...c, pm:c.pitch })), want);
        if (fit.some(f=>f.ly && unitsOf(f.ly.u).length>1)) { ok=false; why='16분음표보다 짧아져 기존 절 유지'; break; }
        for (const f of fit) {
          delete f.pm;
          if (f.ly) { f.lyric=f.ly.u; f.sylIdx=f.ly.ui; nsyl++; delete f.ly; }
        }
        copies.splice(k0,span.length,...fit);
      }
      if (!ok) { lines.push(head + ` · ${why} → 그대로 둠`); return; }
      for (const c of copies) delete c.src;
      const clash = copies.filter(c => keepOut.some(x => x.u0 < c.u1 && c.u0 < x.u1));
      notes = keepOut.concat(copies.filter(c => !clash.includes(c))).sort((x, y) => x.u0 - y.u0);
      const m2 = mk.find(x => x.si === si); if (m2) m2.bar = b2;
      lastOff[si] = b2 - e1.start;
      lines.push(head + ` → 1번째 음표로 맞추고 2번째 가사 ${nsyl}음절을 다시 붙임 (원래 채보는 「펼친 악보로 보기」·「조금 다른 2절도 접기」 끄기에서 볼 수 있어요)`);
    });
    mk = mk.slice().sort((x, y) => x.bar - y.bar);
    return { flat, reg: { ...flat, notes }, marks: mk, lines, skipped: [...skipped] };
  }
  /** 노래(음원) 경로: 화면 악보 song + 넣은 가사 → 접기용 ctx */
  function ctxFromSong(song, LP, secMarks) {
    const barLen = (song.meter || 4) * 4;
    const lastU = Math.max(barLen, ...song.notes.map(n => n.u1), ...(song.chords || []).map(c => c.u + 1));
    const nBars = Math.max(song.nBars || 0, Math.ceil(lastU / barLen)), barsU = []; for (let i = 0; i < nBars; i++) barsU.push([i * barLen, barLen]);
    const secs = secsFromLP(LP);
    const ev = song.notes.map(n => {
      const e = { u0: n.u0, u1: n.u1, pm: n.pitch, inst:!!n.inst, src: n };
      if (n.lyric) e.ly = n.lyric;
      const u = n.sylIdx != null ? LP.units[n.sylIdx] : null;
      if (u && n.lyric) { e.sec = u.sec; e.lin = u.sec + ':' + u.line; }
      return e;
    });
    // 2.4단계: 자동으로 찾은 전주·간주·후주(si = -1)는 가사 없는 구간으로 덧붙임
    const sb = (secMarks || []).filter(m => m.bar != null && (m.label || m.instrumental)).map(m => {
      if (m.si != null && m.si >= 0) return [m.si, m.bar];
      secs.push({ label: m.label, kind: m.kind || 'interlude', lines: [], si: secs.length, auto: true }); return [secs.length - 1, m.bar];
    }).filter((x, k, A) => k === 0 || x[1] > A[k - 1][1]);
    const chords = (song.chords || []).map(c => ({ u: c.u, root: c.root, q: c.q }));
    return { ev, barsU, barLen, chords, secs, sb, hasTags: true, LP, log: [], fromAudio: true, meta: { title: song.title, fifths: song.fifths, mode: song.mode, meter: song.meter || 4, bpm: song.bpm } };
  }
  /** 접기. o: {style: auto|rep|ds|none, unify, thr} → {flat, folded|null, map, plans, log, nBarsIn, nBarsOut, unifiedBars, skipped} */
  function foldCtx(ctx, o = {}) {
    const lines = [], log = s => lines.push(s), style = o.style || 'auto', thr = o.thr ?? 0.85, unify = o.unify !== false;
    const { ev, barsU, chords, secs, sb, meta } = ctx;
    let plans = [];
    if (style === 'none') log('⑥ 반복 표기: 「펼쳐 쓰기」 — 처음부터 끝까지 펼쳐 씀');
    else if (sb.length) {
      log(`⑥ 되돌이표 찾기 (마디가 똑같은 반복은 선율 유사도 기준 ${pct(thr)}·마디별 가사 음표 수가 맞아야 함` + (unify ? ', 채보가 조금 다른 2절도 접기 켬' : '') + ')');
      plans = findSectionRepeats(secs, sb, ev, barsU, thr, log, style, unify);
    } else log('⑥ 되돌이표: 가사 칸에 구간 이름([Verse] [Chorus] …)이 없어 같은 구간을 찾지 못했어요');
    const reh = []; for (const [si, b] of sb) if (secs[si].label && !reh.some(x => x[0] === b)) reh.push([b, secs[si].label]);
    const flatMarks = {}; for (const [b, t] of reh) (flatMarks[b] = flatMarks[b] || {}).reh = t;
    let evFull = ev, unifiedBars = [];
    const res = { plans, log: lines, nBarsIn: barsU.length, nBarsOut: barsU.length, folded: null, map: barsU.map((_, i) => ({ bar: i, pass: 1 })), unifiedBars, skipped: [...(ctx.skipped || new Map()).keys()] };
    if (plans.length) {
      const F = fold(ev, barsU, chords, plans);
      const uni3 = [], lmaps = {};
      const addMap = (t, prs) => { lmaps[t] = lmaps[t] || new Map(); for (const { x, syl } of prs) lmaps[t].set(x, syl); };
      for (const p of plans) {
        if (p.kind === 'repn') {
          const { a, L, e, k } = p, tn = Array.from({ length: k - 1 }, (_, q) => q + 2).join('·');
          log(`⑥ 되돌이표 ‖: :‖ ${F.newi[a] + 1}–${F.newi[a + L - 1] + 1}마디 (접은 뒤 마디 번호)` + (k > 2 ? ` · 반복 ${k}번` : '')
            + (e ? ` · ${Array.from({ length: k - 1 }, (_, q) => q + 1).join('·')}번 괄호 ${F.newi[a + L - e] + 1}` + (e > 1 ? `–${F.newi[a + L - 1] + 1}` : '') + `마디 · ${k}번 괄호 ${F.newi[a + k * L - e] + 1}` + (e > 1 ? `–${F.newi[a + k * L - 1] + 1}` : '') + '마디' : '')
            + ` · 원래 ${a + L + 1}–${a + k * L - e}마디(${tn}번째)를 접음 · ${tn}번째 가사는 ${Array.from({ length: k - 1 }, (_, q) => ORD_KO[q + 2] || `${q + 2}째`).join('·')} 줄 · 접은 뒤 ${F.bars.length}마디`);
          uni3.push(...p.uni); for (const [t, prs] of Object.entries(p.lv)) addMap(+t, prs);
          unifiedBars = unifiedBars.concat(p.uni.map(([x, y]) => [x + 1, y + 1]));
          continue;
        }
        if (p.kind === 'rep') {
          const { a, L, e, G, skip } = p, L2 = L - skip.reduce((s, x) => s + x[1], 0);
          log(`⑥ 되돌이표 ‖: :‖ ${F.newi[a] + 1}–${F.newi[a + L + G - 1] + 1}마디 (접은 뒤 마디 번호)` + skip.map(([s0, n0]) => ` · 「1.」 괄호 ${F.newi[s0] + 1}–${F.newi[s0 + n0 - 1] + 1}마디 (1번째에만 부름)`).join('')
            + ((e || G) ? ` · 1번 괄호 ${F.newi[a + L - e] + 1}–${F.newi[a + L + G - 1] + 1}마디` + (G ? ` (간주 ${G}마디 포함)` : '') : '')
            + ` · 원래 ${a + L + G + 1}–${a + L + G + L2 - e}마디(2절)를 접음 · 2절 가사는 둘째 줄 · 접은 뒤 ${F.bars.length}마디`);
          if (p.uni) { uni3.push(...p.uni.map(([x, y]) => [x, y, 2])); for (const m of p.maps) addMap(2, m.pairs); unifiedBars = unifiedBars.concat(p.uni.map(([x, y]) => [x + 1, y + 1])); }
        } else {
          const { a1, a2, K } = p, fine = a2 + K >= barsU.length;
          log(`⑥ ${fine ? 'D.S. al Fine' : 'D.S. al Coda'}: 원래 ${a2 + 1}–${a2 + K}마디(2번째)를 ${a1 + 1}–${a1 + K}마디에 접음 · 세뇨(𝄋) ${F.newi[a1] + 1}마디 · D.S. ${F.newi[a2 - 1] + 1}마디 끝 · `
            + (fine ? `Fine ${F.newi[a1 + K - 1] + 1}마디 끝` : `To Coda ${F.newi[a1 + K - 1] + 1}마디 끝 → 코다(𝄌) ${F.newi[a2 + K] + 1}마디`) + ` (접은 뒤 마디 번호) · 2번째 가사는 둘째 줄 · 접은 뒤 ${F.bars.length}마디`);
        }
      }
      if (uni3.length) evFull = writtenOut(evFull, barsU, uni3, lmaps);
      for (const [b, t] of reh) if (F.newi[b] != null) { const m = (F.marks[F.newi[b]] = F.marks[F.newi[b]] || {}); if (!m.reh) m.reh = t; }
      const info = marksToInfo(F.marks, F.bars.length), order = Form.playbackOrder(info);
      // 접혀 없어진 구간 이름(예: Verse 2)은 1번째 자리 이름에 붙임 → 「Verse 1 · Verse 2」
      if (order.length === barsU.length) for (const [b, t] of reh) if (F.newi[b] == null) {
        const tb = order[b][0], m = (F.marks[tb] = F.marks[tb] || {});
        if (m.reh && !m.reh.split(' · ').includes(t)) m.reh += ' · ' + t; else if (!m.reh) m.reh = t;
      }
      res.folded = toSong(F.ev, F.bars, F.chords, meta, F.marks);
      res.nBarsOut = F.bars.length;
      res.order = order;
      res.map = order.length === barsU.length ? order.map(([b, pass]) => ({ bar: b, pass })) : barsU.map((_, i) => F.keep[i] ? { bar: F.newi[i], pass: 1 } : { bar: null, pass: 2 });
      res.orderOk = order.length === barsU.length;
      if (!res.orderOk) { evFull=ev; unifiedBars=[]; res.folded=null; res.map=barsU.map((_,bar)=>({bar,pass:1})); res.nBarsOut=barsU.length; }
      if (!res.orderOk) log(`  ⚠ 펼친 연주 순서 ${order.length}마디 ≠ 원래 ${barsU.length}마디`);
      res.keep = F.keep;
    } else if (style !== 'none' && sb.length) log(`⑥ 되돌이표: 기준(${pct(thr)})을 넘고 가사 배치까지 맞는 반복 구간이 없어 처음부터 끝까지 펼쳐 씀`);
    if (reh.length) log('  연습기호: ' + (res.folded ? Object.entries(res.folded.marks).filter(([, m]) => m.reh).map(([b, m]) => `${m.reh}(${+b + 1}마디)`) : reh.map(([b, t]) => `${t}(${b + 1}마디)`)).join(', '));
    // 못갖춘마디(앞 마디 끝에서 시작하는 가사)가 있는 구간: 이름표를 그 첫 음 위로 옮김 → 가사가 구간 이름보다 앞에 나와 보이지 않게
    const pickOf = {};
    for (const [si, b] of sb) {
      if (!secs[si].label || !secs[si].lines.length || b < 1) continue;
      const ly = ev.filter(e => e.sec === si && e.ly && !e.inst); if (!ly.length) continue;
      const u0 = Math.min(...ly.map(e => e.u0));
      if (u0 < barsU[b][0] && u0 >= barsU[b - 1][0]) pickOf[b] = u0 - barsU[b - 1][0];
    }
    const movePick = (marks, toNew) => {
      for (const [b, off] of Object.entries(pickOf)) {
        const nb = toNew(+b), pb = toNew(+b - 1);
        if (nb == null || pb == null || pb !== nb - 1 || !marks[nb] || !marks[nb].reh) continue;
        const m = marks[nb], pm = (marks[pb] = marks[pb] || {});
        if (pm.bwd || pm.endStop || pm.rehPick) continue;
        pm.rehPick = { label: m.reh, u: off }; delete m.reh; moved.push(`${pm.rehPick.label}(${pb + 1}마디 끝 첫 음)`);
      }
    };
    let moved = [];
    movePick(flatMarks, b => b);
    if (res.folded) { moved = []; const ni = []; let c = 0; res.keep.forEach(k => ni.push(k ? c++ : null)); movePick(res.folded.marks, b => ni[b]); }
    if (moved.length) log('  못갖춘마디로 시작하는 구간은 이름을 첫 음 위에 붙임: ' + moved.join(', '));
    res.flat = toSong(evFull, barsU, chords, meta, flatMarks);
    res.unifiedBars = unifiedBars;
    res.evFull = evFull;
    return res;
  }

  // =============================================================== 음원 ↔ 악보 맞추기 (음원 + MusicXML)
  /** H: 음원 분석(박·코드), aNotes: 음원 멜로디 [{on,off,pitch}] (초), ev: 악보 음표(u), meter, fileBpm
      → {mul, off, score, beatsPerBar, toTime(u), toU(t)} 악보 박 q 는 음원 박 q*mul+off 에 놓임 */
  function alignAudio(H, aNotes, ev, meter, fileBpm) {
    const grid = DSP.makeGrid(H.beats);
    const ratio = fileBpm ? H.bpm / fileBpm : 1;
    const mul = !fileBpm ? 1 : ratio > 1.45 ? 2 : ratio < 0.7 ? 0.5 : 1;
    const R4 = 4, nb = H.beats.length, bins = new Int32Array((nb + 16) * R4);
    const sv = ev.filter(e => !e.inst);
    const lo = Math.min(...sv.map(e => e.pm)) - 5;
    for (const n of aNotes) { if (n.pitch < Math.min(lo, 50)) continue; const a = Math.max(0, Math.round(grid.pos(n.on) * R4)), b = Math.min(bins.length - 1, Math.round(grid.pos(n.off) * R4)); for (let k = a; k <= b; k++) bins[k] |= 1 << (n.pitch % 12); }
    const W = sv.map(e => Math.min(4, e.u1 - e.u0)), Q = sv.map(e => e.u0 / 4), PC = sv.map(e => 1 << (e.pm % 12)), tot = W.reduce((s, x) => s + x, 0) || 1;
    const evalAt = (k, off) => {
      let hit = 0;
      for (let i = 0; i < sv.length; i++) {
        const p = Math.round((Q[i] * mul * k + off) * R4);
        for (let d = -2; d <= 2; d++) { const j = p + d; if (j >= 0 && j < bins.length && (bins[j] & PC[i])) { hit += W[i]; break; } }
      }
      return hit / tot;
    };
    // 악보 박 → 음원 박: 늘이기 k(악보 템포가 조금 다를 때) · 시작 위치 off 를 찾음
    const last = sv.length ? Q[Q.length - 1] * mul : 0;
    let best = [-1, 1, 0], second = 0;
    for (let k = 0.94; k <= 1.0601; k += 0.004) for (let off = -Math.round(last); off <= nb; off += 0.5) {
      const sc = evalAt(k, off);
      if (sc > best[0]) { if (Math.abs(off - best[2]) > 2) second = Math.max(second, best[0]); best = [sc, k, off]; }
      else if (Math.abs(off - best[2]) > 2) second = Math.max(second, sc);
    }
    for (let k = best[1] - 0.004; k <= best[1] + 0.004; k += 0.001) for (let off = best[2] - 0.5; off <= best[2] + 0.5; off += 0.125) { const sc = evalAt(k, off); if (sc > best[0]) best = [sc, k, off]; }
    const [score, kk, off] = best;
    return { mul, k: kk, off, score, second, ratio, toTime: u => grid.time((u / 4) * mul * kk + off), toU: t => (grid.pos(t) - off) / (mul * kk) * 4, grid };
  }

  return { partsOf, fromMusicXML, ctxFromSong, audioPrep, soundSim, foldCtx, alignAudio, readXML, readPart, linearize, melismaFit, applyLyrics3, meloBlock, marksToInfo, MEL2, unitsOf };
})();
if (typeof module !== 'undefined') module.exports = Sheet;

/* 멜로디공방 2.2단계 — 곡 구성(Form)
   (1) 사용자가 넣은 가사 + [Intro] [Verse1] [Chorus] … 구간 태그 읽기 (오타·한글 태그 허용)
   (2) 넣은 가사 글자를 Whisper 음절 시각에 맞추기 (글자 단위 DP, 한글은 자모 비슷함으로 점수) — 못 들은 곳은 노래 소리가 나는 시간에 고르게 채움
   (3) 구간 시작 마디(연습기호)
   (4) 반복 구간 찾기 → 되돌이표(‖: :‖ + 1·2번 괄호) / D.S. al Coda 로 접기, 2절 가사는 둘째 줄
   (5) 접힌 악보의 연주 순서 펼치기(③·④) */
'use strict';
const Form = (() => {
  const isH = c => c >= 0xAC00 && c <= 0xD7A3;
  const KEYS = [['intro', 'intro'], ['인트로', 'intro'], ['전주', 'intro'], ['verse', 'verse'], ['벌스', 'verse'], ['절', 'verse'],
    ['prechorus', 'prechorus'], ['프리코러스', 'prechorus'], ['프리', 'prechorus'], ['chorus', 'chorus'], ['코러스', 'chorus'], ['후렴', 'chorus'], ['refrain', 'chorus'], ['hook', 'chorus'], ['훅', 'chorus'],
    ['interlude', 'interlude'], ['간주', 'interlude'], ['solo', 'interlude'], ['솔로', 'interlude'], ['inst', 'interlude'], ['instrumental', 'interlude'], ['break', 'interlude'],
    ['bridge', 'bridge'], ['브릿지', 'bridge'], ['브리지', 'bridge'], ['outro', 'outro'], ['아웃트로', 'outro'], ['후주', 'outro'], ['ending', 'outro'], ['엔딩', 'outro'], ['coda', 'outro']];
  const EN = { intro: 'Intro', verse: 'Verse', prechorus: 'Pre-Chorus', chorus: 'Chorus', interlude: 'Interlude', bridge: 'Bridge', outro: 'Outro' };
  const KO = { intro: '전주', verse: '절', prechorus: '프리코러스', chorus: '후렴', interlude: '간주', bridge: '브릿지', outro: '후주' };
  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  /** 태그 글자 → {kind, num, ko} 또는 null. 'Outlo'·'Pre-chorus'·'Bridge}'·'1절'·'후렴' 모두 알아봄 */
  function classify(raw) {
    const s = String(raw || '').toLowerCase().trim(); if (!s) return null;
    const nm = s.match(/\d+/), num = nm ? +nm[0] : null, ko = /[가-힣]/.test(s);
    const core = s.replace(/[\d\s\-_.:#·,()\[\]{}<>]+/g, '').replace(/번째|번/g, '');
    if (!core) return null;
    for (const [k, v] of KEYS) if (core === k) return { kind: v, num, ko };
    // 2.3: 'Final Chorus' · 'Last Verse' · '마지막 후렴' 처럼 앞에 꾸밈말이 붙은 이름 → 뒤쪽 구간 이름으로 (이름표는 쓴 그대로)
    { const m = core.match(/^(final|last|lastchorus|마지막|끝|repeat|반복|extra|outro)?(prechorus|chorus|verse|bridge|refrain|hook|프리코러스|코러스|후렴|브릿지|브리지)$/);
      if (m && m[1]) { const k = KEYS.find(x => x[0] === m[2]); if (k) return { kind: k[1], num, ko, named: true }; } }
    if (/절$/.test(core) && num) return { kind: 'verse', num, ko: true };
    let best = null, bd = 9;
    for (const [k, v] of KEYS) {
      if (k.length < 4 || /[가-힣]/.test(k) !== /[가-힣]/.test(core)) continue;
      const d = lev(core, k), lim = k.length <= 5 ? 1 : 2;
      if (d <= lim && d < bd) { bd = d; best = { kind: v, num, ko, fuzzy: true }; }
    }
    return best;
  }
  const OPEN = '[({【<（〔', CLOSE = '])}】>）〕';
  /** 한 줄이 태그인지: {tag, rest} 또는 null */
  function tagOf(line) {
    const t = line.trim(); if (!t) return null;
    if (OPEN.includes(t[0])) {
      let k = 1; while (k < t.length && !CLOSE.includes(t[k]) && !OPEN.includes(t[k])) k++;
      const inner = t.slice(1, k).trim(), rest = t.slice(k + 1).trim();
      const c = classify(inner), odd = k >= t.length || !CLOSE.includes(t[k]) || OPEN.indexOf(t[0]) !== CLOSE.indexOf(t[k]);
      if (c || (inner && !/[가-힣]{4,}/.test(inner) && inner.length <= 20 && !rest)) return { tag: inner, c, rest, odd };
      return null;
    }
    const m = t.match(/^([^\[\](){}【】<>]{1,20})[\]\)}】>）〕:]\s*(.*)$/);
    if (m) { const c = classify(m[1]); if (c) return { tag: m[1].trim(), c, rest: m[2] }; }
    if (t.length <= 16) { const c = classify(t.replace(/:$/, '')); if (c && !/[가-힣]{3,}/.test(t.replace(/(프리코러스|아웃트로|인트로|코러스|브릿지|브리지|후렴|전주|간주|후주|솔로|엔딩|벌스|절)/g, ''))) return { tag: t, c, rest: '' }; }
    return null;
  }
  function unitsOf(s) {
    s = s.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');
    const out = []; const re = /[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*|[\uAC00-\uD7A3]/g; let m;
    while ((m = re.exec(s))) out.push(m[0]);
    return out;
  }
  /** 가사 글 → {sections:[{kind,num,label,lines:[[s]],n,instrumental,i0,i1}], units:[{s,sec,line}], hasTags} */
  function parseLyrics(text) {
    const secs = []; let hasTags = false; const cnt = {};
    for (const raw of String(text || '').normalize('NFC').split(/\r?\n/)) {
      const tg = tagOf(raw);
      let lyr = raw;
      if (tg) {
        hasTags = true;
        const c = tg.c || { kind: 'other', num: null, ko: /[가-힣]/.test(tg.tag) };
        secs.push({ kind: c.kind, num: c.num, ko: c.ko, named: !!c.named, tag: tg.tag, lines: [], raw: raw.trim(), fix: !!(tg.c && (tg.c.fuzzy || tg.odd)) || (!tg.c) });
        lyr = tg.rest || '';
      }
      const u = unitsOf(lyr);
      if (!u.length) continue;
      if (!secs.length) secs.push({ kind: 'verse', num: null, ko: false, tag: null, lines: [] });
      secs[secs.length - 1].lines.push(u);
    }
    // 번호 붙이기 · 표시 이름
    const total = {}; secs.forEach(s => total[s.kind] = (total[s.kind] || 0) + 1);
    const units = [];
    secs.forEach((s, si) => {
      cnt[s.kind] = (cnt[s.kind] || 0) + 1;
      if (s.num == null && s.kind === 'verse' && s.tag) s.num = cnt[s.kind];
      s.n = s.lines.reduce((a, l) => a + l.length, 0); s.instrumental = s.n === 0;
      if (!s.tag) s.label = null;
      else if (s.kind === 'other' || s.named) s.label = s.tag.replace(/\s+/g, ' ').trim();
      else if (s.ko) s.label = s.kind === 'verse' ? `${s.num || cnt[s.kind]}절` : KO[s.kind] + (s.num && total[s.kind] > 1 ? ' ' + s.num : '');
      else s.label = EN[s.kind] + (s.kind === 'verse' || (s.num && total[s.kind] > 1) ? ' ' + (s.num || cnt[s.kind]) : '');
      s.i0 = units.length;
      s.lines.forEach((l, li) => l.forEach(x => units.push({ s: x, sec: si, line: li })));
      s.i1 = units.length;
    });
    const fixes = secs.filter(s => s.fix && s.raw).map(s => `${s.raw} → ${s.label || s.tag}` + (s.kind === 'other' ? ' (모르는 이름, 그대로 사용)' : ''));
    return { sections: secs, units, hasTags, fixes };
  }
  // ---------------- 글자 ↔ Whisper 음절 맞추기
  function jamo(ch) { const c = ch.codePointAt(0) - 0xAC00; return [Math.floor(c / 588), Math.floor((c % 588) / 28), c % 28]; }
  function subCost(a, b) {
    if (a === b) return 0;
    if (a.length === 1 && b.length === 1 && isH(a.codePointAt(0)) && isH(b.codePointAt(0))) {
      const x = jamo(a), y = jamo(b);
      return Math.max(0.15, 1 - 0.45 * (x[1] === y[1]) - 0.3 * (x[0] === y[0]) - 0.1 * (x[2] === y[2]));
    }
    return a.replace(/’/g, "'").toLowerCase() === b.replace(/’/g, "'").toLowerCase() ? 0 : 1;
  }
  /** units [{s}], syl [{s,t0,t1}] → pairs [[ui, si, cost]] (순서 유지 편집거리) */
  function alignText(units, syl, positions = null) {
    const n = units.length, m = syl.length, W = m + 1;
    // Keep text edit distance the primary objective. Use integer costs to
    // resolve genuinely equal paths deterministically, and only then use
    // relative voiced time to distinguish identical repeated lyric phrases.
    let D = new Int32Array(W), nextD = new Int32Array(W);
    let T = new Float64Array(W), nextT = new Float64Array(W);
    const B = new Uint8Array((n + 1) * W), DEL = 90, INS = 80;
    for (let j = 1; j <= m; j++) { D[j] = j * INS; B[j] = 2; }
    for (let i = 1; i <= n; i++) {
      nextD[0] = i * DEL; nextT[0] = 0; B[i * W] = 1;
      for (let j = 1; j <= m; j++) {
        let best = D[j - 1] + Math.round(100 * subCost(units[i - 1].s, syl[j - 1].s)), b = 0;
        let tie = T[j - 1] + (Number.isFinite(positions?.[j - 1]) ? Math.abs((i - 0.5) / n - positions[j - 1]) : 0);
        const d = D[j] + DEL;
        if (d < best || (d === best && T[j] < tie - 1e-10)) { best = d; tie = T[j]; b = 1; }
        const ins = nextD[j - 1] + INS;
        if (ins < best || (ins === best && nextT[j - 1] < tie - 1e-10)) { best = ins; tie = nextT[j - 1]; b = 2; }
        nextD[j] = best; nextT[j] = tie; B[i * W + j] = b;
      }
      [D, nextD] = [nextD, D]; [T, nextT] = [nextT, T];
    }
    const pairs = []; let i = n, j = m;
    while (i > 0 || j > 0) {
      const b = B[i * W + j];
      if (i > 0 && j > 0 && b === 0) { pairs.push([i - 1, j - 1, subCost(units[i - 1].s, syl[j - 1].s)]); i--; j--; }
      else if (i > 0 && (j === 0 || b === 1)) i--; else j--;
    }
    return pairs.reverse();
  }
  /** 넣은 가사 글자마다 시각 정하기. voiced: 노래 소리 구간 [[on,off]] (멜로디 음표). → [{s,t0,t1,anch,sec,line,ui}] */
  function timeUnits(units, syl, voiced, opts = {}) {
    const n = units.length, T = units.map((u, ui) => ({ ...u, ui, t0: null, anch: false }));
    let nAnch = 0;
    // Exclude invalid ASR timings before choosing trusted lyric anchors.
    syl = (syl || []).filter(s => s && typeof s.s === 'string' && Number.isFinite(s.t0) && Number.isFinite(s.t1) && s.t0 >= 0 && s.t1 >= s.t0);
    // Union valid sounding intervals: overlapping notes must not count twice.
    const V = [];
    for (const [a, b] of (voiced || []).filter(v => Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) && v[0] >= 0 && v[1] > v[0]).sort((a, b) => a[0] - b[0])) {
      const last = V[V.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b); else V.push([a, b]);
    }
    // Map recognition timestamps onto cumulative voiced time, excluding
    // instrumental gaps. This is a *tie-breaker*, never a text override.
    const active = V.reduce((sum, [a, b]) => sum + b - a, 0);
    const positions = active > 0 ? syl.map(u => {
      const mid = (u.t0 + u.t1) / 2;
      const elapsed = V.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(mid, b) - a), 0);
      return Math.max(0, Math.min(1, elapsed / active));
    }) : null;
    if (syl.length) {
      const pairs = alignText(units, syl, positions).filter(p => p[2] <= 0.55);
            // 외톨이 짝은 버림: 글자·음절이 둘 이상 연달아 맞고 그중 하나는 똑같은 글자인 줄기만 기준점 (흔한 글자 '가' 하나가 엉뚱한 곳에 붙는 것 막기)
      const runs = []; let cur = [];
      for (const p of pairs) { const l = cur[cur.length - 1]; if (l && p[0] === l[0] + 1 && p[1] === l[1] + 1) cur.push(p); else { if (cur.length) runs.push(cur); cur = [p]; } }
      if (cur.length) runs.push(cur);
      for (const r of runs) {
        if (r.length < 2 || !r.some(p => p[2] === 0)) continue;
        for (const p of r) { const s = syl[p[1]]; T[p[0]].t0 = s.t0; T[p[0]].t1 = s.t1; T[p[0]].anch = true; nAnch++; }
      }
      // 시각이 거꾸로 가는 기준점 정리
      let last = -1; for (const u of T) if (u.anch) { if (u.t0 < last) { u.anch = false; u.t0 = null; nAnch--; } else last = u.t0; }
    }
    const vAt = (a, b) => { const segs = []; for (const [x, y] of V) { const s = Math.max(a, x), e = Math.min(b, y); if (e > s + 0.02) segs.push([s, e]); } return segs; };
    const place = (idx, a, b) => { // idx 글자들을 [a,b] 안 노래 소리 시간에 고르게
      if (!idx.length) return;
      b = Math.max(a, b);
      const segs = vAt(a, b), tot = segs.reduce((s, x) => s + x[1] - x[0], 0);
      idx.forEach((ui, q) => {
        const f = (q + 0.5) / idx.length;
        let t;
        if (tot > 0.05 * idx.length) { let r = f * tot; t = segs[segs.length - 1][1]; for (const [s, e] of segs) { if (r <= e - s) { t = s + r; break; } r -= e - s; } }
        else t = a + f * (b - a);
        T[ui].t0 = t; T[ui].t1 = t + Math.min(0.4, (b - a) / idx.length);
      });
    };
    const anchors = T.filter(u => u.anch);
    const songA = V.length ? V[0][0] : 0, songB = V.length ? V[V.length - 1][1] : (opts.dur || 0);
    if (!anchors.length) {
      // 받아쓰기 없음: 구간·줄 단위로 노래 소리 시간에 차례대로 나눔
      place(T.map(u => u.ui), songA, songB);
    } else {
      // 빈 곳의 글자: 앞 기준점과 같은 줄이면 앞에 붙이고, 뒤 기준점과 같은 줄이면 뒤에 붙이고, 그 사이 줄(통째로 못 들은 줄)은 가운데 노래 소리에 고르게
      const grp = u => u.sec * 1000 + u.line, SYL = opts.syl ?? 0.45;
      const fillGap = (gap, prev, next) => {
        // A whole unrecognized earlier/later line (e.g. the other chorus)
        // needs the full remaining voiced window, not the short same-line
        // interpolation limit. Otherwise it collapses into the anchor's gap.
        const earlierLine = !prev && next && gap.some(i => grp(T[i]) !== grp(next));
        const laterLine = !next && prev && gap.some(i => grp(T[i]) !== grp(prev));
        let a = prev ? (laterLine ? Math.max(prev.t0 + 0.12, prev.t1) : prev.t0 + 0.12) : earlierLine ? songA : Math.max(songA, next.t0 - Math.max(4, gap.length * 0.8));
        let b = next ? next.t0 - 0.05 : laterLine ? songB : Math.min(songB, prev.t0 + Math.max(4, gap.length * 0.8));
        // Close anchors can leave less time than our normal padding. Use the
        // real anchor window rather than reversing time or shifting anchors.
        if (b < a) {
          a = prev ? prev.t0 : Math.min(songA, next.t0);
          b = next ? next.t0 : Math.max(songB, prev.t0);
          b = Math.max(a, b);
        }
        if (opts.plainGap) { place(gap, a, b); return; }
        const L = gap.filter(i => prev && grp(T[i]) === grp(prev)), R = gap.filter(i => next && grp(T[i]) === grp(next) && !(prev && grp(T[i]) === grp(prev)));
        const M = gap.filter(i => !L.includes(i) && !R.includes(i));
        let a2 = a, b2 = b;
        if (L.length) { a2 = Math.min(b, a + L.length * SYL + 0.3); place(L, a, a2); }
        if (R.length) { b2 = Math.max(a2, b - R.length * SYL - 0.3); place(R, b2, b); }
        place(M, a2, b2);
      };
      let prev = null; let gap = [];
      for (const u of T) {
        if (!u.anch) { gap.push(u.ui); continue; }
        if (gap.length) { fillGap(gap, prev, u); gap = []; }
        prev = u;
      }
      if (gap.length) fillGap(gap, prev, null);
    }
    // Equality is safer than inventing time past a trusted anchor when there
    // are more syllables than available attacks. Keep durations nonnegative.
    for (let i = 0; i < n; i++) {
      if (i && T[i].t0 < T[i - 1].t0) T[i].t0 = T[i - 1].t0;
      T[i].t1 = Math.max(T[i].t0, T[i].t1);
    }
    return { units: T, anchored: nAnch };
  }
  // ---------------- 구간 시작 마디
  /** song.notes(16분 단위, sylIdx 붙은 음표), parsed sections → [{si,bar,label,kind,num,instrumental}] (0부터 센 마디) */
  function sectionBars(song, P) {
    const barLen = (song.meter || 4) * 4, out = [];
    let prevEnd = null, prevEndBar = null;
    const notesBy = si => song.notes.filter(n => n.sylIdx != null && P.units[n.sylIdx] && P.units[n.sylIdx].sec === si);
    P.sections.forEach((s, si) => {
      let bar = null;
      if (!s.instrumental) {
        const ns = notesBy(si); if (!ns.length) return;
        const u0 = ns[0].u0; bar = Math.floor(u0 / barLen); if (u0 % barLen > barLen / 2) bar++;
        prevEnd = Math.max(...ns.map(n => n.u1)); var endBar = Math.floor(ns[ns.length - 1].u0 / barLen) + 1; prevEndBar = endBar;
      } else if (si === 0) bar = 0;
      else if (prevEnd != null) bar = prevEndBar; // 앞 구간 마지막 가사 음이 시작한 마디의 다음 마디 (길게 끄는 끝음은 간주 안으로 들어가도 됨)
      else return;
      if (!s.label && !s.instrumental) { if (bar != null) out.push({ si, bar, label: null, kind: s.kind, num: s.num, instrumental: false, hidden: true }); return; }
      while (out.length && out[out.length - 1].bar >= bar) { // 같은 마디에 두 구간: 뒤 것(가사 구간)이 이김
        const last = out[out.length - 1]; if (last.instrumental || last.bar > bar) out.pop(); else { bar = null; break; }
      }
      if (bar != null) out.push({ si, bar, label: s.label, kind: s.kind, num: s.num, instrumental: s.instrumental, end: s.instrumental ? null : endBar });
    });
    return addInstrumental(song, out);
  }
  // ---------------- 2.4단계: 전주·간주·후주 (가사 없는 반주 구간) 자동 표시
  /** 노래(가사) 없는 마디가 이어지는 곳에 Intro / Interlude / Outro 표시를 더함 (가사 칸에 이미 그 구간 이름이 있으면 그대로).
      marks: sectionBars 결과 또는 [] (구간 이름 없음) → 새 목록. 더한 것은 {si:-1, auto:true, instrumental:true} */
  function addInstrumental(song, marks, o = {}) {
    const barLen = (song.meter || 4) * 4;
    const nBars = Math.max(song.nBars || 0, Math.ceil(Math.max(barLen, ...song.notes.map(n => n.u1), ...(song.chords || []).map(c => c.u + 1)) / barLen));
    // 노래 마디 = 가사 음표가 있는 마디 (o.voice: 목소리만 있는 소리(AI 분리·목소리 파일)면 음표가 2개 이상인 마디도 노래로 봄)
    let sung = song.notes.filter(n => n.lyric && !n.inst);
    const has = new Array(nBars).fill(false);
    if (o.voice) { const c = new Array(nBars).fill(0); for (const n of song.notes) { const b = Math.floor(n.u0 / barLen); if (!n.inst && b >= 0 && b < nBars) c[b]++; } c.forEach((x, b) => { if (x >= 2) has[b] = true; }); if (!sung.length) sung = song.notes.filter(n => !n.inst); }
    if (!sung.length) return marks;
    for (const n of (o.voice ? song.notes.filter(n=>!n.inst) : sung))
      for (let j=Math.max(0,Math.floor(n.u0/barLen)); j<nBars && j*barLen<n.u1; j++) has[j]=true;
    const melody=(a,b)=>song.notes.some(n=>n.inst && n.u0>=a*barLen && n.u0<b*barLen);
    const out = marks.slice(), add = (bar, kind) => {
      const label = kind === 'intro' ? 'Intro' : kind === 'outro' ? 'Outro' : 'Interlude';
      out.push({ si: -1, bar, label, kind, num: null, instrumental: true, auto: true });
    };
    const instAt = (a, b) => marks.some(m => m.instrumental && m.bar >= a && m.bar <= b);
    const first = has.indexOf(true), last = has.lastIndexOf(true);
    // 전주: 첫 노래 마디 앞에 노래 없는 마디가 2마디 이상 (첫 노래가 앞 마디 끝 못갖춘마디면 그 마디는 빼고 셈)
    const firstU = Math.min(...sung.map(n => n.u0)), entry = (firstU % barLen) >= barLen / 2 ? first + 1 : first;
    if ((entry >= 2 || (first>=1 && melody(0,first))) && !instAt(0, 0) && !marks.some(m => m.bar === 0)) add(0, 'intro');
    // 간주: 노래 마디 사이에 노래 없는 마디가 4마디 이상 (o.minGap)
    const minGap = o.minGap || 4;
    let b = first;
    while (b <= last) {
      if (has[b]) { b++; continue; }
      let e = b; while (e <= last && !has[e]) e++;
      const len = e - b;   // [b, e) 노래 없는 마디
      if ((len >= minGap || (!o.minGap && len>=2 && melody(b,e))) && !instAt(b, e - 1)) {
        // 다음 노래의 못갖춘 시작이 e-1 마디 끝에 있으면 그 마디는 노래 쪽
        add(b, 'interlude');
      }
      b = e;
    }
    // 후주: 마지막 노래 마디 뒤에 2마디 이상
    // (가사 칸 마지막 노래 구간이 이미 Outro면 그 뒤 반주는 따로 이름을 붙이지 않음)
    const lastSung = marks.filter(m => !m.instrumental).pop();
    if (nBars - 1 - last >= 2 && !instAt(last + 1, nBars - 1) && !(lastSung && lastSung.kind === 'outro')) add(last + 1, 'outro');
    out.sort((x, y) => x.bar - y.bar || (x.auto ? -1 : 1));
    // 같은 마디에 둘이면 가사 칸 구간을 남김
    return out.filter((m, k) => !(m.auto && out.some((x, j) => j !== k && x.bar === m.bar && !x.auto)));
  }
  // ---------------- 반복 구간 찾기
  function barNotes(song, b) { const L = (song.meter || 4) * 4; return song.notes.filter(n => n.u0 >= b * L && n.u0 < (b + 1) * L); }
  function barSim(song, b1, b2) {
    const L = (song.meter || 4) * 4, A = barNotes(song, b1), B = barNotes(song, b2);
    if (!A.length && !B.length) return null;
    if (!A.length || !B.length) return 0;
    const used = new Set(); let h = 0;
    for (const x of A) {
      const px = x.u0 - b1 * L;
      const y = B.find((y, k) => !used.has(k) && Math.abs(y.u0 - b2 * L - px) <= 1 && ((y.pitch - x.pitch) % 12 + 12) % 12 === 0);
      if (y) { used.add(B.indexOf(y)); h++; }
    }
    return h / Math.max(A.length, B.length);
  }
  function blockSim(song, a, b, L) {
    const v = []; for (let k = 0; k < L; k++) v.push(barSim(song, a + k, b + k));
    const real = v.filter(x => x != null);
    return { sim: real.length >= Math.max(1, L / 2) ? real.reduce((s, x) => s + x, 0) / real.length : 0, bars: v };
  }
  /** 2절 가사 옮기기: block2 의 가사 음표 → 같은 자리 block1 음표. fit = 옮긴 비율 */
  function lyricMap(song, a, b, L) {
    const barLen = (song.meter || 4) * 4, map = new Map(); let tot = 0, ok = 0, same = 0;
    for (let k = 0; k < L; k++) {
      const A = barNotes(song, a + k), B = barNotes(song, b + k).filter(n => n.lyric);
      const used = new Set();
      for (const y of B) {
        tot++;
        const py = y.u0 - (b + k) * barLen;
        let best = null, bd = 9;
        for (const x of A) { if (used.has(x)) continue; const d = Math.abs(x.u0 - (a + k) * barLen - py); if (d <= 2 && d < bd) { bd = d; best = x; } }
        if (best) { used.add(best); map.set(best, y.lyric); ok++; if (best.lyric === y.lyric) same++; }
      }
    }
    return { map, fit: tot ? ok / tot : 1, tot, ok, same };
  }
  const pct = x => Math.round(x * 100) + '%';
  /** 반복 접기 계획. marks: sectionBars 결과(태그가 있을 때) 또는 null(선율 닮음으로 찾기). → {plans:[...], log:[한국어 줄]} */
  function findRepeats(song, marks, opt = {}) {
    const thr = opt.thr ?? 0.8, fitThr = opt.fitThr ?? 0.9, dsMin = opt.dsMin ?? 8, barLen = (song.meter || 4) * 4;
    const nBars = Math.max(song.nBars || 0, Math.ceil(Math.max(barLen, ...song.notes.map(n => n.u1)) / barLen));
    const hasLyr = b0 => barNotesRange(b0[0], b0[1]).some(n => n.lyric);
    const barNotesRange = (a, b) => song.notes.filter(n => n.u0 >= a * barLen && n.u0 < b * barLen);
    const log = [], cands = [];
    const name = (a, L) => `${a + 1}~${a + L}마디`;
    if (marks && marks.filter(m => !m.hidden).length >= 2) {
      const ms = marks.filter(m => !m.hidden), st = ms.map(m => m.bar).concat([nBars]);
      const lyr = ms.map((m, i) => !m.instrumental);
      const nm = i => ms[i].label || ms[i].kind;
      for (let i = 0; i < ms.length; i++) {
        if (!lyr[i]) continue;
        for (let w = 1; w <= 4 && i + w <= ms.length; w++) {
          if (!ms.slice(i, i + w).every((m, k) => lyr[i + k])) break;
          // 같은 종류 차례가 뒤에 다시 나오는 곳 (가운데 간주 같은 빈 구간은 건너뜀)
          for (let j = i + w; j + w <= ms.length; j++) {
            if (!lyr[j]) continue;
            if (!ms.slice(j, j + w).every((m, k) => lyr[j + k] && m.kind === ms[i + k].kind)) continue;
            const between = ms.slice(i + w, j), onlyInst = between.every(m => m.instrumental);
            // 블록 끝 = 마지막 구간의 마지막 가사 음표가 있는 마디까지 (뒤따르는 간주·긴 쉼은 빼고), 다음 구간 시작을 넘지 않음
            const endOf = k => Math.min(st[k + 1], Math.max(ms[k].end || st[k + 1], ms[k].bar + 1));
            const a = st[i], L1 = endOf(i + w - 1) - a, b = st[j], L2 = endOf(j + w - 1) - b;
            // 블록 끝 = 다음 구간 시작. 사이에 간주가 있으면 블록1 끝은 간주 시작
            cands.push({ a, L1, b, L2, kind: onlyInst ? 'repeat' : 'ds', desc: `${ms.slice(i, i + w).map((m, k) => nm(i + k)).join('·')} ↔ ${ms.slice(j, j + w).map((m, k) => nm(j + k)).join('·')}`, gapInst: onlyInst ? between.length : 0, w });
          }
        }
      }
    } else {
      // 태그 없음: 선율이 닮은 마디 줄 찾기 (대각선)
      const S = []; for (let i = 0; i < nBars; i++) { S.push([]); for (let j = 0; j < nBars; j++) S[i].push(j > i ? barSim(song, i, j) : null); }
      for (let d = 2; d <= nBars - 2; d++) {
        let i = 0;
        while (i + d < nBars) {
          const v = S[i][i + d];
          if (v == null || v < 0.5 || !barNotes(song, i).some(n => n.lyric || true)) { i++; continue; }
          let j = i, vals = [];
          while (j + d < nBars && (S[j][j + d] == null || S[j][j + d] >= 0.34)) { vals.push(S[j][j + d] ?? 0.5); j++; }
          while (j > i && (S[j - 1][j - 1 + d] == null)) { j--; vals.pop(); } // 끝의 빈 마디는 뺌
          const L = Math.min(j - i, d);
          if (L >= 4 || (L >= 2 && d === L && blockSim(song, i, i + d, L).sim >= 0.98 && lyricMap(song, i, i + d, L).fit === 1)) cands.push({ a: i, L1: L, b: i + d, L2: L, kind: 'auto', desc: `${name(i, L)} ↔ ${name(i + d, L)}`, gapInst: 0 });
          i = Math.max(j, i + 1);
        }
      }
    }
    // 후보 평가
    const ok = [];
    for (const c of cands) {
      let L = c.L1;
      const why = [];
      if (c.L1 !== c.L2) {
        if (Math.abs(c.L1 - c.L2) === 1 && c.kind !== 'auto') { L = Math.min(c.L1, c.L2); why.push(`마디 수 ${c.L1}·${c.L2} → 짧은 ${L}마디로 비교`); }
        else { log.push(`✗ ${c.desc} (${name(c.a, c.L1)} / ${name(c.b, c.L2)}): 마디 수가 달라서(${c.L1}마디 · ${c.L2}마디) 접지 않음`); continue; }
      }
      if (L < 2) { log.push(`✗ ${c.desc}: 너무 짧음 (${L}마디)`); continue; }
      let kind = c.kind;
      let gap = c.b - (c.a + L);
      if (kind === 'auto') kind = gap === 0 ? 'repeat' : (gap <= 8 && !hasLyr([c.a + L, c.b])) ? 'repeat' : 'ds';
      if (kind === 'repeat' && c.kind !== 'auto' && c.L1 > L) gap = c.b - (c.a + L); // 블록1이 1마디 더 길면 그 마디는 1번 괄호로
      if (gap < 0) { log.push(`✗ ${c.desc}: 두 구간이 겹침`); continue; }
      let best = null;
      const eList = kind === 'repeat' ? [0, 1, 2] : [0];
      for (const e of eList) {
        if (kind === 'repeat' && gap > 0 && e === 0) continue; // 사이에 간주가 있으면 1번 괄호에 넣어야 함
        if (L - e < 2) continue;
        const bs = blockSim(song, c.a, c.b, L - e), lm = lyricMap(song, c.a, c.b, L - e);
        const r = { e, sim: bs.sim, fit: lm.fit, lm, bars: bs.bars };
        if (!best || (r.sim >= thr && r.fit >= fitThr && !(best.sim >= thr && best.fit >= fitThr))) best = r;
        if (r.sim >= thr && r.fit >= fitThr) break;
      }
      if (!best) { log.push(`✗ ${c.desc}: 비교할 마디가 모자람`); continue; }
      const head = `${c.desc} (${name(c.a, L)} ↔ ${name(c.b, L)}${gap > 0 ? `, 사이 ${gap}마디` : ''}): 선율 닮음 ${pct(best.sim)}, 2절 가사 자리 ${pct(best.fit)}${best.e ? ` (끝 ${best.e}마디는 괄호로)` : ''}`;
      if (kind === 'ds' && L < dsMin) { log.push(`✗ ${c.desc} (${name(c.a, L)} ↔ ${name(c.b, L)}): ${L}마디뿐이라 D.S. al Coda 로 접으면 오히려 읽기 어려움(${dsMin}마디 이상만)`); continue; }
      if (kind === 'ds' && c.b + L >= nBars) { log.push(`✗ ${head} → 뒤에 남는 마디가 없어 D.S. al Coda 를 쓸 수 없음`); continue; }
      if (best.sim < thr) { log.push(`✗ ${head} → 선율이 충분히 닮지 않음(기준 ${pct(thr)})`); continue; }
      if (best.fit < fitThr) { log.push(`✗ ${head} → 2절 가사가 1절 음표 자리에 잘 안 맞음(기준 ${pct(fitThr)})`); continue; }
      ok.push({ kind, a: c.a, L, b: c.b, e: best.e, gap, sim: best.sim, fit: best.fit, lm: best.lm, head, score: L * best.sim });
    }
    // 겹치지 않게 고르기: 큰 것부터. D.S.는 1개, 되돌이표는 D.S. 시작 전 구간 안에서만
    ok.sort((x, y) => y.score - x.score);
    const plans = [];
    const span = p => [p.a, p.b + p.L];
    for (const p of ok) {
      const [s, e] = span(p);
      let clash = null;
      for (const q of plans) {
        const [s2, e2] = span(q);
        if (p.kind === 'ds' && q.kind === 'ds') { clash = '이미 D.S. 를 썼음'; break; }
        if (p.kind === 'repeat' && q.kind === 'repeat' && s < e2 && s2 < e) { clash = '다른 반복과 겹침'; break; }
        const ds = p.kind === 'ds' ? p : q.kind === 'ds' ? q : null, rp = ds === p ? q : p;
        if (ds && rp.kind === 'repeat') { const [rs, re] = span(rp); if (!(re <= ds.a || (rs >= ds.a + ds.L && re <= ds.b))) { clash = 'D.S. 구간과 겹침'; break; } }
      }
      if (clash) { log.push(`– ${p.head} → 조건은 맞지만 ${clash}`); continue; }
      plans.push(p);
      log.push(`✔ ${p.head} → ${p.kind === 'ds' ? 'D.S. al Coda 로 접음 (𝄋 ' + (p.a + 1) + '마디 · To Coda ' + (p.a + p.L) + '마디 끝 · 𝄌 Coda ' + (p.b + p.L + 1) + '마디)' : '되돌이표로 접음' + (p.e || p.gap ? ' (1·2번 괄호)' : '')}`);
    }
    if (!cands.length) log.push(marks ? '반복되는 같은 이름의 구간이 없어요.' : '선율이 되풀이되는 구간(일반 4마디 이상, 인접한 거의 동일한 구간은 2마디 이상)을 찾지 못했어요.');
    return { plans: plans.sort((x, y) => x.a - y.a), log };
  }
  /** 접기: song(펼친) + plans → {song(접힌), marks:{bar:{...}}, map:[{bar,pass}] (펼친 마디 → 접힌 마디), keep} */
  function fold(song, plans, secMarks) {
    const barLen = (song.meter || 4) * 4;
    const nBars = Math.max(song.nBars || 0, Math.ceil(Math.max(barLen, ...song.notes.map(n => n.u1), ...(song.chords || []).map(c => c.u + 1)) / barLen));
    const keep = Array(nBars).fill(true), srcOf = Array(nBars).fill(null), ly2 = new Map();
    for (const p of plans) {
      if (p.kind === 'repeat') { for (let k = 0; k < p.L - p.e; k++) { keep[p.b + k] = false; srcOf[p.b + k] = { bar: p.a + k, pass: 2 }; } }
      else { for (let k = 0; k < p.L; k++) { keep[p.b + k] = false; srcOf[p.b + k] = { bar: p.a + k, pass: 2 }; } }
      for (const [x, s] of p.lm.map) if (s !== x.lyric || p.kind === 'repeat' || p.lm.same < p.lm.ok) ly2.set(x, s);
    }
    // D.S. 인데 후렴 가사가 1·2번 모두 같으면 둘째 줄은 안 씀
    for (const p of plans) if (p.kind === 'ds' && p.lm.same === p.lm.ok) for (const [x] of p.lm.map) ly2.delete(x);
    const newi = [], marks = {}; let c = 0;
    for (let i = 0; i < nBars; i++) { newi.push(keep[i] ? c : null); if (keep[i]) c++; }
    const mk = i => (marks[i] = marks[i] || {});
    for (const p of plans) {
      if (p.kind === 'repeat') {
        mk(newi[p.a]).fwd = true;
        if (p.e === 0 && p.gap === 0) mk(newi[p.a + p.L - 1]).bwd = true;
        else {
          const s1 = newi[p.a + p.L - p.e] ?? newi[p.a + p.L], e1 = newi[p.b - 1] ?? newi[p.a + p.L - 1];
          mk(s1).endStart = 1; const m = mk(e1); m.endStop = [1, 'stop']; m.bwd = true;
          if (p.e > 0) { mk(newi[p.b + p.L - p.e]).endStart = 2; mk(newi[p.b + p.L - 1]).endStop = [2, 'discontinue']; }
          else { // 2번 괄호에 넣을 마디가 없음: 뒤 첫 마디를 2번 괄호로
            const nx = newi[p.b + p.L]; if (nx != null) { mk(nx).endStart = 2; mk(nx).endStop = [2, 'discontinue']; }
          }
        }
      } else {
        mk(newi[p.a]).segno = true; mk(newi[p.a + p.L - 1]).tocoda = true; mk(newi[p.b - 1]).ds = true; mk(newi[p.b + p.L]).coda = true;
      }
    }
    for (const m of (secMarks || [])) { if (m.label && keep[m.bar] && newi[m.bar] != null) { const x = mk(newi[m.bar]); x.reh = x.reh ? x.reh : m.label; } }
    // 2번 반복으로 접힌 구간 이름 (예: Verse 1 · Verse 2)
    for (const m of (secMarks || [])) if (m.label && !keep[m.bar] && srcOf[m.bar]) { const t = newi[srcOf[m.bar].bar]; if (t != null && marks[t] && marks[t].reh && !marks[t].reh.includes(m.label) && !marks[t].segno) marks[t].reh += ' · ' + m.label; }
    const notes = [], chords = [];
    for (const n of song.notes) {
      const b = Math.floor(n.u0 / barLen); if (!keep[b]) continue;
      const d = (newi[b] - b) * barLen; let u1 = n.u1;
      const be = (b + 1) * barLen; if (u1 > be && (!keep[b + 1] || (marks[newi[b]] && (marks[newi[b]].bwd || marks[newi[b]].ds || marks[newi[b]].tocoda)))) u1 = be;
      // 뒤 마디가 빠지면 이어진 음은 마디 끝에서 자름
      let e = u1; for (let k = b + 1; k * barLen < u1; k++) if (!keep[k]) { e = k * barLen; break; }
      const y = { ...n, u0: n.u0 + d, u1: e + d }; if (ly2.has(n)) y.lyric2 = ly2.get(n); notes.push(y);
    }
    for (const ch of (song.chords || [])) { const b = Math.floor(ch.u / barLen); if (b < nBars && keep[b]) chords.push({ ...ch, u: ch.u + (newi[b] - b) * barLen }); }
    const map = []; for (let i = 0; i < nBars; i++) map.push(keep[i] ? { bar: newi[i], pass: 1 } : { bar: newi[srcOf[i].bar], pass: srcOf[i].pass });
    return { song: { ...song, notes, chords, nBars: c, marks }, marks, map, keep, nBarsIn: nBars, nBarsOut: c };
  }
  /** 마디 정보 [{fwd,bwd,times,ending:Set|null,segno,coda,tocoda,ds,dc,fine}] → 연주 순서 [[마디, 몇 번째]] (D.S./D.C. 뒤엔 되돌이표 안 하고 마지막 괄호만) */
  function playbackOrder(info) {
    const N = info.length;
    for (let i = 0; i < N; i++) { const f = info[i]; if (f.ending) { let k = i, mx = 0; while (k < N && (info[k].ending || k === i)) { if (info[k].ending) mx = Math.max(mx, ...info[k].ending); k++; } f.lastEnding = f.ending.includes(mx); } }
    const segno = Math.max(0, info.findIndex(x => x.segno)), coda = info.findIndex(x => x.coda);
    const order = [], done = {}, seen = {}; let i = 0, start = 0, pas = 1, guard = 0, jumped = false;
    while (i < N && guard++ < 20000) {
      const f = info[i];
      if (jumped) {
        if (f.ending && !f.lastEnding) { i++; continue; }
        seen[i] = (seen[i] || 0) + 1; order.push([i, seen[i]]);
        if (f.fine) break;
        if (f.tocoda && coda > i) { i = coda; continue; }
        i++; continue;
      }
      if (f.fwd && !(order.length && order[order.length - 1][0] > i)) { if (start !== i) { start = i; pas = 1; } }
      if (f.ending && !f.ending.includes(pas)) { i++; continue; }
      order.push([i, pas]); seen[i] = (seen[i] || 0) + 1;
      // 마지막 괄호(2번)가 끝나면 반복 회차를 1로 되돌림 (뒤 마디 가사는 1절 줄)
      if (f.ending && !f.bwd && pas > 1 && (i + 1 >= N || !info[i + 1].ending)) { pas = 1; start = i + 1; i++; continue; }
      if (f.bwd) { const n = done[i] || 1; if (n < (f.times || 2)) { done[i] = n + 1; pas++; i = start; continue; } done[i] = 1; pas = 1; start = i + 1; }
      if (f.ds || f.dc) { jumped = true; i = f.ds ? segno : 0; continue; }
      i++;
    }
    return order;
  }
  return { classify, tagOf, parseLyrics, alignText, timeUnits, sectionBars, addInstrumental, barSim, blockSim, findRepeats, fold, playbackOrder, lev };
})();
if (typeof module !== 'undefined') module.exports = Form;


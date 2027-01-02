/* Songscription 수준 인터랙티브 악보 작성·피아노롤·가사·코드·되돌이표 편집기 + Annie AI 어시스턴트 */
'use strict';
const AnnieEditor = (() => {
  const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const DURS = [
    { u: 16, label: '온',   sym: '𝅝' },
    { u: 12, label: '점2분', sym: '𝅗𝅥.' },
    { u: 8,  label: '2분',  sym: '𝅗𝅥' },
    { u: 6,  label: '점4분', sym: '♩.' },
    { u: 4,  label: '4분',  sym: '♩' },
    { u: 3,  label: '점8분', sym: '♪.' },
    { u: 2,  label: '8분',  sym: '♪' },
    { u: 1,  label: '16분', sym: '♬' },
  ];
  const KEYS = [
    { label: 'C 장조',  fifths: 0,  mode: 'major' },
    { label: 'G 장조 (♯1)',  fifths: 1,  mode: 'major' },
    { label: 'D 장조 (♯2)',  fifths: 2,  mode: 'major' },
    { label: 'A 장조 (♯3)',  fifths: 3,  mode: 'major' },
    { label: 'E 장조 (♯4)',  fifths: 4,  mode: 'major' },
    { label: 'F 장조 (♭1)',  fifths: -1, mode: 'major' },
    { label: 'Bb 장조 (♭2)', fifths: -2, mode: 'major' },
    { label: 'Eb 장조 (♭3)', fifths: -3, mode: 'major' },
    { label: 'Am 단조', fifths: 0,  mode: 'minor' },
    { label: 'Em 단조', fifths: 1,  mode: 'minor' },
    { label: 'Dm 단조', fifths: -1, mode: 'minor' },
  ];
  const FIFTHS_TONIC = { '-5': 1, '-4': 8, '-3': 3, '-2': 10, '-1': 5, '0': 0, '1': 7, '2': 2, '3': 9, '4': 4, '5': 11, '6': 6 };
  const PROGS = {
    pop:   { label: 'I–V–vi–IV (K-Pop/발라드)', deg: [[0, ''], [7, ''], [9, 'm'], [5, '']] },
    jazz:  { label: 'ii–V–I–vi (재즈)',        deg: [[2, 'm7'], [7, '7'], [0, 'maj7'], [9, 'm7']] },
    canon: { label: 'I–V–vi–iii (캐논)',       deg: [[0, ''], [7, ''], [9, 'm'], [4, 'm']] },
    emo:   { label: 'vi–IV–I–V (감성 4코드)',  deg: [[9, 'm'], [5, ''], [0, ''], [7, '']] },
  };
  const QWERTY_MIDI = { a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67, y: 68, h: 69, u: 70, j: 71, k: 72 };

  let curDur = 4;
  let curBar = 0;
  let restCursor = null;
  let selNoteIdx = -1;
  let insertMode = 'append';
  let undoStack = [], redoStack = [];
  let undoOwner = null;
  let previewStop = null;
  let audioCtx = null;
  let keyBound = false;
  let rollHits = [];

  const $ = id => document.getElementById(id);

  function midiName(m) {
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  }

  function playTone(midi, durSec = 0.35) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t = audioCtx.currentTime;
      const f = 440 * Math.pow(2, (midi - 69) / 12);
      const o1 = audioCtx.createOscillator(), o2 = audioCtx.createOscillator(), g = audioCtx.createGain();
      o1.type = 'triangle'; o1.frequency.value = f;
      o2.type = 'sine'; o2.frequency.value = f * 2;
      const g2 = audioCtx.createGain(); g2.gain.value = 0.25;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.28, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + durSec);
      o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(audioCtx.destination);
      o1.start(t); o2.start(t); o1.stop(t + durSec + 0.02); o2.stop(t + durSec + 0.02);
    } catch (_) {}
  }

  let lyricVerse=1;
  function verseText(n,v){
    return (v===1?n.lyric:v===2?n.lyric2:n.lyricN?.[v]) || '';
  }
  function setVerseText(n,v,value){
    if(v===1) n.lyric=value;
    else {
      const text=value==='_'?'\u2027':value;
      if(v===2) n.lyric2=text;
      else if(text) (n.lyricN ||= {})[v]=text;
      else if(n.lyricN) delete n.lyricN[v];
    }
  }
  function focusLyric(idx,v){
    const song=getTargetSong(), n=song?.notes[idx];
    if(!n)return;
    lyricVerse=v;curBar=Math.floor(n.u0/barLenOf(song));selNoteIdx=idx;restCursor=null;
    renderPanel();
    const field=$('aeNotes').querySelector('[data-li="'+idx+'"]');
    field?.scrollIntoView({block:'center'});field?.focus();field?.select();
  }
  function getTargetSong() {
    const S = App.state.t1;
    if (S !== undoOwner) {
      undoOwner = S; lyricVerse=1;
      undoStack = []; redoStack = [];
      curBar = 0;
      restCursor = null;
      selNoteIdx = -1;
      updateUndoBtn();
    }
    if (!S) return null;
    if (!S.shown) S.shown = S.song;
    return S.shown;
  }

  function historyState(song) { return JSON.stringify({song,curBar,restCursor,selNoteIdx}); }
  function snapshot() {
    const song = getTargetSong();
    if (!song) return;
    undoStack.push(historyState(song));
    if (undoStack.length > 40) undoStack.shift();
    redoStack=[]; updateUndoBtn();
  }

  function restoreHistory(from,to,msg) {
    const song=getTargetSong();
    if(!song||!from.length)return;
    to.push(historyState(song));if(to.length>40)to.shift();
    const S=App.state.t1,saved=JSON.parse(from.pop());
    curBar=saved.curBar;restCursor=saved.restCursor;selNoteIdx=saved.selNoteIdx??-1;
    S.shown=saved.song;S.song=saved.song;S.title=saved.song.title||S.title;
    updateUndoBtn();commitRender(msg);
  }
  function undo(){restoreHistory(undoStack,redoStack,'이전 상태로 되돌렸어요.');}
  function redo(){restoreHistory(redoStack,undoStack,'되돌렸던 편집을 다시 적용했어요.');}
  function updateUndoBtn() {
    const b=$('aeUndo'),r=$('aeRedo');
    if(b)b.disabled=!undoStack.length;
    if(r)r.disabled=!redoStack.length;
  }

  async function commitRender(msg) {
    const S = App.state.t1;
    if (!S || !S.shown) return;
    S._edited = true;
    S.song = S.shown;
    S.title = S.shown.title || S.title;
    S.xml = Score.toMusicXML(S.shown);
    if (typeof App.applyEditedSong === 'function') await App.applyEditedSong(S);
    else await App.renderScore(S.xml);
    renderPanel();
    if (msg) setStatus(msg);
  }

  function setStatus(msg) {
    const el = $('aeStatus');
    if (el) el.textContent = msg;
  }

  function barLenOf(song) { return (song.meter || 4) * 4; }
  function nBarsOf(song) {
    const bl = barLenOf(song);
    const lastU = Math.max(bl, ...(song.notes || []).map(n => n.u1), ...(song.chords || []).map(c => c.u + 1));
    return Math.max(song.nBars || 1, Math.ceil(lastU / bl));
  }

  function addNoteAtCursor(midi) {
    const song = getTargetSong();
    if (!song) return;
    snapshot();
    playTone(midi, 0.35);
    const bl = barLenOf(song);
    if (insertMode === 'edit' && selNoteIdx >= 0 && song.notes[selNoteIdx]) {
      song.notes[selNoteIdx].pitch = midi;
      commitRender(`${midiName(midi)} 음정으로 수정했어요.`);
      return;
    }
    let cursor = appendCursor(song);
    curBar = Math.floor(cursor / bl);
    const u1 = Math.min(cursor + curDur, (curBar + 1) * bl);
    song.nBars = Math.max(nBarsOf(song), curBar + 1);
    restCursor = null;
    const note = { u0: cursor, u1, pitch: midi, lyric: '' };
    song.notes.push(note);
    song.notes.sort((a, b) => a.u0 - b.u0);
    selNoteIdx = song.notes.indexOf(note);
    if (u1 >= (curBar + 1) * bl && curBar + 1 < nBarsOf(song)) curBar++;
    commitRender(`${curBar + 1}마디에 ${midiName(midi)} 추가`);
  }

  function appendCursor(song) {
    const bl=barLenOf(song), start=curBar*bl;
    let cursor=Math.max(start, restCursor === null ? start : restCursor);
    // Skip existing notes in the selected bar, including sustained notes.
    for (const n of song.notes) {
      if(n.u0 < start+bl && n.u1 > start) cursor=Math.max(cursor,n.u1);
    }
    // Never insert into an occupied later bar.
    let changed=true;
    while(changed) {
      changed=false;
      for(const n of song.notes) {
        if(n.u0 < cursor+Math.min(curDur,bl-cursor%bl) && n.u1>cursor) {
          cursor=n.u1; changed=true;
        }
      }
    }
    return cursor;
  }
  function addRestAtCursor() {
    const song=getTargetSong(); if(!song) return;
    const bl=barLenOf(song);
    snapshot();
    restCursor=appendCursor(song)+curDur;
    curBar=Math.floor(restCursor/bl);
    if(curBar>=nBarsOf(song)) {
      song.nBars=curBar+1;
      commitRender('쉼표 입력 위치 이동');
    } else renderPanel();
    setStatus('쉼표 '+curDur/4+'박 예약: 다음 음표는 '+(curBar+1)+'마디에 입력됩니다.');
  }

  function tidyScore() {
    const song = getTargetSong(); if (!song) return;
    snapshot();
    song.notes.sort((a, b) => a.u0 - b.u0);
    for (let i = 0; i < song.notes.length - 1; i++) {
      if (song.notes[i].u1 > song.notes[i + 1].u0) {
        song.notes[i].u1 = Math.max(song.notes[i].u0 + 1, song.notes[i + 1].u0);
      }
    }
    song.notes = song.notes.filter(n => n.u1 > n.u0);
    commitRender('겹친 음표와 마디 리듬을 깔끔하게 정리했어요.');
  }
  function deleteSelectedNote() {
    const song = getTargetSong();
    if (!song || selNoteIdx < 0 || !song.notes[selNoteIdx]) return;
    snapshot();
    song.notes.splice(selNoteIdx, 1);
    selNoteIdx = Math.min(selNoteIdx, song.notes.length - 1);
    commitRender('선택한 음표를 삭제했어요.');
  }

  // Only the selected note is changed; the neighbouring melody and lyrics
  // remain untouched. Reject overlaps rather than silently shortening notes.
  function noteTiming(song,index,startQ,durationQ,pitch) {
    const note=song?.notes?.[index],u0=startQ*4,d=durationQ*4,u1=u0+d;
    if(!note||!Number.isInteger(u0)||!Number.isInteger(d)||u0<0||d<1||u1>nBarsOf(song)*barLenOf(song)||!Number.isInteger(pitch)||pitch<0||pitch>127)
      throw new Error('시작·길이는 0.25박 단위이고 곡 범위 안이어야 해요. 음높이는 0~127입니다.');
    if(song.notes.some((n,i)=>i!==index&&n.u0<u1&&n.u1>u0))
      throw new Error('다른 음표와 겹쳐요. 다른 시작 위치 또는 길이를 입력해 주세요.');
    return {...note,u0,u1,pitch};
  }
  function editSelectedTiming(startQ,durationQ,pitch) {
    const song=getTargetSong();
    try {
      if(!song||!song.notes[selNoteIdx])throw new Error('먼저 음표를 선택해 주세요.');
      const edit=noteTiming(song,selNoteIdx,startQ,durationQ,pitch);
      const old=song.notes[selNoteIdx];
      if(old.u0===edit.u0&&old.u1===edit.u1&&old.pitch===edit.pitch)return;
      snapshot();
      song.notes[selNoteIdx]=edit;song.notes.sort((a,b)=>a.u0-b.u0);
      selNoteIdx=song.notes.indexOf(edit);curBar=Math.floor(edit.u0/barLenOf(song));restCursor=null;
      commitRender('선택한 음표의 위치·길이·음높이를 수정했어요.');
    }catch(e){setStatus(e.message);}
  }
  function shiftPitch(delta) {
    const song=getTargetSong(),n=song?.notes[selNoteIdx];
    if(!n)return;
    if(n.pitch+delta<0||n.pitch+delta>127){setStatus('MIDI 음높이 범위를 벗어날 수 없어요.');return;}
    snapshot();n.pitch+=delta;playTone(n.pitch,.3);commitRender('선택한 음표의 음높이를 수정했어요.');
  }

  function applyChordToBar(root, q) {
    const song = getTargetSong();
    if (!song) return;
    snapshot();
    const bl = barLenOf(song), u = curBar * bl;
    song.chords = (song.chords || []).filter(c => Math.abs(c.u - u) > 0.5);
    if (root !== null) song.chords.push({ u, root: (root + 12) % 12, q: q || '' });
    song.chords.sort((a, b) => a.u - b.u);
    commitRender(root === null ? `${curBar + 1}마디 코드 삭제` : `${curBar + 1}마디 코드 ${DSP.pcName(root, song.fifths)}${q} 적용`);
  }

  function songTonic(song) {
    const major = ((Number(song.fifths || 0)*7)%12+12)%12;
    return (major + (song.mode === 'minor' ? 9 : 0))%12;
  }
  function canShift(notes, semi) {
    return Number.isInteger(semi) && notes.every(n => Number.isInteger(n.pitch) && n.pitch+semi>=0 && n.pitch+semi<=127);
  }
  function progressionTonic(song) {
    // Existing progression templates use major-scale degrees; use relative major for minor songs.
    return (songTonic(song) + (song.mode === 'minor' ? 3 : 0)) % 12;
  }
  function chordDegrees(song) {
    return song.mode === 'minor' ? [[0,'m'],[2,'dim'],[3,''],[5,'m'],[7,'m'],[7,'7'],[8,''],[10,'']] : [[0,''],[2,'m'],[4,'m'],[5,''],[7,''],[7,'7'],[9,'m'],[11,'dim']];
  }
  function applyProgression(key) {
    const song = getTargetSong(), p = PROGS[key];
    if (!song || !p) return;
    snapshot();
    const tonic = progressionTonic(song);
    const bl = barLenOf(song), nb = nBarsOf(song);
    song.chords = [];
    for (let b = 0; b < nb; b++) {
      const [deg, q] = p.deg[b % p.deg.length];
      song.chords.push({ u: b * bl, root: (tonic + deg) % 12, q });
    }
    commitRender(`${p.label} 코드 진행을 전체 ${nb}마디에 적용했어요.`);
  }

  function toggleMark(type) {
    const song = getTargetSong();
    if (!song) return;
    snapshot();
    song.marks = song.marks || {};
    const m = (song.marks[curBar] = song.marks[curBar] || {});
    if (type === 'fwd') m.fwd = !m.fwd;
    else if (type === 'bwd') m.bwd = !m.bwd;
    else if (type === 'end1') { m.endStart = m.endStart === 1 ? null : 1; m.endStop = m.endStart ? [1, 'stop'] : null; m.bwd = !!m.endStart; }
    else if (type === 'end2') { m.endStart = m.endStart === 2 ? null : 2; m.endStop = m.endStart ? [2, 'discontinue'] : null; }
    else if (type === 'segno') m.segno = !m.segno;
    else if (type === 'tocoda') m.tocoda = !m.tocoda;
    else if (type === 'ds') m.ds = m.ds ? false : 'D.S. al Coda';
    else if (type === 'coda') m.coda = !m.coda;
    else if (type === 'clear') delete song.marks[curBar];
    commitRender(`${curBar + 1}마디 반복/기호를 업데이트했어요.`);
  }

  // Conservative rhythm cleanup: only fill a one-unit gap between equal pitches
  // within a bar, without crossing a lyric onset or changing note count.
  function tidyRhythm(notes, barLen) {
    const out = notes.map(n => ({...n})).sort((a,b)=>a.u0-b.u0);
    let count = 0;
    for (let i=0; i+1<out.length; i++) {
      const a=out[i], b=out[i+1];
      if (!Number.isFinite(a.u0) || !Number.isFinite(a.u1) || !Number.isFinite(b.u0) || !Number.isFinite(b.u1) || a.u1<=a.u0 || b.u1<=b.u0) continue;
      if (a.pitch !== b.pitch || b.lyric || a.tie || b.tie || a.tieStart || b.tieStop) continue;
      if (b.u0-a.u1 !== 1 || Math.floor(a.u0/barLen)!==Math.floor(b.u0/barLen)) continue;
      if (out.some((n,j)=>j!==i && j!==i+1 && n.u0<b.u0 && n.u1>a.u1)) continue;
      a.u1=b.u0; count++;
    }
    return {notes:out,count};
  }

  function applyBulkLyrics(text) {
    const song = getTargetSong();
    if (!song) return false;
    const toks = Score.lyricTokens(text || '');
    if (!toks.length) { setStatus('적용할 가사 글자가 없어요.'); return false; }
    const sorted = song.notes.slice().sort((a, b) => a.u0 - b.u0);
    if (!sorted.length) { setStatus('먼저 음표를 입력해 주세요.'); return false; }
    if (toks.length > sorted.length) {
      setStatus('가사 '+toks.length+'음절에 음표 '+sorted.length+'개 — 음표가 부족해요. 기존 가사는 변경하지 않았어요.');
      return false;
    }
    snapshot();
    toks.forEach((token, i) => {
      const t = token.t || '';
      sorted[i].lyric = (t === '-' || t === '~' || t === '_') ? '' : t;
    });
    commitRender('가사 '+toks.length+'음절 적용. 나머지 음표의 기존 가사는 유지했어요.');
    return true;
  }

  function playPreview() {
    if (previewStop) { previewStop(); previewStop = null; return; }
    const song = getTargetSong();
    if (!song || !song.notes.length) return;
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const spu = 60 / ((song.bpm || 100) * 4);
    const tBase = audioCtx.currentTime + 0.05;
    const nodes = [];
    for (const n of song.notes) {
      const t0 = tBase + n.u0 * spu, dur = Math.max(0.1, (n.u1 - n.u0) * spu);
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'triangle'; o.frequency.value = 440 * Math.pow(2, (n.pitch - 69) / 12);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
      nodes.push(o);
    }
    const totalSec = Math.max(...song.notes.map(n => n.u1)) * spu + 0.2;
    const timer = setTimeout(() => { previewStop = null; renderPanel(); }, totalSec * 1000);
    previewStop = () => { clearTimeout(timer); nodes.forEach(o => { try { o.stop(); } catch (_) {} }); previewStop = null; renderPanel(); };
    renderPanel();
  }

  function drawPianoRoll(song) {
    const cv = $('aeRoll');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const nb = nBarsOf(song), bl = barLenOf(song), totalU = nb * bl;
    const W = Math.max(cv.parentElement?.clientWidth || 640, nb * 110);
    const H = 136;
    cv.width = W; cv.height = H;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, W, H);

    // Highlight current bar
    const bw = W / nb;
    ctx.fillStyle = 'rgba(59, 130, 246, 0.16)';
    ctx.fillRect(curBar * bw, 0, bw, H);

    // Bar lines + bar numbers + chords
    ctx.font = 'bold 11px sans-serif';
    for (let b = 0; b < nb; b++) {
      const x = b * bw;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(String(b + 1), x + 4, 13);
      const ch = (song.chords || []).find(c => c.u >= b * bl && c.u < (b + 1) * bl);
      if (ch) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillText(DSP.pcName(ch.root, song.fifths) + ch.q, x + 22, 13);
      }
    }

    // Notes
    const pitches = song.notes.map(n => n.pitch);
    const minP = pitches.length ? Math.min(58, ...pitches) - 2 : 56;
    const maxP = pitches.length ? Math.max(76, ...pitches) + 2 : 78;
    const span = Math.max(12, maxP - minP);
    rollHits = [];
    song.notes.forEach((n, idx) => {
      const x = (n.u0 / totalU) * W;
      const w = Math.max(8, ((n.u1 - n.u0) / totalU) * W - 2);
      const y = H - 20 - ((n.pitch - minP) / span) * (H - 42);
      const h = 11;
      const sel = idx === selNoteIdx;
      ctx.fillStyle = sel ? '#f59e0b' : '#22c55e';
      ctx.fillRect(x, y, w, h);
      if (n.lyric) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '11px sans-serif';
        ctx.fillText(n.lyric, x + 1, y - 3);
      }
      rollHits.push({ x, y, w, h, idx, u0: n.u0 });
    });
  }

  // ---------- Annie AI 대화형 악보 어시스턴트 ----------
  function addChat(who, text) {
    const box = $('aeChatLog');
    if (!box) return;
    const d = document.createElement('div');
    d.className = 'ae-msg ' + who;
    d.textContent = text;
    box.appendChild(d);
    box.scrollTop = box.scrollHeight;
  }

  function runAnnieCommand(raw) {
    const q = (raw || '').trim();
    if (!q) return;
    addChat('user', q);
    const song = getTargetSong();
    if (!song) { addChat('annie', '먼저 악보를 만들거나 불러와 주세요.'); return; }

    if (/되돌리|취소|undo/i.test(q)) { undo(); return; }


    // Free local language interpretation for independent layout properties.
    const layoutOps = [];
    for (const part of q.split(/[,;]|그리고|하고|하며|또한/)) {
      const key = /가사/.test(part) ? 'lyrics' : /코드/.test(part) ? 'chords' : /음표|노트|오선|악보/.test(part) ? 'zoom' : null;
      if (!key || !/크기|크게|작게|확대|축소|줄여|키워/.test(part)) continue;
      const m = part.match(/(\d+(?:\.\d+)?)\s*%/);
      const down = /작게|축소|줄여/.test(part), up = /크게|확대|키워/.test(part);
      const old = song.layout?.[key] || 1;
      const v = m ? (up || down ? old * (1 + (down ? -1 : 1) * Number(m[1])/100) : Number(m[1])/100) : old * (down ? 0.9 : 1.1);
      layoutOps.push([key, Math.max(0.6, Math.min(2, v))]);
    }
    if (layoutOps.length) {
      snapshot();
      song.layout = {...song.layout};
      for (const [key,v] of layoutOps) song.layout[key] = v;
      commitRender('악보 표시 크기 수정');
      addChat('annie', layoutOps.map(([k,v]) => ({lyrics:'가사',chords:'코드',zoom:'악보 전체(음표 포함)'}[k]) + ' ' + Math.round(v*100) + '%').join(', ') + '로 조정했어요. 음정과 가사는 그대로 유지했어요.');
      return;
    }

    if (/^(리듬|짧은 쉼표)\s*정리(해\s*줘)?[.!]?$/i.test(q)) {
      const barLen = Number(song.meter)*4;
      if (!Number.isFinite(barLen) || barLen<=0) { addChat('annie','박자 정보를 확인해 주세요.'); return; }
      const result = tidyRhythm(song.notes || [], barLen);
      if (!result.count) { addChat('annie','안전하게 정리할 짧은 쉼표가 없어요. 악보는 그대로 유지했어요.'); return; }
      snapshot();
      song.notes=result.notes;
      selNoteIdx=-1;
      commitRender('짧은 쉼표 '+result.count+'개 정리');
      addChat('annie','같은 음정 사이의 짧은 쉼표 '+result.count+'개를 정리했어요. 음정, 음표 시작 위치, 가사, 코드는 유지했어요. 필요하면 되돌리기를 눌러 주세요.');
      return;
    }

    // Explicit, reversible lead-sheet cleanup. Keep pitch, lyrics, chords and tempo.
    if (/^(리드시트|단선율)\s*(정리|변환)(해\s*줘)?[.!]?$/i.test(q)) {
      const notes = (song.notes || []).slice().sort((a,b) => a.u0-b.u0 || b.pitch-a.pitch || b.u1-a.u1);
      if (!notes.length) { addChat('annie', '정리할 음표가 없어요.'); return; }
      const out = [];
      for (const n of notes) {
        if (!Number.isFinite(n.u0) || !Number.isFinite(n.u1) || n.u1 <= n.u0) continue;
        const last = out[out.length-1];
        if (last && last.u0 === n.u0) continue;
        if (last && last.u1 > n.u0) last.u1 = n.u0;
        out.push({...n});
      }
      if (!out.length) { addChat('annie', '유효한 음표가 없어요.'); return; }
      snapshot();
      song.notes = out;
      selNoteIdx = -1;
      commitRender('리드시트 단선율 정리 완료');
      addChat('annie', '동시에 시작한 음표 중 높은 음을 선택하고 겹친 음표 길이를 정리했어요. 남은 음표의 음정과 가사, 코드, BPM은 유지했어요. 원곡과 비교하고 필요하면 되돌리기를 눌러 주세요.');
      return;
    }
    if (/^(리드시트|단선율)\s*점검(해\s*줘)?[.!]?$/i.test(q)) {
      const notes = (song.notes || []).slice().sort((a,b) => a.u0-b.u0);
      let end = -Infinity, overlaps = 0;
      for (const n of notes) { if (n.u0 < end) overlaps++; end = Math.max(end,n.u1); }
      addChat('annie', '리드시트 점검: 음표 '+notes.length+'개, 겹치는 음표 '+overlaps+'개, 가사 있는 음표 '+notes.filter(n=>n.lyric).length+'개, 코드 '+(song.chords||[]).length+'개. BPM '+song.bpm+'. 악보는 변경하지 않았어요.');
      return;
    }


    if (/분석|무슨\s*키|몇\s*마디|구조/i.test(q)) {
      const nb = nBarsOf(song);
      const key = DSP.keyName({ tonic: songTonic(song), mode: song.mode || 'major' });
      const chs = (song.chords || []).slice(0, 8).map(c => DSP.pcName(c.root, song.fifths) + c.q).join(' → ') || '없음';
      const reps = Object.entries(song.marks || {}).filter(([, m]) => m.fwd || m.bwd || m.ds || m.segno || m.coda).map(([b, m]) => `${+b + 1}마디(${[m.fwd && '‖:', m.bwd && ':‖', m.segno && '𝄋', m.tocoda && 'To Coda', m.ds && 'D.S.', m.coda && '𝄌'].filter(Boolean).join(' ')})`).join(', ') || '없음';
      addChat('annie', `📊 현재 곡 분석: 조성 ${key}, 템포 ${Math.round(song.bpm)} BPM, ${song.meter}/4박자, 총 ${nb}마디 / 음표 ${song.notes.length}개.\n코드 흐름: ${chs}\n반복·되돌이 기호: ${reps}`);
      return;
    }

    if (/전주.*추가|도입부.*추가/i.test(q)) {
      const m = q.match(/(\d+)\s*마디/);
      const addBars = m ? Math.max(1, Math.min(8, +m[1])) : 4;
      const bl = barLenOf(song), shiftU = addBars * bl, originalBars = nBarsOf(song);
      snapshot();
      song.notes.forEach(n => { n.u0 += shiftU; n.u1 += shiftU; });
      song.chords.forEach(c => { c.u += shiftU; });
      const newMarks = {};
      Object.entries(song.marks || {}).forEach(([k, v]) => { newMarks[+k + addBars] = v; });
      newMarks[0] = { ...(newMarks[0] || {}), reh: '전주' };
      song.marks = newMarks;
      song.nBars = originalBars + addBars;
      commitRender(`앞에 전주 ${addBars}마디 추가`);
      addChat('annie', `곡 맨 앞에 전주 ${addBars}마디를 추가하고 기존 음표와 코드를 뒤로 밀었어요.`);
      return;
    }

    if (/후주.*추가|엔딩.*추가/i.test(q)) {
      const m = q.match(/(\d+)\s*마디/);
      const addBars = m ? Math.max(1, Math.min(8, +m[1])) : 2;
      snapshot();
      const nb = nBarsOf(song);
      song.marks = song.marks || {};
      song.marks[nb] = { ...(song.marks[nb] || {}), reh: '후주' };
      song.nBars = nb + addBars;
      commitRender(`뒤에 후주 ${addBars}마디 추가`);
      addChat('annie', `곡 끝에 후주 ${addBars}마디를 추가했어요.`);
      return;
    }

    const scopedOct = q.match(/^(\d+)\s*(?:[~\-–]\s*(\d+)\s*)?마디.*?옥타브\s*(올|높|위|\+|내|낮|아래|-)/);
    if (scopedOct) {
      const a=Number(scopedOct[1]), b=Number(scopedOct[2]||scopedOct[1]), bl=barLenOf(song);
      if(a<1 || b<a || b>nBarsOf(song)) { addChat('annie','마디 범위를 확인해 주세요.'); return; }
      const notes=song.notes.filter(n=>n.u0 >= (a-1)*bl && n.u0 < b*bl);
      const semi=/올|높|위|\+/.test(scopedOct[3])?12:-12;
      if(!notes.length || !canShift(notes,semi)) { addChat('annie','음표가 없거나 MIDI 음역을 벗어나므로 변경하지 않았어요.'); return; }
      snapshot(); notes.forEach(n=>n.pitch+=semi);
      commitRender(a+'~'+b+'마디 옥타브 변경');
      addChat('annie','지정 마디에서 시작하는 음표만 이동했어요. 코드와 가사는 유지했어요.'); return;
    }
    if (/마디/.test(q) && /옥타브/.test(q)) { addChat('annie','예: 2~4마디 옥타브 올려. 악보는 변경하지 않았어요.'); return; }
    if (/옥타브\s*(올|높|위|\+)|옥타브\s*(내|낮|아래|-)/i.test(q)) {
      const up = /올|높|위|\+/i.test(q);
      const semi = up ? 12 : -12;
      if (!canShift(song.notes, semi)) { addChat('annie','MIDI 음역을 벗어나므로 변경하지 않았어요.'); return; }
      snapshot();
      song.notes.forEach(n => { n.pitch += semi; });
      commitRender(`전체 멜로디 ${up ? '+1' : '-1'}옥타브 이동`);
      addChat('annie', `전체 멜로디를 ${up ? '한 옥타브 올렸어요' : '한 옥타브 내렸어요'}.`);
      return;
    }

    const tm = q.match(/(?:템포|bpm|빠르기)\s*(\d{2,3})/i);
    if (tm) {
      snapshot();
      song.bpm = Math.max(40, Math.min(220, +tm[1]));
      commitRender(`템포를 ${song.bpm} BPM으로 바꿨어요.`);
      addChat('annie', `템포를 ${song.bpm} BPM으로 수정해 악보를 다시 그렸어요.`);
      return;
    }

    const trm = q.match(/([+-]\s*\d+)\s*(?:반음|반키|키)|([CDEFGAB][#b]?)\s*(?:키|key|조)/i);
    if (trm) {
      let semi = 0;
      if (trm[1]) semi = parseInt(trm[1].replace(/\s+/g, ''), 10);
      else if (trm[2]) {
        const map = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
        const tgt = map[trm[2][0].toUpperCase() + trm[2].slice(1)];
        const cur = songTonic(song);
        semi = ((tgt - cur + 18) % 12) - 6;
      }
      if (semi !== 0) {
        if (!canShift(song.notes, semi)) { addChat('annie','MIDI 음역을 벗어나므로 변경하지 않았어요.'); return; }
        snapshot();
        song.notes.forEach(n => { n.pitch += semi; });
        song.chords.forEach(c => { c.root = ((c.root + semi) % 12 + 12) % 12; });
        const curTonic = songTonic(song);
        const newTonic = ((curTonic + semi) % 12 + 12) % 12;
        song.fifths = DSP.keyFifths({ tonic: newTonic, mode: song.mode || 'major' });
        commitRender(`${semi > 0 ? '+' : ''}${semi}반음 조옮김 완료`);
        addChat('annie', `${semi > 0 ? '+' : ''}${semi}반음 조옮김(${DSP.keyName({ tonic: newTonic, mode: song.mode || 'major' })})을 악보·코드에 모두 적용했어요!`);
        return;
      }
    }

    const rm = q.match(/(\d+)\s*[~\-–]\s*(\d+)\s*마디.*(?:도돌이|되돌이|반복)/);
    if (rm) {
      const a = Math.max(0, +rm[1] - 1), b = Math.min(nBarsOf(song) - 1, +rm[2] - 1);
      snapshot();
      song.marks = song.marks || {};
      song.marks[a] = { ...(song.marks[a] || {}), fwd: true };
      song.marks[b] = { ...(song.marks[b] || {}), bwd: true };
      commitRender(`${a + 1}~${b + 1}마디 되돌이표(‖: :‖) 적용`);
      addChat('annie', `${a + 1}마디에 ‖: (시작), ${b + 1}마디에 :‖ (끝) 되돌이표를 넣었어요!`);
      return;
    }

    if (/d\.?s\.?|세뇨|코다|되돌이기호/i.test(q)) {
      const nb = nBarsOf(song);
      snapshot();
      song.marks = song.marks || {};
      const segBar = Math.min(curBar, Math.max(0, nb - 3));
      const toCodaBar = Math.max(segBar + 1, Math.min(nb - 2, segBar + 2));
      const dsBar = Math.max(toCodaBar, nb - 2);
      const codaBar = nb - 1;
      song.marks[segBar] = { ...(song.marks[segBar] || {}), segno: true };
      song.marks[toCodaBar] = { ...(song.marks[toCodaBar] || {}), tocoda: true };
      song.marks[dsBar] = { ...(song.marks[dsBar] || {}), ds: 'D.S. al Coda' };
      if (codaBar > dsBar) song.marks[codaBar] = { ...(song.marks[codaBar] || {}), coda: true };
      commitRender(`D.S. al Coda 적용 (${segBar + 1}마디 Segno → ${dsBar + 1}마디 D.S.)`);
      addChat('annie', `${segBar + 1}마디에 Segno(𝄋), ${toCodaBar + 1}마디에 To Coda, ${dsBar + 1}마디에 D.S. al Coda를 적용했어요!`);
      return;
    }

    const lm = q.match(/^가사\s*(?:적용|입력)?[:：]\s*(.+)$/);
    if (lm) {
      const applied = applyBulkLyrics(lm[1]);
      addChat('annie', applied ? '입력하신 가사를 악보 음표에 순서대로 붙였어요!' : '가사를 적용하지 못했어요. 악보 편집 상태 메시지를 확인해 주세요.');
      return;
    }

    if (/코드\s*진행|화성|반주\s*코드/i.test(q)) {
      const key = /재즈|jazz/i.test(q) ? 'jazz' : /캐논/i.test(q) ? 'canon' : /감성/i.test(q) ? 'emo' : 'pop';
      if ((song.chords || []).length && !/교체|덮어쓰|적용/.test(q)) { addChat('annie', PROGS[key].label+' 추천. 기존 코드는 유지했어요. 변경하려면 코드 진행 적용이라고 입력해 주세요.'); return; }
      applyProgression(key);
      addChat('annie', `${PROGS[key].label} 코드 진행을 마디마다 배치했어요!`);
      return;
    }

    addChat('annie', '예시 명령: "C키로 조옮김", "템포 110", "전주 4마디 추가", "1~4마디 도돌이표", "D.S. al Coda 적용", "가사 적용: 이제는 안녕", "코드 진행 추천해줘", "이 곡 분석해줘", "되돌리기"');
  }

  // ---------- UI Rendering ----------
  function buildShell() {
    const host = $('annieStudio');
    if (!host || host.dataset.built === '1') return;
    host.dataset.built = '1';
    host.innerHTML = `
      <div class="ae-wrap">
        <div class="ae-head">
          <div>
            <b>🎼 멜로디공방 리드시트 스튜디오 — 악보 작성 · 피아노롤 · 가사 · 코드 · 되돌이표 · Annie AI</b>
            <div class="ae-status" id="aeStatus">건반 클릭 또는 컴퓨터 키보드(A–K)로 음표를 입력하고, 가사·코드·되돌이표를 바로 편집하세요.</div>
          </div>
          <div class="ae-head-btns">
            <button class="btn" id="aePlayBtn">▶ 편집 악보 미리듣기</button>
            <button class="btn" id="aeUndo" disabled>↶ 되돌리기</button>
            <button class="btn" id="aeRedo" disabled>↷ 다시 실행</button>
          </div>
        </div>

        <div class="ae-meta">
          <label>제목 <input type="text" id="aeTitle" class="ae-input" style="max-width:180px"></label>
          <label>조성 <select id="aeKey"></select></label>
          <label>박자 <select id="aeMeter"><option value="4">4/4</option><option value="3">3/4</option></select></label>
          <label>템포(BPM) <input type="number" id="aeBpm" min="40" max="220" step="1" style="width:72px"></label>
        </div>

        <div class="ae-roll-wrap"><canvas id="aeRoll"></canvas></div>

        <div class="ae-grid">
          <div class="ae-col">
            <div class="ae-sec">
              <span class="ae-lbl">1) 음표 길이(부점 포함) · 마디</span>
              <div class="ae-row" id="aeDurRow"></div>
              <div class="ae-row">
                <button class="btn" id="aeModeBtn">입력 모드: 끝에 추가</button>
                <button class="btn" id="aeRestBtn">쉼표(공간) 이동</button>
                <button class="btn" id="aeAddBar">+ 마디 추가</button>
                <button class="btn" id="aeDelBar">− 마지막 마디</button>
                <button class="btn" id="aeDelNote">선택 음표 삭제</button>
                <button class="btn" id="aeTidyBtn">✨ 악보 자동 정리</button>
                <button class="btn" id="aePitchUp">음정 ▲</button>
                <button class="btn" id="aePitchDn">음정 ▼</button>
              </div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">2) 2옥타브 스텝 피아노 건반 (C4–B5 · 키보드 A–K 단축키 지원)</span>
              <div class="ae-piano" id="aePiano"></div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">3) 마디 선택 &amp; 인라인 음표·가사 편집 (가사 칸에서 Space/Enter → 다음 음표 이동)</span>
              <div class="ae-bars" id="aeBars"></div>
              <label id="aeVerseRow" hidden>가사 편집 <select id="aeVerse"></select> <small>2절부터 _ 입력 시 앞 음절 늘임</small></label>
              <div class="ae-notes" id="aeNotes"></div>
              <div class="ae-row" id="aeExactEdit" hidden>
                <label>곡 시작부터 위치(박) <input class="ae-input" id="aeNoteStart" type="number" min="0" step=".25" style="width:90px"></label>
                <label>길이(박) <input class="ae-input" id="aeNoteDuration" type="number" min=".25" step=".25" style="width:80px"></label>
                <label>MIDI 음높이 <input class="ae-input" id="aeNotePitch" type="number" min="0" max="127" step="1" style="width:75px"></label>
                <button class="btn" id="aeNoteApply">선택 음표 수정</button>
              </div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">4) 원클릭 코드 팔레트 &amp; 진행 프리셋 (현재 선택 마디)</span>
              <div class="ae-row" id="aeChords"></div>
              <div class="ae-row" id="aeProgs"></div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">5) 되돌이표 · D.S. al Coda · 1·2번 괄호 (현재 선택 마디)</span>
              <div class="ae-row" id="aeRepeats"></div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">6) 가사 일괄 적용</span>
              <div class="ae-row">
                <input type="text" id="aeBulkLyr" class="ae-input" placeholder="가사를 입력하고 적용을 누르면 음표 순서대로 붙어요 (예: 이제는 안녕)">
                <button class="btn" id="aeBulkBtn">가사 일괄 적용</button>
              </div>
            </div>
          </div>

          <div class="ae-ai">
            <div class="ae-lbl">🤖 Annie AI 악보 어시스턴트</div>
            <div class="ae-chips" id="aeChips">
              <button class="btn" data-q="이 곡 분석해줘">곡 분석</button>
              <button class="btn" data-q="리드시트 점검">리드시트 점검</button>
              <button class="btn" data-q="리드시트 정리">단선율 정리</button>
              <button class="btn" data-q="리듬 정리">짧은 쉼표 정리</button>
              <button class="btn" data-q="+2반음 올려줘">+2반키</button>
              <button class="btn" data-q="템포 110">템포 110</button>
              <button class="btn" data-q="전주 4마디 추가">+전주 4마디</button>
              <button class="btn" data-q="1~4마디 도돌이표">1~4마디 ‖: :‖</button>
              <button class="btn" data-q="D.S. al Coda 적용">D.S. al Coda</button>
              <button class="btn" data-q="코드 진행 추천해줘">코드 진행</button>
            </div>
            <div class="ae-chatlog" id="aeChatLog">
              <div class="ae-msg annie">안녕하세요! Annie AI예요. 악보 수정(조옮김, 템포, 전주/후주, 도돌이표, D.S. al Coda, 가사, 코드 진행)이나 곡 분석을 말씀해 주세요.</div>
            </div>
            <div class="ae-row">
              <input type="text" id="aeChatIn" class="ae-input" placeholder="예: C키로 조옮김, 전주 4마디 추가, 1~4마디 도돌이표...">
              <button class="big" id="aeChatSend">전송</button>
            </div>
          </div>
        </div>
      </div>
    `;

    // Meta bar bindings
    const ks = $('aeKey');
    KEYS.forEach((k, i) => { const o = document.createElement('option'); o.value = i; o.textContent = k.label; ks.appendChild(o); });
    $('aeTitle').onchange = () => { const s = getTargetSong(); if (!s) return; snapshot(); s.title = $('aeTitle').value.trim() || '제목 없음'; commitRender('제목 수정됨'); };
    ks.onchange = () => { const s = getTargetSong(); if (!s) return; const k = KEYS[+ks.value]; snapshot(); s.fifths = k.fifths; s.mode = k.mode; commitRender(`조성을 ${k.label}로 변경`); };
    $('aeMeter').onchange = () => { const s = getTargetSong(); if (!s) return; snapshot(); s.meter = +$('aeMeter').value; commitRender(`${s.meter}/4박자로 변경`); };
    $('aeBpm').onchange = () => { const s = getTargetSong(); if (!s) return; snapshot(); s.bpm = Math.max(40, Math.min(220, +$('aeBpm').value || 100)); commitRender(`템포 ${s.bpm} BPM 적용`); };

    // Piano Roll click
    $('aeRoll').onclick = ev => {
      const cv = $('aeRoll'), r = cv.getBoundingClientRect();
      const x = (ev.clientX - r.left) * (cv.width / r.width), y = (ev.clientY - r.top) * (cv.height / r.height);
      const hit = rollHits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y - 4 && y <= h.y + h.h + 4);
      const song = getTargetSong();
      if (hit && song) {
        selNoteIdx = hit.idx;
        curBar = Math.floor(hit.u0 / barLenOf(song));
        playTone(song.notes[hit.idx].pitch, 0.25);
        renderPanel();
      } else if (song) {
        curBar = Math.max(0, Math.min(nBarsOf(song) - 1, Math.floor((x / cv.width) * nBarsOf(song))));
        selNoteIdx=-1;restCursor=null;renderPanel();
      }
    };

    // Piano keys C4..B5
    const piano = $('aePiano'), black = new Set([1, 3, 6, 8, 10]);
    for (let m = 60; m <= 83; m++) {
      const b = document.createElement('button');
      b.className = 'ae-key ' + (black.has(m % 12) ? 'blk' : 'wht');
      b.textContent = midiName(m);
      b.onclick = () => addNoteAtCursor(m);
      piano.appendChild(b);
    }

    $('aePlayBtn').onclick = playPreview;
    $('aeUndo').onclick = undo;
    $('aeRedo').onclick = redo;
    $('aeNoteApply').onclick=()=>editSelectedTiming(...['aeNoteStart','aeNoteDuration','aeNotePitch'].map(id=>$(id).value.trim()===''?NaN:Number($(id).value)));
    $('aeModeBtn').onclick = () => {
      insertMode = insertMode === 'append' ? 'edit' : 'append';
      $('aeModeBtn').textContent = insertMode === 'append' ? '입력 모드: 끝에 추가' : '입력 모드: 선택 음표 음정 수정';
    };
    $('aeRestBtn').onclick = addRestAtCursor;
    $('aeAddBar').onclick = () => { const s = getTargetSong(); if (!s) return; snapshot(); s.nBars = nBarsOf(s) + 1; curBar = s.nBars - 1; commitRender(`${s.nBars}마디를 추가했어요.`); };
    $('aeDelBar').onclick = () => {
      const s = getTargetSong(); if (!s) return;
      const nb = nBarsOf(s); if (nb <= 1) return;
      snapshot();
      const cut = (nb - 1) * barLenOf(s);
      s.notes = s.notes.filter(n => n.u0 < cut);
      s.chords = (s.chords || []).filter(c => c.u < cut);
      s.nBars = nb - 1;
      curBar = Math.min(curBar, s.nBars - 1);
      commitRender(`마지막 마디(${nb}마디)를 삭제했어요.`);
    };
    $('aeDelNote').onclick = deleteSelectedNote;
    $('aeTidyBtn').onclick = tidyScore;
    $('aePitchUp').onclick = () => shiftPitch(1);
    $('aePitchDn').onclick = () => shiftPitch(-1);
    $('aeBulkBtn').onclick = () => applyBulkLyrics($('aeBulkLyr').value);

    const repDefs = [
      ['fwd', '‖: 시작'], ['bwd', ':‖ 끝'], ['end1', '1번 괄호'], ['end2', '2번 괄호'],
      ['segno', '𝄋 Segno'], ['tocoda', 'To Coda'], ['ds', 'D.S. al Coda'], ['coda', '𝄌 Coda'], ['clear', '기호 지우기']
    ];
    $('aeRepeats').innerHTML = repDefs.map(([k, l]) => `<button class="btn" data-rep="${k}">${l}</button>`).join('');
    $('aeRepeats').querySelectorAll('[data-rep]').forEach(b => b.onclick = () => toggleMark(b.dataset.rep));

    $('aeProgs').innerHTML = '<span style="font-size:.85rem;color:var(--sub)">진행 프리셋:</span>' + Object.entries(PROGS).map(([k, v]) => `<button class="btn" data-prog="${k}">${v.label}</button>`).join('');
    $('aeProgs').querySelectorAll('[data-prog]').forEach(b => b.onclick = () => applyProgression(b.dataset.prog));

    $('aeChatSend').onclick = () => { const i = $('aeChatIn'); runAnnieCommand(i.value); i.value = ''; };
    $('aeChatIn').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('aeChatSend').click(); } };
    $('aeChips').querySelectorAll('[data-q]').forEach(b => b.onclick = () => runAnnieCommand(b.dataset.q));

    // Global QWERTY step-input shortcut when editing t1
    if (!keyBound) {
      keyBound = true;
      window.addEventListener('keydown', e => {
        const t1 = $('t1');
        if (!t1 || !t1.classList.contains('on')) return;
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (!getTargetSong()) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if(e.shiftKey)redo();else undo(); return; }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); deleteSelectedNote(); return; }
        if (['1', '2', '3', '4', '5'].includes(e.key)) { curDur = [16, 8, 4, 2, 1][+e.key - 1]; renderPanel(); return; }
        const m = QWERTY_MIDI[e.key.toLowerCase()];
        if (m) { e.preventDefault(); addNoteAtCursor(m); }
      });
    }
  }

  function renderPanel() {
    const song = getTargetSong();
    if (!song) return;
    buildShell();
    $('aePlayBtn').textContent = previewStop ? '■ 미리듣기 정지' : '▶ 편집 악보 미리듣기';
    $('aeTitle').value = song.title || '제목 없음';
    $('aeMeter').value = String(song.meter === 3 ? 3 : 4);
    $('aeBpm').value = Math.round(song.bpm || 100);
    const ki = KEYS.findIndex(k => k.fifths === (song.fifths || 0) && k.mode === (song.mode || 'major'));
    $('aeKey').value = String(ki >= 0 ? ki : 0);

    $('aeDurRow').innerHTML = DURS.map(d => `<button class="btn ${curDur === d.u ? 'on' : ''}" data-dur="${d.u}">${d.sym} ${d.label}</button>`).join('');
    $('aeDurRow').querySelectorAll('[data-dur]').forEach(b => b.onclick = () => { curDur = +b.dataset.dur; renderPanel(); });

    const nb = nBarsOf(song);
    if (curBar >= nb) curBar = nb - 1;
    const bl = barLenOf(song);
    $('aeBars').innerHTML = Array.from({ length: nb }, (_, i) => {
      const m = (song.marks || {})[i] || {};
      const tag = [m.fwd && '‖:', m.bwd && ':‖', m.endStart && `${m.endStart}.`, m.segno && '𝄋', m.tocoda && '⊕', m.ds && 'D.S.', m.coda && '𝄌'].filter(Boolean).join('');
      const ch = (song.chords || []).find(c => c.u >= i * bl && c.u < (i + 1) * bl);
      const chTxt = ch ? DSP.pcName(ch.root, song.fifths) + ch.q : '';
      return `<button class="ae-bar ${i === curBar ? 'on' : ''}" data-b="${i}"><b>${i + 1}</b>${chTxt ? `<small>${chTxt}</small>` : ''}${tag ? `<span class="ae-btag">${tag}</span>` : ''}</button>`;
    }).join('');
    $('aeBars').querySelectorAll('[data-b]').forEach(b => b.onclick = () => { curBar = +b.dataset.b; restCursor = null; selNoteIdx=-1; renderPanel(); });

    const s = curBar * bl, e = s + bl;
    const barNotes = song.notes.map((n, idx) => ({ n, idx })).filter(x => x.n.u0 >= s && x.n.u0 < e);
    const verses=new Set([1]);
    for(const n of song.notes){
      if(n.lyric2)verses.add(2);
      for(const k of Object.keys(n.lyricN||{}))if(/^[1-9]\d*$/.test(k))verses.add(+k);
    }
    if(!verses.has(lyricVerse)) lyricVerse=1;
    const picker=$('aeVerse'), verse=lyricVerse;
    picker.replaceChildren(...[...verses].sort((a,b)=>a-b).map(v=>new Option(v+'절',String(v))));
    picker.value=String(verse);$('aeVerseRow').hidden=verses.size<2;
    picker.onchange=()=>{lyricVerse=+picker.value;renderPanel();};
    const notesEl = $('aeNotes');
    if (!barNotes.length) {
      notesEl.innerHTML = `<div class="hint">${curBar + 1}마디가 비어 있어요. 피아노 건반이나 키보드(A–K)를 눌러 음표를 입력해 보세요.</div>`;
    } else {
      notesEl.innerHTML = barNotes.map(({ n, idx }) => `
        <div class="ae-nchip ${idx === selNoteIdx ? 'on' : ''}" data-ni="${idx}">
          <div class="ae-npitch">${midiName(n.pitch)} <small>(${((n.u1 - n.u0) / 4).toFixed(2).replace(/\.00$/, '')}박)</small></div>
          <input type="text" class="ae-nlyr" data-li="${idx}" value="${String(verseText(n,verse)).replace(/^\u2027$/,'_').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}" placeholder="${verse}절 가사">
        </div>
      `).join('');
      notesEl.querySelectorAll('.ae-nchip').forEach(el => {
        el.onclick = ev => {
          if (ev.target.classList.contains('ae-nlyr')) return;
          selNoteIdx = +el.dataset.ni;
          playTone(song.notes[selNoteIdx].pitch, 0.25);
          renderPanel();
        };
      });
      notesEl.querySelectorAll('.ae-nlyr').forEach(inp => {
        inp.onkeydown = ev => {
          if (!ev.isComposing && ev.keyCode !== 229 && (ev.key === ' ' || ev.key === 'Enter')) {
            ev.preventDefault();
            const idx = +inp.dataset.li;
            snapshot();
            setVerseText(song.notes[idx],verse,inp.value.trim());
            commitRender('가사 수정됨').then(() => {
              const next = document.querySelector(`.ae-nlyr[data-li="${idx + 1}"]`);
              if (next) { next.focus(); next.select(); }
            });
          }
        };
        inp.onchange = () => {
          const idx = +inp.dataset.li;
          if (verseText(song.notes[idx],verse).replace(/^\u2027$/,'_') !== inp.value.trim()) {
            snapshot();
            setVerseText(song.notes[idx],verse,inp.value.trim());
            commitRender('가사 수정됨');
          }
        };
      });
    }

    const selected=song.notes[selNoteIdx];
    $('aeExactEdit').hidden=!selected;
    if(selected){$('aeNoteStart').value=selected.u0/4;$('aeNoteDuration').value=(selected.u1-selected.u0)/4;$('aeNotePitch').value=selected.pitch;}
    updateUndoBtn();
    const tonic = songTonic(song);
    const degs = chordDegrees(song);
    $('aeChords').innerHTML = degs.map(([d, q]) => {
      const r = (tonic + d) % 12;
      return `<button class="btn" data-cr="${r}" data-cq="${q}">${DSP.pcName(r, song.fifths)}${q}</button>`;
    }).join('') + `<button class="btn" id="aeChordClr">코드 지우기</button>`;
    $('aeChords').querySelectorAll('[data-cr]').forEach(b => b.onclick = () => applyChordToBar(+b.dataset.cr, b.dataset.cq));
    $('aeChordClr').onclick = () => applyChordToBar(null, '');

    drawPianoRoll(song);
  }

  function mount() {
    renderPanel();
  }

  return { mount, renderPanel, undo, runAnnieCommand, focusLyric };
})();


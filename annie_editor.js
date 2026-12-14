/* Songscription 수준 인터랙티브 악보 작성·가사·코드·되돌이표 편집기 + Annie AI 어시스턴트 */
'use strict';
const AnnieEditor = (() => {
  const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const DURS = [
    { u: 16, label: '온음표', sym: '𝅝' },
    { u: 8,  label: '2분',   sym: '𝅗𝅥' },
    { u: 4,  label: '4분',   sym: '♩' },
    { u: 2,  label: '8분',   sym: '♪' },
    { u: 1,  label: '16분',  sym: '♬' },
  ];
  const FIFTHS_TONIC = { '-5': 1, '-4': 8, '-3': 3, '-2': 10, '-1': 5, '0': 0, '1': 7, '2': 2, '3': 9, '4': 4, '5': 11, '6': 6 };
  const PROGS = {
    pop:    { label: 'I–V–vi–IV (K-Pop/발라드)', deg: [[0, ''], [7, ''], [9, 'm'], [5, '']] },
    jazz:   { label: 'ii–V–I–vi (재즈)',        deg: [[2, 'm7'], [7, '7'], [0, 'maj7'], [9, 'm7']] },
    canon:  { label: 'I–V–vi–iii (캐논)',       deg: [[0, ''], [7, ''], [9, 'm'], [4, 'm']] },
    감성:   { label: 'vi–IV–I–V (감성 4코드)',  deg: [[9, 'm'], [5, ''], [0, ''], [7, '']] },
  };

  let curDur = 4;      // 16th units (4 = quarter note)
  let curBar = 0;      // 0-indexed measure
  let selNoteIdx = -1; // selected note index in song.notes
  let insertMode = 'append'; // 'append' | 'edit'
  let undoStack = [];
  let previewStop = null;
  let audioCtx = null;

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

  function getTargetSong() {
    const S = App.state.t1;
    if (!S) return null;
    if (!S.shown) S.shown = S.song;
    return S.shown;
  }

  function snapshot() {
    const song = getTargetSong();
    if (!song) return;
    undoStack.push(JSON.stringify({
      title: song.title, fifths: song.fifths, mode: song.mode, meter: song.meter, bpm: song.bpm, nBars: song.nBars,
      notes: song.notes, chords: song.chords, marks: song.marks || {}
    }));
    if (undoStack.length > 30) undoStack.shift();
    updateUndoBtn();
  }

  function undo() {
    if (!undoStack.length) { addChat('annie', '되돌릴 이전 작업이 없어요.'); return; }
    const S = App.state.t1;
    const prev = JSON.parse(undoStack.pop());
    Object.assign(S.shown, prev);
    S.song = JSON.parse(JSON.stringify(prev));
    updateUndoBtn();
    commitRender('이전 상태로 되돌렸어요.');
  }

  function updateUndoBtn() {
    const b = $('aeUndo');
    if (b) b.disabled = undoStack.length === 0;
  }

  async function commitRender(msg) {
    const S = App.state.t1;
    if (!S || !S.shown) return;
    // Sync S.song with edited S.shown so exports/t3/t4 reflect edits
    S.song = S.shown;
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
    const barStart = curBar * bl, barEnd = barStart + bl;
    const barNotes = song.notes.filter(n => n.u0 >= barStart && n.u0 < barEnd).sort((a, b) => a.u0 - b.u0);
    let cursor = barNotes.length ? Math.max(...barNotes.map(n => n.u1)) : barStart;
    if (cursor >= barEnd) {
      curBar++;
      if (curBar >= nBarsOf(song)) song.nBars = curBar + 1;
      cursor = curBar * bl;
    }
    const u1 = Math.min(cursor + curDur, (curBar + 1) * bl);
    const note = { u0: cursor, u1, pitch: midi, lyric: '' };
    song.notes.push(note);
    song.notes.sort((a, b) => a.u0 - b.u0);
    selNoteIdx = song.notes.indexOf(note);
    if (u1 >= (curBar + 1) * bl && curBar + 1 < nBarsOf(song)) curBar++;
    commitRender(`${curBar + 1}마디에 ${midiName(midi)} 추가`);
  }

  function addRestAtCursor() {
    const song = getTargetSong();
    if (!song) return;
    const bl = barLenOf(song);
    const barStart = curBar * bl, barEnd = barStart + bl;
    const barNotes = song.notes.filter(n => n.u0 >= barStart && n.u0 < barEnd);
    const cursor = barNotes.length ? Math.max(...barNotes.map(n => n.u1)) : barStart;
    if (cursor + curDur > barEnd) {
      curBar++;
      if (curBar >= nBarsOf(song)) { snapshot(); song.nBars = curBar + 1; commitRender(`${curBar + 1}마디로 이동`); return; }
    }
    // Insert an invisible placeholder rest shift by advancing next note or adding a trailing bar if needed
    setStatus(`쉼표(${curDur / 4}박) 위치 이동 — 다음 음표를 놓을 자리를 비워뒀어요.`);
    if (cursor + curDur >= barEnd) { curBar++; if (curBar >= nBarsOf(song)) { snapshot(); song.nBars = curBar + 1; commitRender('새 마디 추가'); return; } }
    renderPanel();
  }

  function deleteSelectedNote() {
    const song = getTargetSong();
    if (!song || selNoteIdx < 0 || !song.notes[selNoteIdx]) return;
    snapshot();
    song.notes.splice(selNoteIdx, 1);
    selNoteIdx = Math.min(selNoteIdx, song.notes.length - 1);
    commitRender('선택한 음표를 삭제했어요.');
  }

  function shiftPitch(delta) {
    const song = getTargetSong();
    if (!song || selNoteIdx < 0 || !song.notes[selNoteIdx]) return;
    snapshot();
    song.notes[selNoteIdx].pitch = Math.max(36, Math.min(96, song.notes[selNoteIdx].pitch + delta));
    playTone(song.notes[selNoteIdx].pitch, 0.3);
    commitRender(`음정 ${delta > 0 ? '+' : ''}${delta} 반음 이동`);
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

  function applyProgression(key) {
    const song = getTargetSong(), p = PROGS[key];
    if (!song || !p) return;
    snapshot();
    const tonic = FIFTHS_TONIC[String(song.fifths || 0)] ?? 0;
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

  function applyBulkLyrics(text) {
    const song = getTargetSong();
    if (!song) return;
    const toks = Score.lyricTokens(text || '');
    if (!toks.length) { setStatus('적용할 가사 글자가 없어요.'); return; }
    snapshot();
    const sorted = song.notes.slice().sort((a, b) => a.u0 - b.u0);
    sorted.forEach((n, i) => {
      const t = toks[i]?.t || '';
      n.lyric = (t === '-' || t === '~' || t === '_') ? '' : t;
    });
    commitRender(`가사 ${Math.min(toks.length, sorted.length)}음절을 악보 음표에 순서대로 적용했어요.`);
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

    // 1. Undo
    if (/되돌리|취소|undo/i.test(q)) { undo(); return; }

    // 2. Analyze
    if (/분석|무슨\s*키|몇\s*마디|구조/i.test(q)) {
      const nb = nBarsOf(song);
      const key = DSP.keyName({ tonic: FIFTHS_TONIC[String(song.fifths || 0)] ?? 0, mode: song.mode || 'major' });
      const chs = (song.chords || []).slice(0, 8).map(c => DSP.pcName(c.root, song.fifths) + c.q).join(' → ') || '없음';
      const reps = Object.entries(song.marks || {}).filter(([, m]) => m.fwd || m.bwd || m.ds || m.segno || m.coda).map(([b, m]) => `${+b + 1}마디(${[m.fwd && '‖:', m.bwd && ':‖', m.segno && '𝄋', m.tocoda && 'To Coda', m.ds && 'D.S.', m.coda && '𝄌'].filter(Boolean).join(' ')})`).join(', ') || '없음';
      addChat('annie', `📊 현재 곡 분석: 조성 ${key}, 템포 ${Math.round(song.bpm)} BPM, ${song.meter}/4박자, 총 ${nb}마디 / 음표 ${song.notes.length}개.\n코드 흐름: ${chs}\n반복·되돌이 기호: ${reps}`);
      return;
    }

    // 3. Tempo
    const tm = q.match(/(?:템포|bpm|빠르기)\s*(\d{2,3})/i);
    if (tm) {
      snapshot();
      song.bpm = Math.max(40, Math.min(220, +tm[1]));
      commitRender(`템포를 ${song.bpm} BPM으로 바꿨어요.`);
      addChat('annie', `템포를 ${song.bpm} BPM으로 수정해 악보를 다시 그렸어요.`);
      return;
    }

    // 4. Transpose
    const trm = q.match(/([+-]\s*\d+)\s*(?:반음|반키|키)|([CDEFGAB][#b]?)\s*(?:키|key|조)/i);
    if (trm) {
      let semi = 0;
      if (trm[1]) semi = parseInt(trm[1].replace(/\s+/g, ''), 10);
      else if (trm[2]) {
        const map = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
        const tgt = map[trm[2][0].toUpperCase() + trm[2].slice(1)];
        const cur = FIFTHS_TONIC[String(song.fifths || 0)] ?? 0;
        semi = ((tgt - cur + 18) % 12) - 6;
      }
      if (semi !== 0) {
        snapshot();
        song.notes.forEach(n => { n.pitch = Math.max(36, Math.min(96, n.pitch + semi)); });
        song.chords.forEach(c => { c.root = (c.root + semi + 120) % 12; });
        const curTonic = FIFTHS_TONIC[String(song.fifths || 0)] ?? 0;
        const newTonic = (curTonic + semi + 120) % 12;
        song.fifths = DSP.keyFifths({ tonic: newTonic, mode: song.mode || 'major' });
        commitRender(`${semi > 0 ? '+' : ''}${semi}반음 조옮김 완료`);
        addChat('annie', `${semi > 0 ? '+' : ''}${semi}반음 조옮김(${DSP.keyName({ tonic: newTonic, mode: song.mode || 'major' })})을 악보·코드에 모두 적용했어요!`);
        return;
      }
    }

    // 5. Repeat marks ("1~4마디 도돌이표")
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

    // 6. D.S. al Coda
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

    // 7. Lyrics
    const lm = q.match(/^가사\s*(?:적용|입력)?[:：]\s*(.+)$/);
    if (lm) {
      applyBulkLyrics(lm[1]);
      addChat('annie', `입력하신 가사를 악보 음표에 순서대로 붙였어요!`);
      return;
    }

    // 8. Chord progression
    if (/코드\s*진행|화성|반주\s*코드/i.test(q)) {
      const key = /재즈|jazz/i.test(q) ? 'jazz' : /캐논/i.test(q) ? 'canon' : /감성/i.test(q) ? '감성' : 'pop';
      applyProgression(key);
      addChat('annie', `${PROGS[key].label} 코드 진행을 마디마다 배치했어요!`);
      return;
    }

    addChat('annie', '예시 명령: "C키로 조옮김", "템포 110", "1~4마디 도돌이표", "D.S. al Coda 적용", "가사 적용: 이제는 안녕", "코드 진행 추천해줘", "이 곡 분석해줘", "되돌리기"');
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
            <b>🎼 Songscription 스튜디오 — 악보 작성 · 가사 · 코드 · 되돌이표 · Annie AI</b>
            <div class="ae-status" id="aeStatus">마디와 음표를 눌러 바로 편집하거나 피아노 건반으로 음표를 추가하세요.</div>
          </div>
          <div class="ae-head-btns">
            <button class="btn" id="aePlayBtn">▶ 편집 악보 미리듣기</button>
            <button class="btn" id="aeUndo" disabled>↶ 되돌리기</button>
          </div>
        </div>

        <div class="ae-grid">
          <div class="ae-col">
            <div class="ae-sec">
              <span class="ae-lbl">1) 음표 길이 · 마디</span>
              <div class="ae-row" id="aeDurRow"></div>
              <div class="ae-row">
                <button class="btn" id="aeModeBtn">입력 모드: 끝에 추가</button>
                <button class="btn" id="aeRestBtn">쉼표(공간) 이동</button>
                <button class="btn" id="aeAddBar">+ 마디 추가</button>
                <button class="btn" id="aeDelBar">− 마지막 마디</button>
                <button class="btn" id="aeDelNote">선택 음표 삭제</button>
                <button class="btn" id="aePitchUp">음정 ▲</button>
                <button class="btn" id="aePitchDn">음정 ▼</button>
              </div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">2) 2옥타브 스텝 피아노 건반 (C4–B5 · 클릭 시 소리 재생 + 입력)</span>
              <div class="ae-piano" id="aePiano"></div>
            </div>

            <div class="ae-sec">
              <span class="ae-lbl">3) 마디 선택 &amp; 인라인 음표·가사 편집 (가사 칸에서 Space/Enter → 다음 음표 이동)</span>
              <div class="ae-bars" id="aeBars"></div>
              <div class="ae-notes" id="aeNotes"></div>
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
              <button class="btn" data-q="+2반음 올려줘">+2반키</button>
              <button class="btn" data-q="템포 110">템포 110</button>
              <button class="btn" data-q="1~4마디 도돌이표">1~4마디 ‖: :‖</button>
              <button class="btn" data-q="D.S. al Coda 적용">D.S. al Coda</button>
              <button class="btn" data-q="코드 진행 추천해줘">코드 진행</button>
            </div>
            <div class="ae-chatlog" id="aeChatLog">
              <div class="ae-msg annie">안녕하세요! Annie AI예요. 악보 수정(조옮김, 템포, 도돌이표, D.S. al Coda, 가사, 코드 진행)이나 곡 분석을 말씀해 주세요.</div>
            </div>
            <div class="ae-row">
              <input type="text" id="aeChatIn" class="ae-input" placeholder="예: C키로 조옮김, 1~4마디 도돌이표...">
              <button class="big" id="aeChatSend">전송</button>
            </div>
          </div>
        </div>
      </div>
    `;

    // Piano keys C4 (60) .. B5 (83)
    const piano = $('aePiano');
    const black = new Set([1, 3, 6, 8, 10]);
    for (let m = 60; m <= 83; m++) {
      const b = document.createElement('button');
      const isB = black.has(m % 12);
      b.className = 'ae-key ' + (isB ? 'blk' : 'wht');
      b.textContent = midiName(m);
      b.onclick = () => addNoteAtCursor(m);
      piano.appendChild(b);
    }

    // Bind static buttons
    $('aePlayBtn').onclick = playPreview;
    $('aeUndo').onclick = undo;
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
    $('aePitchUp').onclick = () => shiftPitch(1);
    $('aePitchDn').onclick = () => shiftPitch(-1);
    $('aeBulkBtn').onclick = () => applyBulkLyrics($('aeBulkLyr').value);

    // Repeat buttons
    const repDefs = [
      ['fwd', '‖: 시작'], ['bwd', ':‖ 끝'], ['end1', '1번 괄호'], ['end2', '2번 괄호'],
      ['segno', '𝄋 Segno'], ['tocoda', 'To Coda'], ['ds', 'D.S. al Coda'], ['coda', '𝄌 Coda'], ['clear', '기호 지우기']
    ];
    $('aeRepeats').innerHTML = repDefs.map(([k, l]) => `<button class="btn" data-rep="${k}">${l}</button>`).join('');
    $('aeRepeats').querySelectorAll('[data-rep]').forEach(b => b.onclick = () => toggleMark(b.dataset.rep));

    // Chord progressions
    $('aeProgs').innerHTML = '<span style="font-size:.85rem;color:var(--sub)">진행 프리셋:</span>' + Object.entries(PROGS).map(([k, v]) => `<button class="btn" data-prog="${k}">${v.label}</button>`).join('');
    $('aeProgs').querySelectorAll('[data-prog]').forEach(b => b.onclick = () => applyProgression(b.dataset.prog));

    // AI Chat
    $('aeChatSend').onclick = () => { const i = $('aeChatIn'); runAnnieCommand(i.value); i.value = ''; };
    $('aeChatIn').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('aeChatSend').click(); } };
    $('aeChips').querySelectorAll('[data-q]').forEach(b => b.onclick = () => runAnnieCommand(b.dataset.q));
  }

  function renderPanel() {
    const song = getTargetSong();
    if (!song) return;
    buildShell();
    $('aePlayBtn').textContent = previewStop ? '■ 미리듣기 정지' : '▶ 편집 악보 미리듣기';

    // Durations
    $('aeDurRow').innerHTML = DURS.map(d => `<button class="btn ${curDur === d.u ? 'on' : ''}" data-dur="${d.u}">${d.sym} ${d.label}</button>`).join('');
    $('aeDurRow').querySelectorAll('[data-dur]').forEach(b => b.onclick = () => { curDur = +b.dataset.dur; renderPanel(); });

    // Bars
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
    $('aeBars').querySelectorAll('[data-b]').forEach(b => b.onclick = () => { curBar = +b.dataset.b; renderPanel(); });

    // Notes in current bar
    const s = curBar * bl, e = s + bl;
    const barNotes = song.notes.map((n, idx) => ({ n, idx })).filter(x => x.n.u0 >= s && x.n.u0 < e);
    const notesEl = $('aeNotes');
    if (!barNotes.length) {
      notesEl.innerHTML = `<div class="hint">${curBar + 1}마디가 비어 있어요. 위 피아노 건반을 눌러 음표를 입력해 보세요.</div>`;
    } else {
      notesEl.innerHTML = barNotes.map(({ n, idx }) => `
        <div class="ae-nchip ${idx === selNoteIdx ? 'on' : ''}" data-ni="${idx}">
          <div class="ae-npitch">${midiName(n.pitch)} <small>(${((n.u1 - n.u0) / 4).toFixed(2).replace(/\.00$/, '')}박)</small></div>
          <input type="text" class="ae-nlyr" data-li="${idx}" value="${(n.lyric || '').replace(/"/g, '&quot;')}" placeholder="가사" maxlength="6">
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
          if (ev.key === ' ' || ev.key === 'Enter') {
            ev.preventDefault();
            const idx = +inp.dataset.li;
            snapshot();
            song.notes[idx].lyric = inp.value.trim();
            commitRender('가사 수정됨').then(() => {
              const next = document.querySelector(`.ae-nlyr[data-li="${idx + 1}"]`);
              if (next) { next.focus(); next.select(); }
            });
          }
        };
        inp.onchange = () => {
          const idx = +inp.dataset.li;
          if ((song.notes[idx].lyric || '') !== inp.value.trim()) {
            snapshot();
            song.notes[idx].lyric = inp.value.trim();
            commitRender('가사 수정됨');
          }
        };
      });
    }

    // Diatonic Chord Palette
    const tonic = FIFTHS_TONIC[String(song.fifths || 0)] ?? 0;
    const degs = [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [7, '7'], [9, 'm'], [11, 'dim']];
    $('aeChords').innerHTML = degs.map(([d, q]) => {
      const r = (tonic + d) % 12;
      return `<button class="btn" data-cr="${r}" data-cq="${q}">${DSP.pcName(r, song.fifths)}${q}</button>`;
    }).join('') + `<button class="btn" id="aeChordClr">코드 지우기</button>`;
    $('aeChords').querySelectorAll('[data-cr]').forEach(b => b.onclick = () => applyChordToBar(+b.dataset.cr, b.dataset.cq));
    $('aeChordClr').onclick = () => applyChordToBar(null, '');
  }

  function mount() {
    renderPanel();
  }

  return { mount, renderPanel, undo, runAnnieCommand };
})();

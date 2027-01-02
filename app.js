// 걸린 시간: 60초 넘으면 '12분 28초'
function fmtDur(x) { if (+x < 1) return '1초 미만'; x = Math.round(+x); return x < 60 ? x + '초' : Math.floor(x / 60) + '분' + (x % 60 ? ' ' + (x % 60) + '초' : ''); }
/* 참아찌뮤직스튜디오 Web (데모) — 화면과 기능 연결 */
'use strict';
const App = (() => {
  const $ = id => document.getElementById(id);
  const state = { t1: null, t2: null, t3: null, t4: {} };
  let requestAutosave4=()=>{},flushAutosave4=()=>Promise.resolve();
  const T = window.__cham = { log: [], results: {} };
  const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); T.log.push(s); console.log('[cham] ' + s); };

  // ---------- environment
  let storageOK = true; try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); } catch { storageOK = false; }
  const sandboxed = location.origin === 'null' || !storageOK;
  const mobile = /Android|iPad|Mobile/i.test(navigator.userAgent);
  function envInit() {
    $('envBadge').textContent = (sandboxed ? '보안 상자 안' : '') + (mobile ? '태블릿/폰' : 'PC') + ' · 확인 중…';
    if (typeof Sep !== 'undefined' && !sandboxed) Sep.probe().then(p => { T.results.probe = p; $('envBadge').textContent = (mobile ? '태블릿/폰' : 'PC') + (p.gpu ? ' · 그래픽카드 가속 ✔' : ' · CPU 모드 (느림)') + (p.coi ? '' : ' · 단일 스레드'); log('probe', p); });
    else $('envBadge').textContent = (sandboxed ? '보안 상자 안 · ' : '') + (mobile ? '태블릿/폰' : 'PC');
    if (sandboxed) $('envNote').innerHTML = `<div class="note">이 화면은 보안 상자 안이라 <b>파일 저장·인쇄·마이크</b>가 막힐 수 있어요. 결과는 화면에서 듣고 볼 수 있고, 저장 버튼을 누르면 <b>복사하기 / 바로 듣기</b> 같은 대체 방법을 보여 드려요. 모든 기능을 쓰려면 <b>독립 실행판</b>(같은 파일을 일반 웹 주소로 연 것)을 쓰세요.</div>`;
  }
  const scripts = {};
  function loadScript(url) {
    return scripts[url] || (scripts[url] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = url; s.crossOrigin = 'anonymous'; s.onload = res; s.onerror = () => { delete scripts[url]; rej(new Error('불러오기 실패: ' + url)); }; document.head.appendChild(s); }));
  }
  function prog(id, label, f, extra = '') {
    const el = $(id); el.classList.add('on'); el.querySelector('i').style.width = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%';
    el.querySelector('.txt').textContent = `${label} ${Math.round(f * 100)}% ${extra}`;
  }
  const progDone = (id, txt) => { const el = $(id); el.querySelector('i').style.width = '100%'; el.querySelector('.txt').textContent = txt; };
  // ---------- 2.1단계: 알기 쉬운 오류 안내 (메모리 부족 / 모델 내려받기 실패 / 파일 못 읽음 / 지원 안 되는 브라우저)
  function friendly(e) {
    const m = String((e && (e.message || e)) || '');
    if (/out of memory|memory|allocation|bad_alloc|RangeError|Aborted\(|OOM|메모리/i.test(m)) return { kind: 'mem', text: '메모리가 모자라요. 다른 탭과 프로그램을 닫고 다시 해 보세요. 그래도 안 되면 가사 모델을 더 작은 것(small 또는 base)으로 고르거나 "간이 방식"을 고르세요.' };
    if (/내려받기|fetch|network|NetworkError|불러오기 실패|HTTP|Failed to load|load model|timed? ?out|ERR_/i.test(m)) return { kind: 'net', text: 'AI 모델을 내려받지 못했어요. 인터넷 연결을 확인한 뒤 아래 "다시 해 보기"를 눌러 주세요. (한 번 받은 모델은 컴퓨터에 저장돼서 다음엔 다시 받지 않아요.)' };
    if (/decode|EncodingError|Unable to decode|해석/i.test(m)) return { kind: 'file', text: '이 파일을 읽지 못했어요. MP3나 WAV 파일로 바꿔서 다시 올려 주세요.' };
    if (/WebAssembly|Worker|not supported|undefined is not|is not a function|SharedArrayBuffer/i.test(m)) return { kind: 'browser', text: '이 브라우저에서는 이 기능이 동작하지 않아요. 크롬(Chrome)이나 엣지(Edge) 최신판으로 열어 주세요.' };
    return { kind: 'other', text: '문제가 생겼어요: ' + m };
  }
  function showError(progId, e, retry) {
    const f = friendly(e), el = $(progId); el.classList.add('on');
    const t = el.querySelector('.txt'); t.textContent = '⚠ ' + f.text;
    let b = el.querySelector('button.retry'); if (b) b.remove();
    if (retry && (f.kind === 'net' || f.kind === 'mem' || f.kind === 'other')) { b = document.createElement('button'); b.className = 'big retry'; b.textContent = '다시 해 보기'; b.onclick = () => { b.remove(); retry(); }; el.appendChild(b); }
    return f;
  }
  // 계속 보이는 안내 (진행 막대 글자는 다음 단계에서 바뀌므로 따로 둠)
  function warn(id, text, add) { const el = $(id); if (!el) return; if (!text) { el.innerHTML = ''; return; } const h = `<div class="note bad">⚠ ${esc4(text)}</div>`; el.innerHTML = add ? el.innerHTML + h : h; }
  function browserCheck() {
    const miss = [];
    if (typeof WebAssembly !== 'object') miss.push('WebAssembly');
    if (!(window.AudioContext || window.webkitAudioContext)) miss.push('오디오');
    if (typeof Worker === 'undefined') miss.push('작업자(Worker)');
    if (!window.fetch || !window.Promise) miss.push('최신 자바스크립트');
    if (miss.length) $('envNote').insertAdjacentHTML('afterbegin', `<div class="note bad">이 브라우저는 너무 오래돼서 멜로디공방이 동작하지 않아요 (${miss.join(', ')} 없음). <b>크롬(Chrome)이나 엣지(Edge) 최신판</b>으로 열어 주세요.</div>`);
    return !miss.length;
  }
  // ---------- 처음 사용 안내 (닫으면 다시 안 보임 · 아래 '처음 사용 안내 다시 보기'로 열 수 있음)
  function firstUseInit() {
    const seen = (() => { try { return localStorage.getItem('mg_firstuse_v1') === '1'; } catch { return false; } })();
    const box = $('firstUse'); if (!box) return;
    box.style.display = seen ? 'none' : '';
    $('firstUseOk').onclick = () => { box.style.display = 'none'; try { localStorage.setItem('mg_firstuse_v1', '1'); } catch { } };
    const again = $('firstUseAgain'); if (again) again.onclick = e => { e.preventDefault(); box.style.display = ''; window.scrollTo(0, 0); };
  }
  // ---------- 예상 시간 (2코어 CPU 시험값 기준, 코어가 많으면 줄임). 그래픽카드 값은 대략
  const RATE = { sep: { wasm: 1.4, webgpu: 0.25 }, lyr: { turbo: { wasm: 2.8, webgpu: 0.3 }, small: { wasm: 0.7, webgpu: 0.15 }, base: { wasm: 0.15, webgpu: 0.08 }, tiny: { wasm: 0.08, webgpu: 0.05 } }, ana: 0.05 };
  let plan = null; // Lyrics.autoPlan 결과
  function coreFactor() { const c = Math.max(1, Math.min(8, navigator.hardwareConcurrency || 2)); return Math.pow(2 / c, 0.75); }
  function fmtMin(sec) { if (sec < 60) return '1분 이내'; const m = Math.round(sec / 60); return `약 ${m}분`; }
  function estimate(dur, o) {
    const gpu = !!(plan && plan.device === 'webgpu'), cf = gpu ? 1 : coreFactor(), parts = []; let tot = dur * RATE.ana * cf, dl = 0;
    if (o.sep) { const t = dur * RATE.sep[gpu ? 'webgpu' : 'wasm'] * cf; tot += t; parts.push(`목소리·반주 나누기 ${fmtMin(t)}`); dl += 169; }
    if (o.lyr && o.lyr !== 'none') {
      const size = o.lyr === 'auto' ? (o.typed ? (mobile ? 'base' : 'small') : plan ? plan.size : 'small') : o.lyr, dev = gpu && size !== 'tiny' ? 'webgpu' : 'wasm';
      const t = dur * 0.85 * RATE.lyr[size][dev] * (dev === 'webgpu' ? 1 : cf); tot += t; parts.push(`${o.typed ? '넣은 가사 시각 맞추기' : '가사 받아쓰기'}(${size}) ${fmtMin(t)}`); dl += Lyrics.MODELS[size].mb;
    }
    return { tot, parts, dl };
  }
  function durationOf(file) { return new Promise(res => { try { const a = new Audio(); const u = URL.createObjectURL(file); a.preload = 'metadata'; a.onloadedmetadata = () => { res(isFinite(a.duration) ? a.duration : 210); URL.revokeObjectURL(u); }; a.onerror = () => res(210); a.src = u; setTimeout(() => res(210), 4000); } catch { res(210); } }); }
  function showEstimate(elId, dur, o, known) {
    const el = $(elId); if (!el) return;
    const E = estimate(dur, o);
    el.innerHTML = `<b>⏱ 예상 시간: ${fmtMin(E.tot)}</b>${known ? ` (${Math.round(dur / 60 * 10) / 10}분 노래)` : ' (3~4분 노래 기준)'}<br>` + (E.parts.length ? E.parts.join(' · ') + '<br>' : '') + `${plan && plan.device === 'webgpu' ? '그래픽카드 가속이 켜져 있어요.' : '그래픽카드 가속이 없어서 CPU로 해요. 기다리는 동안 다른 일을 하셔도 돼요.'}` + (E.dl ? ` 처음 한 번은 AI 모델 내려받기(약 ${E.dl}MB)가 더 걸려요.` : '');
    T.results['estimate_' + elId] = { secs: Math.round(E.tot), parts: E.parts, dl: E.dl, dur: Math.round(dur) };
  }
  async function lyricAutoLabels() {
    plan = await Lyrics.autoPlan(); T.results.lyrPlan = plan; log('lyrics plan', plan);
    for (const id of ['o1lyr', 'o3lyr']) {
      const s = $(id); if (!s) continue;
      for (const o of s.options) {
        if (o.value === 'auto') o.textContent = `자동 — ${plan.size === 'turbo' ? '가장 정확 (large-v3-turbo · 그래픽카드)' : plan.size === 'small' ? '보통 정확·빠름 (small · 약 249MB)' : '태블릿용 (base · 약 77MB)'}`;
        if (o.value === 'turbo' && plan.device !== 'webgpu') o.textContent = mobile ? '가장 정확 (large-v3-turbo · 태블릿에선 메모리 부족 위험)' : '더 정확하게 (느림, 3~4분 노래에 약 10분 · large-v3-turbo)';
      }
    }
    $('o1lyr').dispatchEvent(new Event('change'));
  }
  const fmtT = s => { s = Math.max(0, s); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
  const fmtDb = v => isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(1) : '−∞';
  const esc4 = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safeName = s => (s || '곡').replace(/[\\/:*?"<>|]/g, '_').trim() || '곡';

  // ---------- saving with sandbox fallbacks
  const fallbackUrls=new Map();
  const laterRevoke=url=>setTimeout(()=>URL.revokeObjectURL(url),60000);
  function saveFile(blob, name, fbId, opts = {}) {
    const url = URL.createObjectURL(blob);
    try { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { log('download error', e.message); }
    T.results.lastSave = { name, size: blob.size, type: blob.type };
    if (!sandboxed && !opts.forceFallback) {laterRevoke(url);return;}
    const fb = $(fbId);if(!fb){laterRevoke(url);return;}
    const prior=fallbackUrls.get(fbId);if(prior)laterRevoke(prior);
    if(/^audio\//.test(blob.type))fallbackUrls.set(fbId,url);else{fallbackUrls.delete(fbId);laterRevoke(url);}
    fb.classList.add('on');
    let h = `<div class="note">이 화면에서는 파일 저장이 막혀 있을 수 있어요 (<b>${esc4(name)}</b>, ${(blob.size / 1024).toFixed(0)} KB). 저장이 안 되면 아래 방법을 쓰거나, <b>독립 실행판</b>에서 다시 해 주세요.</div>`;
    if (/^audio\/(wav|x-wav|wave|mpeg|mp3)/.test(blob.type)) h += `<div>▶ 바로 듣기:</div><audio controls src="${url}"></audio>`;
    if (opts.text != null) h += `<div class="row"><button class="big" data-copy>내용 전체 복사</button><span data-copied></span></div><textarea readonly></textarea><div style="font-size:.9rem;color:#555">복사한 내용을 메모장에 붙여 넣고 "${esc4(name)}" 이름으로 저장하면 MuseScore 등에서 열 수 있어요.</div>`;
    fb.innerHTML = h;
    if(opts.text!=null)fb.querySelector('textarea').value=String(opts.text);
    const btn = fb.querySelector('[data-copy]');
    if (btn) btn.onclick = () => { const ta = fb.querySelector('textarea'); ta.focus(); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { } fb.querySelector('[data-copied]').textContent = ok ? '복사했어요 ✔' : '복사가 막혔어요 — 글상자를 길게 눌러 직접 복사하세요'; };
  }
  function dropInit(dropId, inputId, nameId, onFile) {
    const d = $(dropId), inp = $(inputId);
    inp.onchange = () => { if (inp.files[0]) { $(nameId).textContent = inp.files[0].name; onFile(inp.files[0]); } };
    d.addEventListener('dragover', e => { e.preventDefault(); d.style.background = '#d6e4fb'; });
    d.addEventListener('dragleave', () => d.style.background = '');
    d.addEventListener('drop', e => { e.preventDefault(); d.style.background = ''; const f = e.dataTransfer.files[0]; if (f) { $(nameId).textContent = f.name; onFile(f); } });
  }
  function fillLyricOptions(sel, def = 'auto') {
    const s = $(sel); s.innerHTML = '';
    const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; s.appendChild(o); };
    add('auto', '자동 (가장 좋은 모델)');
    for (const [k, m] of Object.entries(Lyrics.MODELS)) add(k, m.label);
    add('none', '안 함 (멜로디·코드만)');
    s.value = def;
    if (mobile) { const n = document.createElement('div'); n.className = 'note'; n.textContent = '태블릿에서는 가사 인식이 오래 걸리고 메모리가 모자랄 수 있어요. "자동"은 태블릿에 맞는 작은 모델(base)을 써요.'; s.closest('.row').after(n); }
  }

  // ---------- OSMD rendering
  let osmd = null;
  async function renderScore(xml) {
    await loadScript('https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.9.0/build/opensheetmusicdisplay.min.js');
    try { await document.fonts.load('700 20px "Noto Sans KR"'); await document.fonts.load('20px "Noto Music"', '\u{1D10B}'); } catch { }
    const box = $('scoreBox'); box.innerHTML = '';
    // 예전 악보 객체가 화면 크기 바뀔 때(태블릿 돌리기 등) 옛 악보를 새 악보 위에 다시 그리지 않게: 끄고, 매번 새 칸에 그림
    if (osmd) osmd.AutoResizeEnabled = false;
    const host = document.createElement('div'); box.appendChild(host);
    osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, { autoResize: true, backend: 'svg', drawPartNames: false, drawComposer: false, drawCredits: true, drawTitle: true, followCursor: false, newSystemFromXML: true });
    const R = osmd.EngravingRules;
    R.DefaultFontFamily = 'Noto Sans KR'; R.DefaultFontStyle = 1; // bold
    const layout = state.t1?.shown?.layout || {};
    R.LyricsHeight = 1.9 * (layout.lyrics || 1); R.ChordSymbolTextHeight = 1.9 * (layout.chords || 1); R.ChordSymbolYOffset = 0.3;
    R.RenderLyricist = false; R.LyricsUseXPaddingForLongLyrics = true; R.SheetTitleHeight = 3.2;
    // 화면에서는 줄바꿈 표시(new-system) 중 Coda 시작 마디만 지켜요 — 좁은 화면에서 D.S. al Coda 와 Coda 글자가 한 줄에 겹치지 않게
    xml = xml.replace(/new-system="yes"/g, 'new-system="no"').replace(/<print new-system="no"\/>(\s*<direction placement="above"><direction-type><coda\/>)/g, '<print new-system="yes"/>$1');
    // 구간 이름(Intro·Verse…)은 화면에서 글자 표시로 그려요 — 상자 표시는 코드·마디 번호와 겹쳐서 (저장하는 MusicXML 은 그대로)
    xml = xml.replace(/<rehearsal[^>]*>([^<]*)<\/rehearsal>/g, '<words font-weight="bold" font-size="14">$1</words>');
    // 2.4단계: 첫 마디의 빠르기 표시(♩=126)와 구간 이름(Intro)이 겹치지 않게 — 화면에서는 빠르기를 제목 아래 글로
    // 2.4단계: 코다 마디의 「Coda ⊕」 표시가 첫 코드 이름과 겹치지 않게 — 화면에서는 글자 「⊕ Coda」로 (구간 이름처럼 코드 위 줄에 그려짐 · OSMD는 Coda 라는 글자를 보면 기호로 바꿔 그려서 보이지 않는 띄움 글자를 넣음 · 저장 파일은 그대로)
    xml = xml.replace(/<direction placement="above"><direction-type><coda\/><\/direction-type><direction-type><words font-weight="bold" font-size="13">Coda<\/words><\/direction-type><sound coda="coda"\/><\/direction>/g, '<direction placement="above"><direction-type><words font-weight="bold" font-size="14">⊕ Co\u200bda</words></direction-type></direction>');
    // 2.4단계: 세뇨(𝄋)도 같은 마디의 구간 이름과 겹치지 않게 글자로 (Noto Music 글꼴)
    // (글꼴을 못 받으면 □ 대신 글자 「Segno」로)
    if (xml.includes('<segno/>')) {
      let ok = false;
      try { await Promise.race([document.fonts.load('22px "Noto Music"', '\u{1D10B}'), new Promise(r => setTimeout(r, 3000))]); ok = document.fonts.check('22px "Noto Music"', '\u{1D10B}'); } catch (e) { ok = false; }
      const sg = ok ? '<words font-family="Noto Music" font-size="22">\u{1D10B}</words>' : '<words font-weight="bold" font-size="14">Segno</words>';
      xml = xml.replace(/<direction placement="above"><direction-type><segno\/><\/direction-type><sound segno="segno"\/><\/direction>/g, '<direction placement="above"><direction-type>' + sg + '</direction-type></direction>');
    }
    const mm = xml.match(/<direction placement="above"><direction-type><metronome><beat-unit>quarter<\/beat-unit><per-minute>(\d+)<\/per-minute><\/metronome><\/direction-type>(<sound tempo="\d+"\/>)<\/direction>/);
    if (mm) xml = xml.replace(mm[0], `<sound tempo="${mm[1]}"/>`).replace('</work>', `</work>\n<movement-title>♩ = ${mm[1]}</movement-title>`);
    await osmd.load(xml);
    osmd.zoom = (box.clientWidth < 900 ? 0.95 : 1.1) * (layout.zoom || 1);
    osmd.render();
    box.querySelectorAll('text').forEach(t => { t.setAttribute('font-weight', 'bold'); t.style.fontWeight = '700'; });
  }


  let osmd3 = null, ensureScore3 = null;
  function prepXmlForView(xml) {
    xml = xml.replace(/new-system="yes"/g, 'new-system="no"').replace(/<print new-system="no"\/>(\s*<direction placement="above"><direction-type><coda\/>)/g, '<print new-system="yes"/>$1');
    xml = xml.replace(/<rehearsal[^>]*>([^<]*)<\/rehearsal>/g, '<words font-weight="bold" font-size="14">$1</words>');
    xml = xml.replace(/<direction placement="above"><direction-type><coda\/><\/direction-type><direction-type><words font-weight="bold" font-size="13">Coda<\/words><\/direction-type><sound coda="coda"\/><\/direction>/g, '<direction placement="above"><direction-type><words font-weight="bold" font-size="14">⊕ Co\u200bda</words></direction-type></direction>');
    xml = xml.replace(/<direction placement="above"><direction-type><segno\/><\/direction-type><sound segno="segno"\/><\/direction>/g, '<direction placement="above"><direction-type><words font-weight="bold" font-size="14">Segno</words></direction-type></direction>');
    return xml;
  }
  function transposeMusicXML(xml, semi, tempoRatio = 1, baseBpm = 0) {
    if (!xml || (semi === 0 && Math.abs(tempoRatio - 1) < 1e-4)) return xml;
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.querySelector('parsererror')) return xml;
      const STEP_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
      const SHARP_SPELL = [['C',0],['C',1],['D',0],['D',1],['E',0],['F',0],['F',1],['G',0],['G',1],['A',0],['A',1],['B',0]];
      const FLAT_SPELL  = [['C',0],['D',-1],['D',0],['E',-1],['E',0],['F',0],['G',-1],['G',0],['A',-1],['A',0],['B',-1],['B',0]];
      const normFifths = f => { let x = ((f % 12) + 12) % 12; if (x > 6) x -= 12; return x; };
      let targetFifths = 0;
      if (semi !== 0) {
        const keyEls = doc.querySelectorAll('key > fifths');
        keyEls.forEach(el => {
          const origF = parseInt(el.textContent, 10) || 0;
          const nf = normFifths(origF + semi * 7);
          targetFifths = nf;
          el.textContent = String(nf);
        });
        const useFlat = targetFifths < 0;
        const spell = useFlat ? FLAT_SPELL : SHARP_SPELL;
        doc.querySelectorAll('note > pitch').forEach(p => {
          const stEl = p.querySelector('step'), alEl = p.querySelector('alter'), ocEl = p.querySelector('octave');
          if (!stEl || !ocEl) return;
          const baseS = STEP_SEMI[stEl.textContent.trim().toUpperCase()] ?? 0;
          const alt = alEl ? (parseInt(alEl.textContent, 10) || 0) : 0;
          const oct = parseInt(ocEl.textContent, 10) || 4;
          const midi = (oct + 1) * 12 + baseS + alt + semi;
          const pc = ((midi % 12) + 12) % 12;
          const newOct = Math.floor(midi / 12) - 1;
          const [ns, na] = spell[pc];
          stEl.textContent = ns;
          ocEl.textContent = String(newOct);
          if (na !== 0) {
            if (alEl) alEl.textContent = String(na);
            else { const a = doc.createElement('alter'); a.textContent = String(na); p.insertBefore(a, ocEl); }
          } else if (alEl) { alEl.remove(); }
        });
        const transRoot = (stepSel, alterSel, parent) => {
          const stEl = parent.querySelector(stepSel), alEl = parent.querySelector(alterSel);
          if (!stEl) return;
          const baseS = STEP_SEMI[stEl.textContent.trim().toUpperCase()] ?? 0;
          const alt = alEl ? (parseInt(alEl.textContent, 10) || 0) : 0;
          const pc = (((baseS + alt + semi) % 12) + 12) % 12;
          const [ns, na] = spell[pc];
          stEl.textContent = ns;
          if (na !== 0) {
            if (alEl) alEl.textContent = String(na);
            else { const a = doc.createElement(alterSel); a.textContent = String(na); parent.appendChild(a); }
          } else if (alEl) { alEl.remove(); }
        };
        doc.querySelectorAll('harmony > root').forEach(r => transRoot('root-step', 'root-alter', r));
        doc.querySelectorAll('harmony > bass').forEach(b => transRoot('bass-step', 'bass-alter', b));
      }
      if (Math.abs(tempoRatio - 1) >= 1e-4) {
        doc.querySelectorAll('sound[tempo]').forEach(el => {
          const v = parseFloat(el.getAttribute('tempo')) || baseBpm || 120;
          el.setAttribute('tempo', String(Math.round(v * tempoRatio)));
        });
        doc.querySelectorAll('metronome > per-minute').forEach(el => {
          const v = parseFloat(el.textContent) || baseBpm || 120;
          el.textContent = String(Math.round(v * tempoRatio));
        });
      }
      return new XMLSerializer().serializeToString(doc);
    } catch { return xml; }
  }
  async function renderScore3(xml, bars, onSeek, baseBpm = 120) {
    const box = $('k3scoreBox'), hl = $('k3mhl'), ph = $('k3playhead'), wrap = $('k3scoreWrap');
    if (!box || !xml) return { update: () => {}, clear: () => {}, ensure: async () => {}, setKeyTempo: () => {} };
    let metaEl = $('k3scoreMeta');
    if (!metaEl && wrap) {
      metaEl = document.createElement('div');
      metaEl.id = 'k3scoreMeta';
      metaEl.style.cssText = 'position:sticky;top:0;z-index:5;background:#eef3ff;color:#1b2c4e;border-bottom:1px solid #c9d7f5;padding:6px 10px;font-size:.9rem;font-weight:700;display:flex;gap:14px;flex-wrap:wrap;align-items:center';
      wrap.insertBefore(metaEl, wrap.firstChild);
    }
    let curSemi = 0, curTempo = 1, renderedSemi = null, renderedTempo = null, rendering = false, pending = false;
    let lastBi = -1, lastT = 0;
    const mBoxes = [];
    const updateMeta = () => {
      if (!metaEl) return;
      const kTxt = curSemi === 0 ? '원키' : (curSemi > 0 ? `+${curSemi}키` : `${curSemi}키`);
      const bpmNow = baseBpm ? Math.round(baseBpm * curTempo) : '';
      metaEl.textContent = `🎼 악보 진행바 — 키: ${kTxt} · 빠르기: ${Math.round(curTempo * 100)}%${bpmNow ? ` (${bpmNow} BPM)` : ''}`;
    };
    updateMeta();
    const ensure = async (force = false) => {
      if (wrap.clientWidth === 0) return;
      if (!force && renderedSemi === curSemi && renderedTempo === curTempo) return;
      if (rendering) { pending = true; return; }
      rendering = true; pending = false;
      try {
        await loadScript('https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.9.0/build/opensheetmusicdisplay.min.js');
        box.innerHTML = '';
        if (osmd3) osmd3.AutoResizeEnabled = false;
        const host = document.createElement('div'); box.appendChild(host);
        osmd3 = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, { autoResize: false, backend: 'svg', drawPartNames: false, drawComposer: false, drawCredits: false, drawTitle: true, followCursor: false, newSystemFromXML: true });
        osmd3.EngravingRules.DefaultFontFamily = 'Noto Sans KR';
        osmd3.EngravingRules.DefaultFontStyle = 1;
        const x2 = transposeMusicXML(prepXmlForView(xml), curSemi, curTempo, baseBpm);
        await osmd3.load(x2);
        osmd3.zoom = Math.max(0.75, Math.min(1.05, (wrap.clientWidth || 720) / 860));
        osmd3.render();
        const scale = 10 * osmd3.zoom;
        mBoxes.length = 0;
        const ml = osmd3.GraphicSheet.MeasureList;
        for (let i = 0; i < ml.length; i++) {
          const m = ml[i] && ml[i][0];
          if (!m || !m.PositionAndShape) continue;
          const ps = m.PositionAndShape;
          mBoxes.push({
            x: ps.AbsolutePosition.x * scale,
            y: ps.AbsolutePosition.y * scale,
            w: ps.Size.width * scale,
            h: Math.max(48, ps.Size.height * scale)
          });
        }
        renderedSemi = curSemi; renderedTempo = curTempo;
        if (lastBi >= 0) ctl.update(lastBi, lastT);
      } catch (e) { box.innerHTML = `<div class="note bad">악보 그리기 실패: ${esc4(e.message)}</div>`; }
      rendering = false;
      if (pending) ensure(true);
    };
    box.onclick = ev => {
      if (!mBoxes.length || !onSeek) return;
      const r = box.getBoundingClientRect();
      const cx = ev.clientX - r.left, cy = ev.clientY - r.top;
      const pmIdx = mBoxes.findIndex(b => cx >= b.x && cx <= b.x + b.w && cy >= b.y - 10 && cy <= b.y + b.h + 24);
      if (pmIdx >= 0) {
        const target = bars.find(b => (b.pm ? b.pm - 1 : (parseInt(b.label, 10) || b.n) - 1) === pmIdx);
        if (target) onSeek(target.t0);
      }
    };
    let lastScrollY = -1;
    const ctl = {
      update(bi, t) {
        lastBi = bi; lastT = t;
        if (!mBoxes.length || bi < 0 || !bars[bi]) { hl.style.display = 'none'; ph.style.display = 'none'; return; }
        const b = bars[bi];
        const pmIdx = Math.max(0, Math.min(mBoxes.length - 1, (b.pm != null ? b.pm - 1 : (parseInt(b.label, 10) || b.n) - 1)));
        const mb = mBoxes[pmIdx]; if (!mb) return;
        const frac = Math.max(0, Math.min(1, (t - b.t0) / Math.max(0.05, b.t1 - b.t0)));
        hl.style.display = 'block';
        hl.style.left = mb.x + 'px'; hl.style.top = mb.y + 'px'; hl.style.width = mb.w + 'px'; hl.style.height = mb.h + 'px';
        ph.style.display = 'block';
        ph.style.left = (mb.x + mb.w * frac) + 'px'; ph.style.top = (mb.y - 4) + 'px'; ph.style.height = (mb.h + 8) + 'px';
        if (wrap.style.display !== 'none' && Math.abs(mb.y - lastScrollY) > 20) {
          lastScrollY = mb.y;
          wrap.scrollTo({ top: Math.max(0, mb.y - 40), behavior: 'smooth' });
        }
      },
      setKeyTempo(semi, tempo) {
        const keyChanged = semi !== curSemi;
        curSemi = semi; curTempo = tempo;
        updateMeta();
        if (wrap.clientWidth > 0 && (keyChanged || renderedSemi !== curSemi)) ensure(true);
      },
      clear() { hl.style.display = 'none'; ph.style.display = 'none'; },
      ensure
    };
    return ctl;
  }

  function scToSimpleXml(sc, title) { return Score.toPreviewXML(sc, title); }
  let osmd4 = null;
  async function renderScore4(sc, xml, onSeek) {
    const box = $('t4scoreBox'), hl = $('t4mhl'), ph = $('t4playhead'), wrap = $('t4scoreWrap');
    if (!box || !xml) return { update: () => {}, clear: () => {}, setKeyTempo: () => {} };
    let metaEl = $('t4scoreMeta');
    if (!metaEl && wrap) {
      metaEl = document.createElement('div');
      metaEl.id = 't4scoreMeta';
      metaEl.style.cssText = 'position:sticky;top:0;z-index:5;background:#eef3ff;color:#1b2c4e;border-bottom:1px solid #c9d7f5;padding:6px 10px;font-size:.9rem;font-weight:700;display:flex;gap:14px;flex-wrap:wrap;align-items:center';
      wrap.insertBefore(metaEl, wrap.firstChild);
    }
    let curSemi = +($('o4k')?.value ?? 0), curTempoPct = +($('o4t')?.value ?? 100), curCountIn = 0;
    let renderedSemi = null, renderedTempo = null, rendering = false, pending = false;
    const mBoxes = [];
    const buildBars4 = () => {
      const spq = 60 / ((sc.bpm || 120) * (curTempoPct / 100));
      const ms = Score.arrangementBarStarts(sc);
      const order = sc.unroll ? sc.unroll.order : ms.map((_, i) => [i + 1, 1]);
      return ms.map((q, i) => {
        const q1 = i + 1 < ms.length ? ms[i + 1] : sc.lengthQ;
        const [pm] = order[i] || [i + 1, 1];
        return { n: i + 1, pm, t0: curCountIn + q * spq, t1: curCountIn + q1 * spq };
      });
    };
    let bars = buildBars4();
    const updateMeta = () => {
      if (!metaEl) return;
      const kTxt = curSemi === 0 ? '원키' : (curSemi > 0 ? `+${curSemi}키` : `${curSemi}키`);
      const bpmNow = Math.round((sc.bpm || 120) * (curTempoPct / 100));
      metaEl.textContent = `🎼 악보 진행바 — 키: ${kTxt} · 빠르기: ${curTempoPct}% (${bpmNow} BPM)`;
    };
    updateMeta();
    const render = async (force = false) => {
      if (!wrap || wrap.style.display === 'none' || wrap.clientWidth === 0) return;
      if (!force && renderedSemi === curSemi && renderedTempo === curTempoPct) return;
      if (rendering) { pending = true; return; }
      rendering = true; pending = false;
      try {
        await loadScript('https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.9.0/build/opensheetmusicdisplay.min.js');
        box.innerHTML = '';
        if (osmd4) osmd4.AutoResizeEnabled = false;
        const host = document.createElement('div'); box.appendChild(host);
        osmd4 = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, { autoResize: false, backend: 'svg', drawPartNames: false, drawComposer: false, drawCredits: false, drawTitle: true, followCursor: false, newSystemFromXML: true });
        osmd4.EngravingRules.DefaultFontFamily = 'Noto Sans KR';
        osmd4.EngravingRules.DefaultFontStyle = 1;
        const x2 = transposeMusicXML(prepXmlForView(xml), curSemi, curTempoPct / 100, sc.bpm || 120);
        await osmd4.load(x2);
        osmd4.zoom = 0.85 * Math.max(0.75, Math.min(1.05, (wrap.clientWidth || 720) / 860));
        osmd4.render();
        const scale = 10 * osmd4.zoom;
        mBoxes.length = 0;
        const ml = osmd4.GraphicSheet.MeasureList;
        for (let i = 0; i < ml.length; i++) {
          const m = ml[i] && ml[i][0];
          if (!m || !m.PositionAndShape) continue;
          const ps = m.PositionAndShape;
          mBoxes.push({ x: ps.AbsolutePosition.x * scale, y: ps.AbsolutePosition.y * scale, w: ps.Size.width * scale, h: Math.max(48, ps.Size.height * scale) });
        }
        renderedSemi = curSemi; renderedTempo = curTempoPct;
      } catch (e) { box.innerHTML = `<div class="note bad">악보 그리기 실패: ${esc4(e.message)}</div>`; }
      rendering = false;
      if (pending) render(true);
    };
    box.onclick = ev => {
      if (!mBoxes.length || !onSeek) return;
      const r = box.getBoundingClientRect();
      const cx = ev.clientX - r.left, cy = ev.clientY - r.top;
      const pmIdx = mBoxes.findIndex(b => cx >= b.x && cx <= b.x + b.w && cy >= b.y - 10 && cy <= b.y + b.h + 24);
      if (pmIdx >= 0) {
        const target = bars.find(b => (b.pm - 1) === pmIdx);
        if (target) onSeek(target.t0);
      }
    };
    let lastScrollY = -1;
    await render(true);
    return {
      update(t) {
        if (!mBoxes.length || t < curCountIn) { hl.style.display = 'none'; ph.style.display = 'none'; return; }
        let bi = bars.findIndex(b => t >= b.t0 && t < b.t1);
        if (bi < 0 && bars.length && t >= bars[bars.length - 1].t1) bi = bars.length - 1;
        if (bi < 0 || !bars[bi]) { hl.style.display = 'none'; ph.style.display = 'none'; return; }
        const b = bars[bi], mb = mBoxes[Math.max(0, Math.min(mBoxes.length - 1, b.pm - 1))];
        if (!mb) return;
        const frac = Math.max(0, Math.min(1, (t - b.t0) / Math.max(0.05, b.t1 - b.t0)));
        hl.style.display = 'block';
        hl.style.left = mb.x + 'px'; hl.style.top = mb.y + 'px'; hl.style.width = mb.w + 'px'; hl.style.height = mb.h + 'px';
        ph.style.display = 'block';
        ph.style.left = (mb.x + mb.w * frac) + 'px'; ph.style.top = (mb.y - 4) + 'px'; ph.style.height = (mb.h + 8) + 'px';
        if (wrap.style.display !== 'none' && Math.abs(mb.y - lastScrollY) > 20) {
          lastScrollY = mb.y;
          wrap.scrollTo({ top: Math.max(0, mb.y - 40), behavior: 'smooth' });
        }
      },
      setKeyTempo(semi, tempoPct, countIn = curCountIn) {
        const keyChanged = semi !== curSemi || tempoPct !== curTempoPct;
        curSemi = semi; curTempoPct = tempoPct; curCountIn = countIn;
        bars = buildBars4();
        updateMeta();
        if (keyChanged) render(true);
      },
      ensure: () => render(false),
      clear() { hl.style.display = 'none'; ph.style.display = 'none'; }
    };
  }
  // UI ownership prevents a second workspace from cancelling the first.
  let sepOwner = null;
  async function separateFor(tab, buf, onp) {
    if (sepOwner !== null) throw new Error('다른 작업실에서 AI 음원 분리 중이에요.');
    const button = tab==='Voice4'?$('voiceCancel4'):$('b' + tab + 'skipSep');
    sepOwner = tab;
    button.hidden = false; button.disabled = false;
    button.onclick = () => { if (sepOwner === tab) { button.disabled = true; Sep.cancel(); } };
    try { return await Sep.separate(buf, onp); }
    finally { if (sepOwner === tab) { sepOwner = null; button.hidden = true; button.disabled = false; button.onclick = null; } }
  }
  // =====================================================================================
  // ① 악보 자동 제작
  function splitTypedNotes(notes,syl,bpm) {
    const min=Math.max(.075,15/(bpm||120));
    return notes.flatMap(n=>{
      const times=syl.filter(s=>s.t0>=n.on-.025 && s.t0<n.off-.025);
      const count=Math.min(times.length,Math.floor((n.off-n.on+1e-6)/min));
      if(count<2) return [n];
      const edges=[n.on];
      for(let j=1;j<count;j++){
        const t=times[j].t0, lo=edges[j-1]+min, hi=n.off-(count-j)*min;
        edges.push(t>=lo && t<=hi?t:Math.min(hi,Math.max(lo,n.on+(n.off-n.on)*j/count)));
      }
      edges.push(n.off);
      return edges.slice(1).map((off,j)=>({...n,on:edges[j],off,preserveAttack:true}));
    });
  }
  function stableInstrumentNotes(pt,grid,start){
    const fps=pt.sr/pt.hop;
    const {notes,tune}=DSP.segmentNotes(pt,{gate:.14,smooth:.06,joinGap:0,mergeGap:.035,minDur:.075});
    return notes.filter(n=>{
      if(n.pitch<49 || n.pitch>84) return false;
      const beats=grid.pos(start+n.off)-grid.pos(start+n.on);
      if(n.off-n.on<.085 || beats<.18) return false;
      // Require sustained pitch evidence, especially for fast attacks.
      const lo=Math.round(n.on*fps),hi=Math.min(pt.f0.length,Math.round(n.off*fps));
      let stable=0;
      for(let i=lo;i<hi;i++){
        if(pt.conf[i]<.68 || !(pt.f0[i]>0)) continue;
        const midi=69+12*Math.log2(pt.f0[i]/440)-tune;
        if(Math.abs(midi-n.pitch)<.65) stable++;
      }
      return stable>=Math.max(5,(hi-lo)*(beats < .35 ? .72 : .5));
    });
  }
  function fitInstrumentNotes(notes,grid,vocals){
    const out=[];
    for(const x of Score.quantize(notes,grid,4,false,true)){
      // Clip rounded edges only. Never move a phrase across a vocal entry.
      for(const v of vocals){
        if(v.u0>=x.u1)break;
        if(v.u1<=x.u0)continue;
        if(v.u0<=x.u0)x.u0=v.u1;
        else x.u1=v.u0;
      }
      if(x.u1>x.u0)out.push({...x,inst:true,lyric:'',preserveAttack:true});
    }
    return out;
  }
  async function instrumentalGaps(acc,notes,H) {
    const grid=DSP.makeGrid(H.beats),out=[];
    const samples=await DSP.resampleArray(acc,22050,11025);
    let end=0;
    for(const n of notes){
      if(grid.pos(n.on)-grid.pos(end) >= (H.meter||4)*(end?1.9:.9)){
        const part=samples.slice(Math.ceil(end*11025),Math.floor(n.on*11025));
        DSP.highpass(part,11025,140);
        const pt=await DSP.yinPitch(part,11025,128,()=>{}, {fmin:140,fmax:1100,centered:true});
        const group=stableInstrumentNotes(pt,grid,end);
        if(group.length>=2 || (group.length===1 && grid.pos(end+group[0].off)-grid.pos(end+group[0].on)>=1)) for(const x of group) out.push({...x,on:x.on+end,off:Math.min(n.on,x.off+end)});
      }
      end=Math.max(end,n.off);
    }
    return out;
  }
  async function makeScore(file, opts) {
    const t0 = performance.now(), P = (l, f, x) => prog('p1', l, f, x), times = {}; warn('w1', '');
    const mark = k => times[k] = ((performance.now() - t0) / 1000).toFixed(1);
    const full = opts.kind === 'full', ai = full && opts.sep === 'ai';
    // 진행 막대 구간: AI 분리 0~55%, 박·코드 55~62, 음높이 62~70, 가사 70~97
    const R = ai ? { sep: [0.02, 0.53], har: [0.55, 0.07], pit: [0.62, 0.08], lyr: [0.70, 0.27] } : { sep: [0, 0], har: [0.02, 0.33], pit: [0.5, 0.2], lyr: [0.7, 0.25] };
    const sub = (k, f) => R[k][0] + R[k][1] * f;
    P('파일 읽는 중', 0.01);
    const buf = await DSP.decodeFile(file); mark('decode');
    const mono22 = await DSP.resampleMono(buf, 22050);
    let vocal22 = mono22, acc22 = null, stems = null;
    if (ai) {
      try {
        stems = await separateFor('1', buf, (l, f, x) => P(l, sub('sep', f), x));
        const n = stems.vocal[0].length, vm = new Float32Array(n), am = new Float32Array(n);
        for (let i = 0; i < n; i++) { vm[i] = 0.5 * (stems.vocal[0][i] + stems.vocal[1][i]); am[i] = 0.5 * (stems.acc[0][i] + stems.acc[1][i]); }
        vocal22 = await DSP.resampleArray(vm, 44100, 22050); acc22 = await DSP.resampleArray(am, 44100, 22050);
        mark('separate'); log('separated', { ep: stems.ep, secs: stems.secs.toFixed(1), chunks: stems.chunks });
      } catch (e) {
        log('separation fail', e.message); stems = null;
        warn('w1', e.message === '취소됨' ? 'AI 분리를 건너뛰고 간이 방식(가운데 소리 강조)으로 계속했어요. AI 보컬/MR 파일은 생성되지 않아요.' : 'AI 음원 분리가 안 돼서 간이 방식(가운데 소리 강조)으로 계속했어요. ' + friendly(e).text); T.results.sepFail = e.message;
      }
    }
    const H = await DSP.analyzeHarmony(mono22, 22050, (l, f) => P(l, sub('har', f)), { chromaSrc: acc22, vocalOnly: opts.kind === 'vocal' }); mark('harmony');
    H.musicEnd = musicEnd(mono22, 22050); // 2.4단계: 후주까지 마디를 남기려고 소리가 끝나는 곳을 잼
    log('harmony', { bpm: H.bpm.toFixed(2), key: H.keyName, meter: H.meter, phase: H.phase, beats: H.beats.length, tempoInfo: H.tempoInfo });
    const useSimple = full && !stems;
    if (useSimple) vocal22 = await DSP.centerVocal(buf, 22050, f => P('보컬 강조(간이)', 0.35 + 0.15 * f)); mark('vocal');
    const v11 = await DSP.resampleArray(vocal22, 22050, 11025);
    if (useSimple) DSP.highpass(v11, 11025, opts.pitchMode === 'preserve' ? 85 : 140);
    // 간이 방식(전체 곡): 노래 음역(80~800Hz)만, 가운데 소리가 적은 순간과 중심 음역에서 먼 음은 버림 (1단계 값)
    // AI 분리 보컬: 깨끗한 목소리라 "목소리만" 파일과 같은 값 (음역 제한 넣어 본 것보다 약간 나음 — mg-test/mel_*.json)
    // 2.1단계: 깨끗한 목소리(AI 분리·목소리만 파일)는 41곡 시험으로 고른 값 — 고르게 하기 0.06초, 끊김 0.1초 이내 같은 음은 이어 붙임 (mg-test/mx)
    const SEG_CLEAN = { gate: 0.1, smooth: 0.06, joinGap: 0.1, mergeGap: 0.1 };
    const MP = stems ? (opts.melodyP || { yin: {}, seg: SEG_CLEAN }) : useSimple ? { yin: { fmin: 80, fmax: 800 }, seg: { gate: 0.12, vad: 0.2, range: 12 } } : { yin: {}, seg: SEG_CLEAN };
    const preserve = opts.pitchMode === 'preserve';
    if (preserve) {
      MP.yin = { ...MP.yin, fmin: 55, centered: true, octaveEvidence: !useSimple };
      MP.seg = { preserve: true, gate: useSimple ? 0.12 : 0.045, vad: useSimple ? 0.2 : 0, recoverQuiet: !useSimple, octaveEvidence: !useSimple };
      if (useSimple) warn('w1', '원곡 보존 모드에서도 간이 보컬 분리는 반주 음을 멜로디로 인식할 수 있어요. 가능하면 AI 분리 또는 목소리만 올려 주세요.', true);
    }
    const PT = await DSP.yinPitch(v11, 11025, 128, f => P('멜로디 음높이 찾기', sub('pit', f)), MP.yin); mark('pitch');
    if (useSimple && vocal22.act) PT.act = vocal22.act;
    const seg = DSP.segmentNotes(PT, MP.seg);
    const reviewNotes=seg.notes.map(({on,off,pitch})=>({on,off,pitch}));
    let notes = seg.notes; log('raw notes', notes.length, 'tune', seg.tune.toFixed(2));
    let words = [], lyrText = '', lyrInfo = null;
    // 2.2단계: 사용자가 넣은 가사(구간 태그 포함). 있으면 Whisper는 글자 시각만 맞추는 데 씀
    const LP = opts.lyricsText && opts.lyricsText.trim() ? Form.parseLyrics(opts.lyricsText) : null;
    const typed = !!(LP && LP.units.length);
    let lyrModel = opts.lyr;
    if (typed && lyrModel === 'auto') lyrModel = mobile ? 'base' : 'small'; // 시각 맞추기엔 small 이면 충분 (turbo와 차이 없음 — 2.2단계 시험)
    if (lyrModel !== 'none') {
      try {
        const v16 = await DSP.resampleArray(vocal22, 22050, 16000);
        const r = await Lyrics.transcribe(v16, lyrModel, (l, f, x) => P(typed ? l.replace('가사 듣는 중', '가사 시각 맞추는 중') : l, sub('lyr', f), x), { fixed: !stems && opts.kind !== 'vocal' });
        words = r.words; lyrText = r.text; lyrInfo = { model: r.model, device: r.device, chunks: r.chunks, failedChunks: r.failedChunks || 0, secs: +r.secs.toFixed(1) }; mark('lyrics');
        if (r.failedChunks || !words.length) warn('w1', r.failedChunks ? '가사 인식 실패 구간 '+r.failedChunks+'개 — 일부 가사가 빠질 수 있어요.' : '인식된 가사가 없어요. 보컬 분리와 모델 설정을 확인하거나 원래 가사를 입력해 주세요.', true);
      } catch (e) { log('lyrics fail', e.message); warn('w1', '가사 받아쓰기는 건너뛰고 계속했어요. ' + friendly(e).text, true); T.results.lyrFail = e.message; }
    }
    let syl = Score.toSyllables(words), typedInfo = null;
    if (typed) {
      const tu = Form.timeUnits(LP.units, syl, notes.map(n => [n.on, n.off]), { dur: buf.duration });
      typedInfo = { units: LP.units.length, anchored: tu.anchored, whisperSyl: syl.length, sections: LP.sections.map(x => ({ label: x.label, kind: x.kind, n: x.n, instrumental: x.instrumental })), hasTags: LP.hasTags, model: lyrModel };
      syl = tu.units.map(u => ({ s: u.s, t0: u.t0, t1: u.t1, ui: u.ui }));
      var unitAnch = tu.units.map(u => !!u.anch);
      log('typed lyrics', typedInfo);
      if (lyrModel === 'none') warn('w1', '받아쓰기 모델을 "안 함"으로 골라서 가사 글자를 노래 소리에 고르게 나눴어요. 글자 자리가 많이 어긋날 수 있어요 — 자동(small)을 권해요.', true);
    }
    if (syl.length && !preserve) notes = typed ? splitTypedNotes(notes,syl,DSP.beatBpm(H.beats)) : Score.splitForSyllables(notes, syl);
    if (preserve) notes.forEach(n => { n.preserveAttack = true; });
    const placed = Score.alignSyllables(notes, syl, typed ? { skip: 6, cap: 2.5 } : {});
    if (typed && !preserve && placed<syl.length) warn('w1',`음표에 배치하지 못한 가사 ${syl.length-placed}음절이 있습니다. 가사 위치를 확인해 주세요.`,true);
    if (preserve && placed < syl.length) warn('w1', '원곡 보존: 가사 때문에 검출된 음표를 인위적으로 나누지 않았어요. 일부 가사는 악보 편집기에서 직접 배치해 주세요.', true);
    if (!notes.length) warn('w1', '멜로디 음표가 검출되지 않았어요. 목소리만 있는 파일 또는 AI 분리 방식을 사용해 주세요.', true);
    const oct = opts.pitchMode === 'preserve' ? 0 : Score.fixOctaves(notes, useSimple); // 간이 방식(분리 없음)은 예전처럼 구절 옥타브 정리를 씀 — 41곡 시험은 깨끗한 목소리에서만 했음
    if (opts.kind === 'vocal' && notes.length > 20) { // 보컬만: 반주가 없으니 멜로디 음으로 조성(조표)을 정함
      const k = DSP.keyFromNotes(notes); H.keyChroma = H.keyName;
      H.key = { tonic: k.tonic, mode: k.mode, r: k.r }; H.keyName = DSP.keyName(H.key); H.fifths = DSP.keyFifths(H.key);
      log('vocal key from melody', H.keyName, 'chroma key was', H.keyChroma);
    } else if (notes.length > 20) { // 전체 곡: 멜로디가 다른 조표에 뚜렷이 더 맞으면 바꿈 (예: D → Dm)
      const mk = DSP.checkKeyWithMelody(notes, H.key);
      if (mk) { H.keyChroma = H.keyName; H.key = { tonic: mk.tonic, mode: mk.mode, r: mk.r }; H.keyName = DSP.keyName(H.key); H.fifths = DSP.keyFifths(H.key); log('key corrected by melody', H.keyChroma, '->', H.keyName); }
    }
    const snapped = opts.pitchMode === 'preserve' ? 0 : Score.snapToKey(notes, H.key);
    if(acc22 && notes.length && !preserve && $('o1instrumental')?.checked){
      try { H.instrumentNotes=await instrumentalGaps(acc22,notes,H); }
      catch(e){ log('instrumental',String(e)); warn('w1','전주·간주 추정에 실패해 보컬 악보만 만들었습니다.',true); }
    }
    const r = buildSong(H, notes, opts.title || file.name.replace(/\.[^.]+$/, ''), 1, typed, opts.pitchMode === 'preserve');
    mark('total'); // 분석이 끝난 시점 (악보 그리기 전) — '걸린 시간' 칸에 바로 보이도록 먼저 기록
    const showChords = opts.kind !== 'vocal';
    state.t1 = { H, reviewNotes, notes, words, syl, lyrText, title: r.song.title, beatMul: 1, preserveRhythm: preserve, performanceNotes: preserve ? notes.map(n => ({ ...n })) : null, file: file.name, buf, times, kind: opts.kind, showChords, stems, LP: typed ? LP : null, typedInfo, view: 'fold', unitAnch: typed ? unitAnch : null };
    showStems(stems, r.song.title);
    $('o1chd').checked = showChords; $('chdNote').style.display = showChords ? 'none' : '';
    await applySong(r);
    const S1 = state.t1;
    T.results.score = { typed: typedInfo, sectionMarks: (S1.secMarks || []).map(m => [m.bar + 1, m.label]), fold: S1.foldInfo, printedLyrics: r.song.notes.map(n => n.lyric || '').join(''), file: file.name, sep: stems ? { ep: stems.ep, secs: +stems.secs.toFixed(1), chunks: stems.chunks } : null, lyrInfo, tempoInfo: H.tempoInfo, bpm: +H.bpm.toFixed(2), key: H.keyName, keyChroma: H.keyChroma || H.keyName, chordsShown: showChords, chordsInScore: state.t1.song.chords.length, meter: H.meter, beats: H.beats.length, notes: r.song.notes.length, bars: r.bars, syllables: syl.length, placed, octShift: oct, snapped, tune: seg.tune, times, words, lyrText, notesSec: notes.map(n => [+n.on.toFixed(3), +n.off.toFixed(3), n.pitch, n.lyric || '']), scoreNotesSec: r.song.notes.map(n => [+r.grid.time(n.u0 / 4 + r.b0).toFixed(3), +r.grid.time(n.u1 / 4 + r.b0).toFixed(3), n.pitch, n.lyric || '']), chordsBeat: H.chordsBeat.map(c => c.name), beatTimes: H.beats.map(b => +b.toFixed(3)), downbeatPhase: H.phase };
    progDone('p1', `완료 — ${fmtDur(times.total)} 걸렸어요`);
    try { $('r1').scrollIntoView({ block: 'start' }); } catch { } // 2.4단계: 결과(통계·저장 버튼·악보)가 한 화면에 보이게
    return T.results.score;
  }
  // ① 2.3단계: MusicXML 악보 기준 (음원은 선택 — 박자 맞춤·노래 시작·코드 보충·③ 재생용)
  async function makeScoreXML(file, xtext, parsed, opts) {
    const t0 = performance.now(), P = (l, f, x) => prog('p1', l, f, x), times = {}; warn('w1', '');
    const mark = k => times[k] = ((performance.now() - t0) / 1000).toFixed(1);
    P('악보 읽는 중', 0.03);
    let ctx = Sheet.fromMusicXML(xtext, { parsed, partId: opts.partId, lyricsText: opts.lyricsText });
    let H = null, buf = null, align = null, aNotes = null, words = [], lyrInfo = null, audioInfo = null;
    if (file) {
      P('노래 파일 읽는 중', 0.06);
      buf = await DSP.decodeFile(file); mark('decode');
      const mono22 = await DSP.resampleMono(buf, 22050);
      H = await DSP.analyzeHarmony(mono22, 22050, (l, f) => P(l, 0.08 + 0.4 * f)); mark('harmony');
      const v22 = await DSP.centerVocal(buf, 22050, f => P('보컬 강조(간이)', 0.5 + 0.1 * f));
      const v11 = await DSP.resampleArray(v22, 22050, 11025); DSP.highpass(v11, 11025, 140);
      const PT = await DSP.yinPitch(v11, 11025, 128, f => P('멜로디 음높이 찾기', 0.6 + 0.15 * f), { fmin: 80, fmax: 800 });
      if (v22.act) PT.act = v22.act;
      aNotes = DSP.segmentNotes(PT, { gate: 0.12, vad: 0.2, range: 12 }).notes; mark('pitch');
      P('음원과 악보 박자 맞추는 중', 0.78);
      align = Sheet.alignAudio(H, aNotes, ctx.ev, ctx.meta.meter, ctx.meta.bpm);
      audioInfo = { audioBpm: +H.bpm.toFixed(2), fileBpm: ctx.meta.bpm, mul: align.mul, offBeat: align.off, match: +align.score.toFixed(3), second: +align.second.toFixed(3), audioKey: H.keyName };
      const msg = [];
      msg.push(`음원 템포 ${Math.round(H.bpm)} · 악보 템포 ${Math.round(ctx.meta.bpm)}` + (align.mul !== 1 ? ` (음원 박이 악보 박의 ${align.mul}배로 잡힘 → 맞춤)` : '') + ` · 악보 1마디 = 음원 ${align.toTime(0).toFixed(2)}초 · 음 일치 ${Math.round(align.score * 100)}%`);
      if (align.score < 0.35) warn('w1', `노래 파일과 악보가 잘 맞지 않아요(음 일치 ${Math.round(align.score * 100)}%). 같은 곡인지 확인해 주세요. 악보는 MusicXML 그대로 만들었어요.`, true);
      // 노래 시작: 음원 보컬이 처음 3음 이상 이어지는 곳 (태그 첫 구간이 연주일 때 그 앞 음표엔 가사를 안 붙임)
      let entryU = null;
      if (align.score >= 0.35) {
        const ph = []; let cur = [];
        for (const n of aNotes) { if (cur.length && n.on - cur[cur.length - 1].off > 0.5) { ph.push(cur); cur = []; } cur.push(n); }
        if (cur.length) ph.push(cur);
        const first = ph.find(p => p.length >= 3 && p[p.length - 1].off - p[0].on > 1.0);
        if (first) entryU = Math.max(0, Math.round(align.toU(first[0].on)));
      }
      audioInfo.entryU = entryU;
      ctx = Sheet.fromMusicXML(xtext, { parsed, partId: opts.partId, lyricsText: opts.lyricsText, entryU });
      ctx.log.splice(1, 0, '  노래 파일: ' + msg.join(' · '));
      // 악보에 코드가 없으면 음원 코드로 채움 (반 마디마다, 바뀔 때만)
      if (!ctx.chords.length && align.score >= 0.35) {
        const L = ctx.barLen, ch = []; let last = '';
        for (let u = 0; u < ctx.barsU.length * L; u += L / 2) {
          const t = align.toTime(u + 0.01); let bi = 0, bd = 1e9; H.beats.forEach((b, k) => { const d = Math.abs(b - t); if (d < bd) { bd = d; bi = k; } });
          const c = H.chordsBeat[bi]; if (!c || c.name === last) continue; ch.push({ u, root: c.root, q: c.q }); last = c.name;
        }
        ctx.chords = ch; ctx.log.push(`  코드: 악보에 코드가 없어 음원에서 찾은 코드 ${ch.length}개를 넣었어요`);
      }
      // 악보에도 가사 칸에도 가사가 없으면: 받아쓰기 → 음원 시각으로 악보 음표에 붙임
      if (!ctx.nly && !ctx.ev.some(e => e.ly) && opts.lyr !== 'none' && align.score >= 0.35) {
        try {
          const v16 = await DSP.resampleArray(v22, 22050, 16000);
          const r = await Lyrics.transcribe(v16, opts.lyr, (l, f, x) => P(l, 0.8 + 0.18 * f, x), { fixed: true });
          words = r.words; lyrInfo = { model: r.model, device: r.device, secs: +r.secs.toFixed(1) }; mark('lyrics');
          const syl = Score.toSyllables(words), voc = ctx.ev.filter(e => !e.inst).map(e => ({ e, on: align.toTime(e.u0), off: align.toTime(e.u1) }));
          const n = Score.alignSyllables(voc, syl);
          for (const v of voc) if (v.lyric) v.e.ly = v.lyric;
          ctx.log.push(`④ 가사: 악보에 가사가 없어 음원에서 받아쓴 ${n}음절을 음원 시각에 맞춰 붙였어요`); ctx.lyrSource = 'whisper';
        } catch (e) { log('lyrics fail', e.message); warn('w1', '가사 받아쓰기는 건너뛰었어요. ' + friendly(e).text, true); }
      }
    }
    mark('total');
    const M = ctx.meta;
    state.t1 = { H: H ? { ...H, fifths: M.fifths } : { bpm: M.bpm, keyName: M.keyName, key: { tonic: M.tonic, mode: M.mode }, fifths: M.fifths, meter: M.meter }, notes: [], words, syl: [], lyrText: '', title: opts.title || M.title || '곡', beatMul: 1, file: file ? file.name : opts.xname, buf, times, kind: 'xml', showChords: true, stems: null, LP: ctx.LP, typedInfo: null, view: 'fold', sheetCtx: ctx, align, reviewNotes:aNotes };
    ctx.meta.title = state.t1.title;
    showStems(null);
    $('o1chd').checked = true; $('chdNote').style.display = 'none';
    const flat0 = Sheet.foldCtx(ctx, { style: 'none' }).flat;
    await applySong({ song: flat0, bars: ctx.barsU.length, b0: 0, beats: null });
    const S1 = state.t1;
    T.results.score = { mode: 'xml', withAudio: !!file, file: S1.file, part: M.vid, parts: M.parts, bars: ctx.barsU.length, notes: S1.song.notes.filter(n => !n.inst).length, instFill: M.nInstFill, key: M.keyName, fifths: M.fifths, bpm: M.bpm, meter: M.meter, chords: S1.song.chords.length, lyrics: S1.song.notes.filter(n => n.lyric).length, lyrSource: ctx.lyrSource, sections: ctx.sb.map(([si, b]) => [ctx.secs[si].label, b + 1]), skipped: [...ctx.skipped.keys()].map(si => ctx.secs[si].label), audio: audioInfo, lyrInfo, fold: S1.foldInfo, sheetLog: ctx.log, times, printedLyrics: S1.song.notes.map(n => n.lyric || '').join('') };
    progDone('p1', `완료 — ${fmtDur(times.total)} 걸렸어요 (MusicXML 악보 기준${file ? ' + 노래 파일' : ''})`);
    try { $('r1').scrollIntoView({ block: 'start' }); } catch { }
    return T.results.score;
  }
  function showStems(stems, title) {
    const box = $('stems1'); if (!box) return;
    stopStemPreview();
    if (!stems) {
      box.style.display='none';for(const id of ['b1voc','b1mr','b1vocplay','b1mrplay'])$(id).onclick=null;
      return;
    }
    box.style.display = '';
    $('stemInfo').textContent = `AI 분리 ${fmtDur(stems.secs)} 걸림 (${stems.ep === 'webgpu' ? '그래픽카드' : 'CPU'} 사용)`;
    const mk = (chs, suffix) => saveFile(Mix.wavBlob(chs, 44100), safeName(title) + suffix + '.wav', 'fb1');
    $('b1voc').onclick = () => mk(stems.vocal, '(보컬만)');
    $('b1mr').onclick = () => mk(stems.acc, '(MR 반주만)');
    $('b1vocplay').onclick = () => playStem(stems.vocal, $('b1vocplay'), '▶ 보컬 듣기');
    $('b1mrplay').onclick = () => playStem(stems.acc, $('b1mrplay'), '▶ 반주 듣기');
  }
  let stemSrc=null,stemBtn=null,stemContext=null;
  function stopStemPreview(){
    const s=stemSrc,btn=stemBtn,ac=stemContext;
    stemSrc=null;stemBtn=null;stemContext=null;
    if(s){try{s.stop();}catch{}}
    if(btn)btn.textContent=btn.dataset.label;
    if(ac)ac.close().catch(()=>{});
  }
  function playStem(chs,btn,label){
    const was=stemBtn;stopStemPreview();if(was===btn)return;
    const ac=new (window.AudioContext||window.webkitAudioContext)();stemContext=ac;
    try{
      const b=ac.createBuffer(2,chs[0].length,44100);b.copyToChannel(chs[0],0);b.copyToChannel(chs[1],1);
      const s=ac.createBufferSource();s.buffer=b;s.connect(ac.destination);s.start();
      btn.dataset.label=label;btn.textContent='■ 멈춤';stemSrc=s;stemBtn=btn;
      s.onended=()=>{if(stemSrc===s)stopStemPreview();};
    }catch(e){stopStemPreview();showError('p1',e);}
  }
  // 2.4단계: 노래 파일에서 소리가 실제로 끝나는 시각 (끝의 조용한 부분 빼고) — 후주 마디까지 악보에 남기려고
  function musicEnd(x, sr) {
    const W = Math.max(1, Math.round(sr * 0.05)), n = Math.ceil(x.length / W); if (!n) return 0;
    const rms = new Float32Array(n); let peak = 0;
    for (let i = 0; i < n; i++) { const end = Math.min(x.length, (i + 1) * W); let s = 0; for (let k = i * W; k < end; k++) s += x[k] * x[k]; rms[i] = Math.sqrt(s / (end - i * W)); if (rms[i] > peak) peak = rms[i]; }
    if (!(peak > 1e-8)) return 0;
    const thr = peak * 0.01; // 최대 소리보다 40dB 작으면 조용함
    let i = n - 1; while (i > 0 && rms[i] < thr) i--;
    return Math.min(x.length, (i + 1) * W) / sr;
  }
  // build quantized song from analysis; beatMul 2 = half tempo (2 tracked beats per quarter), 0.5 = double
  function buildSong(H, notes, title, beatMul, keepLyr, preserveRhythm = false) {
    let beats = H.beats.slice(), phase = H.phase, meter = H.meter;
    if (beatMul === 2) { beats = beats.filter((_, i) => (i - phase) % 2 === 0); phase = 0; }
    else if (beatMul === 0.5) { const nb = []; for (let i = 0; i < beats.length - 1; i++) nb.push(beats[i], (beats[i] + beats[i + 1]) / 2); nb.push(beats[beats.length - 1]); beats = nb; phase = phase * 2; }
    const grid = DSP.makeGrid(beats);
    const bpm = DSP.beatBpm(beats);
    let q = Score.quantize(notes, grid, 4, !!keepLyr, preserveRhythm);
    if(H.instrumentNotes?.length){
      const extra=fitInstrumentNotes(H.instrumentNotes,grid,q);
      q=q.concat(extra).sort((a,b)=>a.u0-b.u0);
    }
    const firstNote = q.length ? q[0].u0 / 4 : 0;
    // Preserve the tracked instrumental pickup even if the first sung note
    // occurs much later; keep the existing beat phase and chord indices.
    const first = H.musicEnd > 0 ? Math.min(0, firstNote) : firstNote;
    let b0 = phase % meter; while (b0 > first) b0 -= meter;
    q.forEach(n => { n.u0 -= b0 * 4; n.u1 -= b0 * 4; });
    q = q.filter(n => n.u1 > 0);
    // chords: one per half bar, only changes
    const chords = []; let last = '';
    for (let bi = b0; bi < beats.length; bi += meter) {
      for (const hb of (meter === 4 ? [0, 2] : [0])) {
        const cnt = {};
        for (let k = 0; k < (meter === 4 ? 2 : 3); k++) {
          const t = beats[bi + hb + k]; if (t == null) continue;
          const oi = nearestIdx(H.beats, t); const c = H.chordsBeat[oi]; if (!c) continue;
          cnt[c.name] = cnt[c.name] || { c, n: 0 }; cnt[c.name].n += k === 0 ? 1.5 : 1;
        }
        const best = Object.values(cnt).sort((a, b) => b.n - a.n)[0]; if (!best) continue;
        if (best.c.name !== last || hb === 0 && chords.length && (bi - b0) % (meter * 4) === 0) { chords.push({ u: (bi - b0 + hb) * 4, root: best.c.root, q: best.c.q, name: best.c.name }); last = best.c.name; }
      }
    }
    const lastNote = q.length ? q[q.length - 1].u1 : 0;
    let endU = Math.ceil(Math.max(lastNote, meter * 4) / (meter * 4)) * meter * 4;
    // 2.4단계: 마지막 노래 뒤 후주(반주만 있는 마디)도 소리가 끝날 때까지 마디로 남김
    if (Number.isFinite(H.musicEnd) && H.musicEnd > 0) {
      // A final partial beat may start a new measure, even beyond the last
      // tracked beat. Use continuous beat position rather than flooring it.
      const endBeat = grid.pos(H.musicEnd) - b0;
      const uEnd = Math.ceil(Math.max(0, endBeat - 1e-9) / meter) * meter * 4;
      if (uEnd > endU) endU = uEnd;
    }
    const song = { title, fifths: H.fifths, mode: H.key.mode, meter, bpm, notes: q, chords: chords.filter(c => c.u < endU), nBars: endU / (meter * 4) };
    return { song, bars: Math.max(endU / (meter * 4), Math.ceil(Math.max(lastNote, ...song.chords.map(c => c.u + 1)) / (meter * 4))), b0, beats, grid };
  }
  function nearestIdx(arr, t) { let lo = 0, hi = arr.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= t) lo = m; else hi = m; } return Math.abs(arr[lo] - t) <= Math.abs(arr[hi] - t) ? lo : hi; }
  // 2.3단계: 구간 연습기호 + 반복 정리 (데스크톱 v1.7.4 방식 — Sheet.foldCtx). S.song = 펼친 악보(MIDI·④용), S.shown = 화면·저장용
  //   MusicXML 경로: S.sheetCtx (악보 음표에 가사를 배치한 상태) · 음원 경로 + 구간 태그: Sheet.ctxFromSong · 태그 없음: 2.2 선율 닮음 찾기
  function foldSong(S) {
    const song = S.song, style = S.preserveRhythm ? 'none' : $('o1rstyle').value, unify = !S.preserveRhythm && $('o1unify').checked;
    $('o1rstyle').disabled = $('o1unify').disabled = !!S.preserveRhythm;
    if (S.preserveRhythm) $('o1rstyle').value = 'none';
    let res = null, folded = null, flat, lines = [], map = null, nIn = null, nOut = null, unified = 0;
    if (S.sheetCtx) {
      res = Sheet.foldCtx(S.sheetCtx, { style, unify });
      flat = res.flat; folded = res.folded; lines = S.sheetCtx.log.concat(res.log);
      if (!S.showChords) { flat.chords = []; if (folded) folded.chords = []; }
      S.song = flat; S.secMarks = S.sheetCtx.sb.map(([si, b]) => ({ bar: b, label: S.sheetCtx.secs[si].label }));
      map = res.map; nIn = res.nBarsIn; nOut = res.nBarsOut; unified = res.unifiedBars.length;
    } else {
      // 2.4단계: 전주·간주·후주(노래 없는 마디)를 구간으로 표시 · 녹음에 없는 반복 구간 건너뛰기 · 음원 선율이 닮은 2절은 1절 음표로 맞춰 접기
      let prep = null, base = song;
      if (S.LP && S.LP.hasTags) {
        prep = Sheet.audioPrep(song, S.LP, Form.sectionBars(song, S.LP), S.unitAnch, { unify: unify && style !== 'none' });
        S.secMarks = prep.marks; base = prep.flat;
      } else S.secMarks = Form.addInstrumental(song, [], { voice: S.kind === 'vocal' || !!S.stems });
      flat = { ...base, marks: {} };
      for (const m of S.secMarks) if (m.label) (flat.marks[m.bar] = flat.marks[m.bar] || {}).reh = m.label;
      const autoN = S.secMarks.filter(m => m.auto).map(m => `${m.label}(${m.bar + 1}마디)`);
      const pre = (autoN.length ? ['  전주·간주·후주 자동 표시 (노래 없는 마디): ' + autoN.join(', ')] : []).concat(prep ? prep.lines : []);
      if (S.LP && S.LP.hasTags && S.secMarks.filter(m => m.label).length >= 2) {
        const marksF = prep.marks.map(m => ({ ...m })); // 맞춘 2절 자리
        res = Sheet.foldCtx(Sheet.ctxFromSong(prep.reg, S.LP, marksF), { style, unify });
        lines = pre.concat(res.log); folded = res.folded; map = res.map; nIn = res.nBarsIn; nOut = res.nBarsOut; unified = res.unifiedBars.length;
        if (folded && !S.showChords) folded.chords = [];
      } else if (style === 'none') lines = pre.concat(['⑥ 반복 표기: 「펼쳐 쓰기」 — 처음부터 끝까지 펼쳐 씀']);
      else {
        const R = Form.findRepeats(song, null);
        let plans = R.plans;
        if (style === 'rep' && plans.some(p => p.kind === 'repeat')) plans = plans.filter(p => p.kind === 'repeat');
        if (style === 'ds' && plans.some(p => p.kind === 'ds')) plans = plans.filter(p => p.kind === 'ds');
        lines = pre.concat(['⑥ 가사 칸에 구간 이름이 없어 선율이 되풀이되는 곳을 찾았어요 (마디가 거의 같아야 접음)']).concat(R.log.map(l => '  ' + l));
        if (plans.length) { const F = Form.fold(song, plans, S.secMarks); folded = F.song; map = F.map; nIn = F.nBarsIn; nOut = F.nBarsOut; }
      }
    }
    S.fold = folded ? { song: folded, map, nBarsIn: nIn, nBarsOut: nOut } : null;
    S.flat = flat;
    S.shown = S.fold && S.view !== 'unfold' ? S.fold.song : flat;
    const mk = folded ? Object.values(folded.marks || {}) : [];
    const kinds = [];
    if (mk.some(m => m.fwd)) kinds.push('되돌이표 ‖: :‖'); if (mk.some(m => m.endStart)) kinds.push('1·2번 괄호');
    if (mk.some(m => m.ds)) kinds.push(mk.find(m => m.ds).ds === 'D.S. al Fine' ? 'D.S. al Fine' : 'D.S. al Coda');
    S.foldInfo = { on: style !== 'none', style, unify, barsIn: nIn, barsOut: nOut, kinds, unifiedBars: unified, view: S.shown === flat ? 'unfolded' : 'folded', plans: res ? res.plans.map(p => ({ kind: p.kind, a: (p.a ?? p.a1) + 1, L: p.L ?? p.K, e: p.e, G: p.G, skip: (p.skip || []).map(x => [x[0] + 1, x[1]]), unified: !!p.uni })) : [], log: lines, skipped: res ? res.skipped : [], orderOk: res ? res.orderOk : null };
    const esc = t => t.replace(/</g, '&lt;');
    $('foldLogTxt').innerHTML = lines.map(l => `<div class="${/✔/.test(l) ? 'ok' : /→ 안 됨|✗|⚠/.test(l) ? 'no' : ''}">${esc(l)}</div>`).join('') || '<div>반복 후보 없음</div>';
    $('foldSum').textContent = style === 'none' ? '「펼쳐 쓰기」 — 접지 않은 악보예요' : folded ? `${nIn}마디 → ${nOut}마디로 줄였어요 (${kinds.join(' · ')})` + (unified ? ` · 2절 ${unified}마디는 1절 음표로 통일` : '') : '접을 만큼 반복되는 구간을 찾지 못해 펼친 악보예요 (아래 "반복 구간 찾기 결과"에 이유가 있어요)';
    $('b1unfold').style.display = folded ? '' : 'none';
    $('b1unfold').textContent = S.view === 'unfold' ? '접은 악보로 보기' : '펼친 악보로 보기';
    log('fold', { ...S.foldInfo, log: undefined });
  }
  // 2.4단계: 악보 표기(빔·붙임줄·이음줄) 한 줄 — 데스크톱 v1.7.6 로그와 같은 말
  function engraveNote() {
    const E = Score.lastEngrave, box = $('foldLogTxt'); T.results.engrave = { ...E };
    if (!box) return;
    const old = box.querySelector('.eng'); if (old) old.remove();
    const d = document.createElement('div'); d.className = 'eng';
    d.textContent = `악보 표기(2.4): 8·16분음표를 박(4/4에서 8분음표만이면 반 마디)마다 빔으로 묶음 ${E.beams}묶음 · 박·마디 가운데를 넘는 음은 붙임줄로 나눔 · 쉼표는 박 위치에` + (E.held ? ` · 가사 없이 이어지는 같은 음 → 붙임줄 ${E.held}곳` : '') + (E.slurs ? ` · 한 글자 여러 음(멜리스마) 이음줄 ${E.slurs}곳` : '');
    box.appendChild(d);
  }
  let reviewAudio, reviewSource;
  function scoreDifferences(S){
    const song=S.shown, raw=S.reviewNotes;
    if(!song || !raw?.length || (!S.align && !S.beatsUsed?.length))return [];
    const grid=S.align?null:DSP.makeGrid(S.beatsUsed);
    const time=S.align?S.align.toTime:u=>grid.time(u/4+S.b0);
    const units=S.align?S.align.toU:t=>(grid.pos(t)-S.b0)*4;
    const len=(song.meter||4)*4, visits=new Map(), result=[];
    if(S.fold && S.view!=='unfold')S.fold.map?.forEach(({bar,pass},i)=>{
      if(bar==null)return;
      if(!visits.has(bar))visits.set(bar,[]);
      visits.get(bar).push({shift:(i-bar)*len,pass});
    });
    const sources=[raw,S.H?.instrumentNotes||[]];
    song.notes.forEach((n,idx)=>{
      const bar=Math.floor(n.u0/len);
      for(const {shift,pass} of visits.get(bar)||[{shift:0,pass:1}]){
        const start=time(n.u0+shift),end=time(n.u1+shift);
        if(!(end>start))continue;
        let best=null,weight=0;
        for(const r of sources[n.inst?1:0]){
          if(r.on>=end)break;
          if(r.off<=start)continue;
          const overlap=Math.min(end,r.off)-Math.max(start,r.on);
          if(overlap<.08 || overlap<.45*Math.min(end-start,r.off-r.on))continue;
          const w=overlap/(Math.max(end,r.off)-Math.min(start,r.on));
          if(w>weight){best=r;weight=w;}
        }
        if(!best)continue;
        const delta=best.on-start, offset=units(best.on)-shift;
        const pitch=best.pitch!==n.pitch && weight>=.45 && best.off-best.on>=.14;
        const timing=!n.tiePrev && !n.preserveAttack && weight>=.4 && Math.abs(delta)>=.085 &&
          Math.abs(offset-n.u0)>=.75 && Math.abs(offset-n.u0)<=2;
        if(pitch||timing)result.push({idx,bar,pass,start,end,pitch:n.pitch,target:pitch?best.pitch:n.pitch,
          at:timing?Math.round(offset):n.u0,delta:timing?Math.round(delta*1000):0});
      }
    });
    return result.sort((a,b)=>a.start-b.start);
  }
  function reviewPanel(S,host){
    if(reviewSource){reviewSource.stop();reviewSource=null;}
    if(!S.buf || !S.reviewNotes?.length)return;
    const rows=scoreDifferences(S), box=document.createElement('details'), title=document.createElement('summary');
    title.textContent='원곡과 음정·박자 비교 · 확인 후보 '+rows.length+'곳';
    box.append(title,'원음에서 추정한 값입니다. 원곡을 듣고 편집창에서 확인한 뒤 적용하세요. 접힌 마디의 음표 수정은 모든 절에 적용됩니다.');
    const name=p=>['도','도♯','레','레♯','미','파','파♯','솔','솔♯','라','라♯','시'][p%12]+(Math.floor(p/12)-1);
    for(const x of rows){
      const row=document.createElement('div'), play=document.createElement('button'), edit=document.createElement('button');
      row.className='row';play.type=edit.type='button';play.className=edit.className='btn';
      row.append((x.bar+1)+'마디 · '+x.pass+'회차 · '+x.start.toFixed(2)+'초 '+
        (x.pitch!==x.target?name(x.pitch)+' → '+name(x.target)+' ':'')+
        (x.delta?'원음이 '+Math.abs(x.delta)+'ms '+(x.delta>0?'늦음':'빠름'):''));
      play.textContent='원곡 듣기';edit.textContent='수정값 보기';
      play.onclick=async()=>{
        try{
          reviewAudio ||=new AudioContext();await reviewAudio.resume();
          if(reviewSource)reviewSource.stop();
          const src=reviewAudio.createBufferSource();reviewSource=src;
          src.buffer=S.buf;src.connect(reviewAudio.destination);
          const from=Math.max(0,x.start-.6);
          src.onended=()=>{play.textContent='원곡 듣기';if(reviewSource===src)reviewSource=null;};
          play.textContent='다시 듣기';src.start(0,from,Math.min(5,x.end+.5-from));
        }catch{play.textContent='재생 실패';}
      };
      edit.onclick=()=>{
        AnnieEditor.focusLyric(x.idx,x.pass);
        const n=S.shown.notes[x.idx];
        $('aeNotePitch').value=x.target;
        if(x.at>=0 && x.at<n.u1){
          $('aeNoteStart').value=x.at/4;$('aeNoteDuration').value=(n.u1-x.at)/4;
        }
        $('aeNoteApply').scrollIntoView({block:'center'});$('aeNotePitch').focus();
      };
      row.append(play,edit);box.append(row);
    }
    host.append(box);
  }
  function applyStatsOnly() {
    const S = state.t1, song = S.song, nLy = song.notes.filter(n => n.lyric).length;
    const check=$('scoreCheck1');
    if(check){
      const shown=S.shown||song, issues=[];
      shown.notes.forEach((n,idx)=>{
        if(n.inst)return;
        for(const [v,val] of Object.entries({1:n.lyric,2:n.lyric2,...n.lyricN})){
          const word=String(val||'').normalize('NFC');
          if((word.match(/[가-힣]/g)||[]).length>1)
            issues.push({idx,v:+v,word,bar:1+Math.floor(n.u0/((shown.meter||4)*4))});
        }
      });
      check.replaceChildren('현재 악보 · 기악 음표 '+shown.notes.filter(n=>n.inst).length+'개 · 한 음표에 한글 여러 음절 '+issues.length+'곳');
      if(issues.length){
        const list=document.createElement('details'),title=document.createElement('summary');
        title.textContent='가사 확인할 마디 보기';list.append(title);
        for(const x of issues){
          const b=document.createElement('button');b.type='button';b.className='btn';
          b.textContent=x.bar+'마디 · '+x.v+'절 '+x.word;
          b.onclick=()=>AnnieEditor.focusLyric(x.idx,x.v);list.append(b);
        }
        check.append(list);
      }
      reviewPanel(S,check);
    }
    if (S.sheetCtx) {
      const M = S.sheetCtx.meta;
      $('s1').innerHTML = [['템포', `${Math.round(song.bpm)} BPM` + (S.align ? '' : '')], ['조성(키)', `${M.keyName} (${M.mode === 'major' ? '장조' : '단조'})`], ['박자', `${M.meter}/4`], ['마디 수', S.fold && S.shown !== S.flat ? `${S.fold.nBarsIn} → ${S.fold.nBarsOut} (접음)` : S.sheetCtx.barsU.length], ['음표 수', song.notes.filter(n => !n.inst).length + (M.nInstFill ? ` (+전주·간주 ${M.nInstFill})` : '')], ['코드', S.showChords ? `${song.chords.length}개 표시` : '숨김'], ['가사 음절', nLy ? `${song.notes.reduce((t, n) => t + (n.lyric ? (Sheet.unitsOf(n.lyric).length || 1) : 0), 0)}` + (S.sheetCtx.lyrSource === 'file' ? ' (악보 가사)' : S.sheetCtx.lyrSource === 'typed' ? ' (넣은 가사)' : ' (음원 받아쓰기)') : '없음'], ['걸린 시간', S.times.total ? fmtDur(S.times.total) : '계산 중']]
        .map(([a, b]) => `<div class="stat"><small>${a}</small><b>${b}</b></div>`).join('');
      return;
    }
    $('s1').innerHTML = [
      ['템포', `${Math.round(song.bpm)} BPM`], ['조성(키)', `${S.H.keyName} (${S.H.key.mode === 'major' ? '장조' : '단조'})`], ['박자', `${song.meter}/4`],
      ['마디 수', S.fold && S.shown !== S.flat ? `${S.bars} → ${S.fold.nBarsOut} (접음)` : S.bars], ['음표 수', song.notes.length], ['코드', S.showChords ? `${song.chords.length}개 표시` : '숨김'], ['가사 음절', S.syl.length ? `${nLy} / ${S.syl.length}` + (S.LP ? ' (넣은 가사)' : '') : '안 함'], ['걸린 시간', S.times.total ? fmtDur(S.times.total) : '계산 중']
    ].map(([a, b]) => `<div class="stat"><small>${a}</small><b>${b}</b></div>`).join('');
  }
  async function applySong(r) {
    const S = state.t1; if (!S.showChords) r.song.chords = []; S.song = r.song; S.bars = r.bars; S.b0 = r.b0; S.beatsUsed = r.beats;
    $('tempoRow').style.display = S.sheetCtx ? 'none' : '';
    foldSong(S);
    S.xml = Score.toMusicXML(S.shown); engraveNote();
    applyStatsOnly();
    $('r1').style.display = '';
    $('b4from1').disabled = false;
    $('b1rawmid').style.display = S.performanceNotes?.length ? '' : 'none';
    try { await renderScore(S.xml); } catch (e) { $('scoreBox').innerHTML = `<div class="note bad">악보 그리기 실패: ${esc4(e.message)}</div>`; log('osmd fail', e.message); }
    T.results.xmlLen = S.xml.length; T.results.foldNow = S.foldInfo;
    if (typeof AnnieEditor !== 'undefined') AnnieEditor.mount();
  }
  async function createBlankSong() {
    const title = ($('o1title').value || '새 자작곡').trim();
    const song = {
      title, fifths: 0, mode: 'major', meter: 4, bpm: 100, nBars: 4,
      notes: [
        { u0: 0, u1: 4, pitch: 60, lyric: '도' },
        { u0: 4, u1: 8, pitch: 62, lyric: '레' },
        { u0: 8, u1: 12, pitch: 64, lyric: '미' },
        { u0: 12, u1: 16, pitch: 65, lyric: '파' },
      ],
      chords: [{ u: 0, root: 0, q: '' }, { u: 16, root: 5, q: '' }, { u: 32, root: 7, q: '' }, { u: 48, root: 0, q: '' }],
      marks: {}
    };
    state.t1 = {
      _edited: true, title, song, shown: song, flat: song, bars: 4, b0: 0, beatMul: 1,
      H: { bpm: 100, keyName: 'C', key: { tonic: 0, mode: 'major' }, fifths: 0 },
      syl: [], LP: null, showChords: true, times: { total: 0.1 }, view: 'unfold'
    };
    state.t1.xml = Score.toMusicXML(song);
    showStems(null,title);
    $('o1rstyle').disabled = $('o1unify').disabled = false; $('b1rawmid').style.display = 'none';
    engraveNote(); applyStatsOnly();
    $('r1').style.display = ''; $('b4from1').disabled = false; $('tempoRow').style.display = 'none';
    try { await renderScore(state.t1.xml); } catch (e) { log('osmd fail', e.message); }
    if (typeof AnnieEditor !== 'undefined') AnnieEditor.mount();
  }
  async function applyEditedSong(S) {
    S.xml = Score.toMusicXML(S.shown);
    engraveNote(); applyStatsOnly();
    try { await renderScore(S.xml); } catch (e) { log('osmd fail', e.message); }
  }
  function t1Init() {
    fillLyricOptions('o1lyr');
    $('o1kind').onchange = () => { $('o1sepf').style.display = $('o1kind').value === 'full' ? '' : 'none'; };
    let file = null, xfile = null, xparsed = null, xtext = null;
    const modeUI = () => {
      const x = !!xfile, a = !!file;
      $('b1go').disabled = !(x || a);
      $('o1audiorow').style.display = x ? 'none' : '';
      $('o1partrow').style.display = x ? '' : 'none';
      $('b1aclear').style.display = x && a ? '' : 'none';
      const n = $('xmlNote'); n.style.display = x ? '' : 'none';
      n.innerHTML = !x ? '' : a ? '<b>노래 파일 + MusicXML</b>: 음표·리듬·조표·코드는 <b>악보 그대로</b> 써요. 노래 파일은 <b>박자 맞춤·노래 시작 위치·코드(악보에 없을 때)·③ 반주기 재생</b>에 써요. 빠른 방식으로 분석해서 AI 분리 없이 1~2분이면 끝나요.'
        : '<b>MusicXML만</b>: 음표·리듬·조표·코드는 악보 그대로 쓰고, 가사는 악보에 있던 가사(없으면 아래 가사 칸)를 써요. AI 분리·받아쓰기가 없어 <b>몇 초면 끝나요</b>. ③ 반주기는 악보대로 만든 반주로 틀어요.';
      est1();
    };
    dropInit('d1', 'f1', 'f1n', f => { file = f; if (!$('o1title').value) $('o1title').value = f.name.replace(/\.[^.]+$/, '').replace(/-[0-9a-f]{12}$/, ''); durationOf(f).then(d => { dur1 = d; est1(); }); modeUI(); });
    dropInit('d1x', 'f1x', 'f1xn', async f => {
      warn('w1', '');
      try {
        xtext = await xmlTextOf(f); xparsed = Sheet.partsOf(xtext); xfile = f;
        const sel = $('o1part'); sel.innerHTML = '';
        for (const p of xparsed.parts) { const o = document.createElement('option'); o.value = p.id; o.textContent = `${p.name || p.id} — 음표 ${p.notes}개${p.lyrics ? ` · 가사 ${p.lyrics}음절` : ''}${p.id === xparsed.vid ? ' (자동 선택)' : ''}`; o.disabled = !p.notes; sel.appendChild(o); }
        sel.value = xparsed.vid;
        if (!$('o1title').value || file === null) $('o1title').value = xparsed.X.title || f.name.replace(/\.[^.]+$/, '').replace(/-[0-9a-f]{12}$/, '');
        T.results.xmlParts = { parts: xparsed.parts, vid: xparsed.vid, title: xparsed.X.title };
      } catch (e) { xfile = null; xtext = null; xparsed = null; $('f1xn').textContent = ''; warn('w1', '악보 파일을 읽지 못했어요: ' + e.message); T.results.xmlPartsError = e.message; }
      modeUI();
    });
    $('b1xclear').onclick = () => { xfile = xtext = xparsed = null; $('f1x').value = ''; $('f1xn').textContent = ''; modeUI(); };
    $('b1aclear').onclick = () => { file = null; $('f1').value = ''; $('f1n').textContent = ''; modeUI(); };
    if ($('b1new')) $('b1new').onclick = createBlankSong;
    $('b1go').onclick = async () => {
      $('b1go').disabled = true;
      try {
        if (xfile) await makeScoreXML(file, xtext, xparsed, { partId: $('o1part').value, lyr: $('o1lyr').value, title: $('o1title').value, lyricsText: $('o1lyrtext').value, xname: xfile.name });
        else await makeScore(file, { pitchMode: $('o1pitchMode')?.value || 'scale', kind: $('o1kind').value, sep: $('o1sep').value, lyr: $('o1lyr').value, title: $('o1title').value, lyricsText: $('o1lyrtext').value });
      }
      catch (e) { log('t1 error', e.stack || e.message); showError('p1', e, () => $('b1go').click()); T.results.error1 = e.message; T.results.error1Friendly = friendly(e).text; }
      $('b1go').disabled = false;
    };
    let dur1 = 0;
    const est1 = () => xfile ? ($('est1').innerHTML = `<b>⏱ 예상 시간: ${file ? '1~2분' : '몇 초'}</b> (MusicXML 악보 기준 · AI 분리 없음)`) : showEstimate('est1', dur1 || 210, { sep: $('o1kind').value === 'full' && $('o1sep').value === 'ai', lyr: $('o1lyr').value, typed: /[가-힣A-Za-z]/.test($('o1lyrtext').value.replace(/^\s*[\[({【<（].*$/gm, '')) }, !!dur1);
    ['o1kind', 'o1sep', 'o1lyr'].forEach(id => $(id).addEventListener('change', est1));
    est1();
    const re = mul => { const S = state.t1; S.beatMul = S.beatMul * mul; if (S.beatMul > 2) S.beatMul = 2; if (S.beatMul < 0.5) S.beatMul = 0.5; applySong(buildSong(S.H, S.notes, S.title, S.beatMul, !!S.LP, S.preserveRhythm)); };
    $('b1half').onclick = () => re(2); $('b1dbl').onclick = () => re(0.5);
    $('o1chd').onchange = () => { const S = state.t1; if (!S) return; S.showChords = $('o1chd').checked; if (S.sheetCtx) { refold(); T.results.chordToggle = { shown: S.showChords }; return; } applySong(buildSong(S.H, S.notes, S.title, S.beatMul, !!S.LP, S.preserveRhythm)); T.results.chordToggle = { shown: S.showChords, n: S.song.chords.length }; };
    $('b1xml').onclick = () => { const S = state.t1; saveFile(new Blob([S.xml], { type: 'application/vnd.recordare.musicxml+xml' }), safeName(S.title) + '.musicxml', 'fb1', { text: S.xml }); };
    $('b1mid').onclick = () => { const S = state.t1; const m = Score.toMIDI(S.song); saveFile(new Blob([m], { type: 'audio/midi' }), safeName(S.title) + '.mid', 'fb1'); };
    $('b1rawmid').onclick = () => {
      const S = state.t1; if (!S?.performanceNotes?.length) return;
      try {
        const m = Score.toPerformanceMIDI(S.song, S.performanceNotes);
        saveFile(new Blob([m], { type: 'audio/midi' }), safeName(S.title) + '_원곡시각.mid', 'fb1');
      } catch (e) { warn('w1', e.message, true); }
    };
    $('b1pdf').onclick = () => {
      if (sandboxed) { const fb = $('fb1'); fb.classList.add('on'); fb.innerHTML = '<div class="note">이 화면(보안 상자)에서는 인쇄 창이 열리지 않아요. <b>독립 실행판</b>에서 "PDF로 저장 / 인쇄"를 누르고 프린터를 "PDF로 저장"으로 고르세요. 또는 MusicXML을 복사해 MuseScore에서 PDF로 내보내세요.</div>'; }
      try { window.print(); } catch (e) { log('print fail', e.message); }
    };
    const reStyle = () => { const S = state.t1; if (!S || !S.song) return; S.view = 'fold'; refold(); };
    $('o1rstyle').onchange = reStyle; $('o1unify').onchange = reStyle;
    $('b1unfold').onclick = () => { const S = state.t1; if (!S || !S.song) return; S.view = S.view === 'unfold' ? 'fold' : 'unfold'; refold(); };
    const refold = async () => { const S = state.t1; foldSong(S); S.xml = Score.toMusicXML(S.shown); engraveNote(); applyStatsOnly(); try { await renderScore(S.xml); } catch (e) { log('osmd fail', e.message); } T.results.foldNow = { ...S.foldInfo, log: undefined, logText: S.foldInfo.log }; T.results.xmlLen = S.xml.length; T.results.refoldN = (T.results.refoldN || 0) + 1; if (typeof AnnieEditor !== 'undefined') AnnieEditor.mount(); };
    const lyrInfo1 = () => { const t = $('o1lyrtext').value; if (!t.trim()) { $('lyr1info').dataset.def = $('lyr1info').dataset.def || $('lyr1info').innerHTML; $('lyr1info').innerHTML = $('lyr1info').dataset.def; T.results.lyr1 = null; est1(); return; }
      $('lyr1info').dataset.def = $('lyr1info').dataset.def || $('lyr1info').innerHTML;
      const P = Form.parseLyrics(t); const tags = P.sections.filter(x => x.label);
      $('lyr1info').innerHTML = `✔ 글자 <b>${P.units.length}</b>개` + (tags.length ? ` · 구간 <b>${tags.length}</b>개: ` + tags.map(x => `<span class="sectag ${x.instrumental ? 'inst' : ''}">${x.label.replace(/</g, '&lt;')}${x.instrumental ? ' (연주)' : ''}</span>`).join(' ') : ' · 구간 이름 없음 (반복 구간은 선율로 찾아요)') + '<br>노래 파일만 넣을 때 받아쓰기 모델은 글자 <b>시각만</b> 맞추는 데 써요.';
      T.results.lyr1 = { units: P.units.length, sections: P.sections.map(x => [x.tag, x.label, x.n]) }; est1(); };
    let lyrT1 = null; $('o1lyrtext').addEventListener('input', () => { clearTimeout(lyrT1); lyrT1 = setTimeout(lyrInfo1, 250); });
    $('b1to3').onclick = () => { const S = state.t1; showTab('t3'); openBanjugiFromScore(S); };
    $('b1to4').onclick = () => { showTab('t4'); loadScoreFrom1(); };
  }

  // =====================================================================================
  // ② 믹스·마스터링
  function t2Init() {
    let fv = null, fm = null;
    const upd = () => $('b2go').disabled = !(fv || fm);
    dropInit('d2a', 'f2a', 'f2an', f => { fv = f; upd(); });
    dropInit('d2b', 'f2b', 'f2bn', f => { fm = f; upd(); });
    const sl = (id, out, fmt) => { const s = $(id); const f = () => $(out).textContent = fmt(+s.value); s.oninput = f; f(); };
    sl('o2vd', 'v2vd', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v)); sl('o2md', 'v2md', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v)); sl('o2t', 'v2t', v => '−' + Math.abs(v)); sl('o2rv', 'v2rv', v => v);
    sl('o2eql', 'v2eql', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v));
    sl('o2eqm', 'v2eqm', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v));
    sl('o2eqh', 'v2eqh', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v));
    sl('o2width', 'v2width', v => v);
    if ($('o2preset')) $('o2preset').onchange = () => {
      const p = Mix.PRESETS[$('o2preset').value]; if (!p) return;
      $('o2eql').value = p.eqLow; $('o2eql').oninput();
      $('o2eqm').value = p.eqMid; $('o2eqm').oninput();
      $('o2eqh').value = p.eqHigh; $('o2eqh').oninput();
      $('o2width').value = p.width; $('o2width').oninput();
      $('o2t').value = p.target; $('o2t').oninput();
      $('o2warm').checked = p.warmth;
    };
    // Optional level matching using decoded audio, without changing the source files.
    const auto=document.createElement('button');auto.type='button';auto.className='btn';auto.textContent='보컬·반주 자동 음량 맞춤';
    const status=document.createElement('span');status.className='hint';status.setAttribute('role','status');
    $('b2go').before(auto,status);
    let matching=false;
    function rmsDb(buffer){
      let sum=0,n=0;
      for(let c=0;c<buffer.numberOfChannels;c++){
        const a=buffer.getChannelData(c);
        for(let i=0;i<a.length;i+=4){const v=a[i];if(Math.abs(v)>0.001){sum+=v*v;n++;}}
      }
      return n?10*Math.log10(sum/n):null;
    }
    auto.onclick=async()=>{
      if(matching)return;
      if(!fv||!fm){status.textContent='보컬과 반주 파일을 각각 선택하세요.';return;}
      const vFile=fv,mFile=fm;matching=true;auto.disabled=true;status.textContent='음량 분석 중…';
      try{
        const v=rmsDb(await DSP.decodeFile(vFile)),m=rmsDb(await DSP.decodeFile(mFile));
        if(fv!==vFile||fm!==mFile){status.textContent='파일이 바뀌었습니다. 다시 분석하세요.';return;}
        if(v===null||m===null){status.textContent='무음 파일은 자동 조정할 수 없습니다.';return;}
        const gain=Math.max(-6,Math.min(9,Math.round((m-v+2)*2)/2));
        $('o2vd').value=gain;$('o2vd').oninput();$('o2md').value=0;$('o2md').oninput();
        status.textContent='보컬 '+gain+' dB / 반주 0 dB 적용. RMS 기반 시작값이며 재생 후 조정하세요.';
      }catch(e){status.textContent='음량 분석 실패: '+(e.message||e);}
      finally{matching=false;auto.disabled=false;}
    };
    $('b2go').onclick = async () => {
      $('b2go').disabled = true; const t0 = performance.now();
      try {
        prog('p2', '파일 읽는 중', 0.01);
        const vocal = fv ? await DSP.decodeFile(fv) : null, mr = fm ? await DSP.decodeFile(fm) : null;
        const single = !(vocal && mr);
        const r = await Mix.mixMaster({ vocal: single ? null : vocal, mr: single ? (vocal || mr) : mr, vocalDb: +$('o2vd').value, mrDb: single ? 0 : +$('o2md').value, target: +$('o2t').value, reverb: single ? 0 : +$('o2rv').value / 100, eqLow: +($('o2eql')?.value || 0), eqMid: +($('o2eqm')?.value || 0), eqHigh: +($('o2eqh')?.value || 0), stereoWidth: +($('o2width')?.value || 100), warmth: !!$('o2warm')?.checked }, (l, f) => prog('p2', l, f));
        const secs = ((performance.now() - t0) / 1000).toFixed(1);
        // 사용자 규칙: 보컬+반주 믹스는 '곡제목(내목소리 원키)' 이름으로 저장. 한 파일 마스터링은 '_마스터'
        const base = s => s.name.replace(/\.[^.]+$/, '').replace(/[ _-]*(\(?\s*(MR|mr|inst|Inst|반주|instrumental)\s*\)?|\(?\s*(vocal|Vocal|보컬|리드보컬)\s*\)?)$/, '').trim();
        state.t2 = { ...r, name: single ? safeName(base(fv || fm)) + '_마스터' : safeName(base(fm)) + '(내목소리 원키)' };
        showMixStats('s2', r.stats, secs);
        $('r2').style.display = '';
        progDone('p2', `완료 — ${secs}초`);
        T.results.mix = { ...r.stats, secs: +secs, name: state.t2.name };
        abInit(r);
      } catch (e) { log('t2 error', e.stack || e.message); showError('p2', e); T.results.error2 = e.message; }
      $('b2go').disabled = false;
    };
    $('b2wav').onclick = () => saveFile(Mix.wavBlob(state.t2.master), state.t2.name + '.wav', 'fb2');
    $('b2mp3').onclick = async () => { prog('p2', 'MP3 만드는 중', 0); const b = await Mix.mp3Blob(state.t2.master, 44100, 192, f => prog('p2', 'MP3 만드는 중', f)); progDone('p2', `MP3 완료 (${(b.size / 1e6).toFixed(1)} MB)`); T.results.mp3 = b.size; saveFile(b, state.t2.name + '.mp3', 'fb2'); };
  }
  function showMixStats(id, s, secs) {
    $(id).innerHTML = [['처리 후 음량', `${s.lufs.toFixed(1)} LUFS`], ['트루피크', `${fmtDb(s.tp)} dBTP`], ['샘플 피크', `${fmtDb(s.sp)} dBFS`], ['처리 전 음량', `${s.beforeLufs.toFixed(1)} LUFS`], ['처리 전 트루피크', `${fmtDb(s.beforeTp)} dBTP`], ['클리핑', s.tp <= -0.9 ? '없음 ✔' : '주의'], ['길이', fmtT(s.secs)], ['걸린 시간', secs + '초']]
      .map(([a, b]) => `<div class="stat"><small>${a}</small><b>${b}</b></div>`).join('');
  }
  let ab = null;
  function abInit(r) {
    if (ab) ab.stop();
    const before = Mix.lufs(r.before), g = Mix.dB(r.stats.lufs - before); // loudness-matched A
    const A = Mix.arrToBuffer(r.before.map(c => c.map(v => Math.max(-1, Math.min(1, v * g))))), B = Mix.arrToBuffer(r.master);
    let ctx = null, sa, sb, ga, gb, startAt = 0, offset = 0, playing = false, which = 'B', raf;
    const set = w => { which = w; $('b2A').classList.toggle('on', w === 'A'); $('b2B').classList.toggle('on', w === 'B'); $('b2A').style.background = w === 'A' ? '#ffe36e' : ''; $('b2B').style.background = w === 'B' ? '#ffe36e' : ''; if (ga) { ga.gain.value = w === 'A' ? 1 : 0; gb.gain.value = w === 'B' ? 1 : 0; } };
    const stop = () => { if (!playing) return; offset += ctx.currentTime - startAt; try { sa.stop(); sb.stop(); } catch { } playing = false; $('b2play').textContent = '▶ 재생'; cancelAnimationFrame(raf); };
    const play = () => {
      ctx = ctx || new AudioContext(); if (offset >= B.duration) offset = 0;
      sa = ctx.createBufferSource(); sa.buffer = A; sb = ctx.createBufferSource(); sb.buffer = B; ga = ctx.createGain(); gb = ctx.createGain();
      sa.connect(ga); ga.connect(ctx.destination); sb.connect(gb); gb.connect(ctx.destination); set(which);
      startAt = ctx.currentTime + 0.05; sa.start(startAt, offset); sb.start(startAt, offset); playing = true; $('b2play').textContent = '❚❚ 멈춤';
      const tick = () => { const t = offset + ctx.currentTime - startAt; $('b2pos').textContent = `${fmtT(t)} / ${fmtT(B.duration)}`; $('b2seek').value = 1000 * t / B.duration; if (t >= B.duration) { stop(); offset = 0; } else raf = requestAnimationFrame(tick); }; tick();
    };
    $('b2play').onclick = () => playing ? stop() : play();
    $('b2A').onclick = () => set('A'); $('b2B').onclick = () => set('B');
    $('b2seek').oninput = () => { const was = playing; stop(); offset = B.duration * $('b2seek').value / 1000; if (was) play(); };
    set('B'); ab = { stop };
  }

  // =====================================================================================
  // ③ 간이 반주기
  let ST = null;
  async function loadST() { return ST || (ST = await import('https://cdn.jsdelivr.net/npm/soundtouchjs@0.1.30/+esm')); }
  function makeSource(L, R, vocalCut, acc) {
    if (vocalCut && acc) { L = acc[0]; R = acc[1]; vocalCut = false; } // AI 분리 반주가 있으면 그것을 씀
    return { extract(target, numFrames, position) { const n = Math.min(numFrames, L.length - position); for (let i = 0; i < n; i++) { const l = L[position + i], r = R[position + i]; if (vocalCut) { const s = (l - r) * 0.7; target[i * 2] = s; target[i * 2 + 1] = -s; } else { target[i * 2] = l; target[i * 2 + 1] = r; } } return Math.max(0, n); } };
  }
  function applyCustomLyrics3(bars, lines, syls) {
    const raw = $('o3lyrtext')?.value?.trim();
    if (!raw || !bars || !bars.length) return { lines, syls };
    const rawLines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!rawLines.length) return { lines, syls };
    const LP = Form.parseLyrics(raw);
    const outLines = [], outSyls = [];
    const pushLine = (lineText, b0, b1) => {
      const t0 = bars[b0].t0, t1 = bars[b1].t1, dur = Math.max(0.2, t1 - t0);
      const tokens = lineText.split(/\s+/).filter(Boolean);
      const words = tokens.map((w, wi) => ({ text: w, t0: t0 + (wi / tokens.length) * dur, t1: t0 + ((wi + 1) / tokens.length) * dur }));
      outLines.push({ t0, t1, text: lineText, words });
      const chars = Array.from(lineText.replace(/\s+/g, ''));
      chars.forEach((ch, ci) => outSyls.push({ s: ch, t0: t0 + (ci / Math.max(1, chars.length)) * dur, t1: t0 + ((ci + 1) / Math.max(1, chars.length)) * dur }));
    };
    if (LP.hasTags && LP.sections.length) {
      const secs = [];
      for (const ln of rawLines) {
        const tg = Form.tagOf(ln);
        if (tg) secs.push({ label: tg.c ? tg.c.label : tg.tag, lines: [] });
        else { if (!secs.length) secs.push({ label: '', lines: [] }); secs[secs.length - 1].lines.push(ln); }
      }
      const weights = secs.map(s => s.lines.length ? Math.max(2, s.lines.length * 2) : 4);
      const totW = weights.reduce((a, b) => a + b, 0) || 1;
      const nBars = bars.length;
      let curB = 0;
      secs.forEach((s, idx) => {
        const span = idx === secs.length - 1 ? Math.max(1, nBars - curB) : Math.max(1, Math.round(nBars * weights[idx] / totW));
        const bStart = Math.min(nBars - 1, curB), bEnd = Math.min(nBars - 1, curB + span - 1);
        if (s.label) bars[bStart].sec = s.label;
        if (s.lines.length) {
          const sb = bEnd - bStart + 1;
          s.lines.forEach((lt, li) => {
            const lb0 = bStart + Math.min(sb - 1, Math.floor(li * sb / s.lines.length));
            const lb1 = bStart + Math.min(sb - 1, Math.max(Math.floor(li * sb / s.lines.length), Math.floor((li + 1) * sb / s.lines.length) - 1));
            pushLine(lt, lb0, lb1);
          });
        }
        curB += span;
      });
      return { lines: outLines, syls: outSyls };
    }
    const nBars = bars.length, nLines = rawLines.length;
    for (let i = 0; i < nLines; i++) {
      const b0 = Math.min(nBars - 1, Math.floor(i * nBars / nLines));
      const b1 = Math.min(nBars - 1, Math.max(b0, Math.floor((i + 1) * nBars / nLines) - 1));
      pushLine(rawLines[i], b0, b1);
    }
    return { lines: outLines, syls: outSyls };
  }
  async function banjugiAnalyze(file, lyr, useSep) {
    warn('w3', '');
    const t0 = performance.now(), P = (l, f, x) => prog('p3', l, f, x);
    P('파일 읽는 중', 0.01);
    const buf = await DSP.decodeFile(file);
    const mono22 = await DSP.resampleMono(buf, 22050);
    let stems = null, acc22 = null, voc22 = null;
    if (useSep) {
      try {
        stems = await separateFor('3', buf, (l, f, x) => P(l, 0.02 + 0.5 * f, x));
        const n = stems.vocal[0].length, vm = new Float32Array(n), am = new Float32Array(n);
        for (let i = 0; i < n; i++) { vm[i] = 0.5 * (stems.vocal[0][i] + stems.vocal[1][i]); am[i] = 0.5 * (stems.acc[0][i] + stems.acc[1][i]); }
        voc22 = await DSP.resampleArray(vm, 44100, 22050); acc22 = await DSP.resampleArray(am, 44100, 22050);
      } catch (e) { log('t3 sep fail', e.message); stems = null; warn('w3', e.message === '취소됨' ? 'AI 분리를 건너뛰어 원곡 그대로 열었어요. AI MR 파일은 생성되지 않아요.' : 'AI로 목소리 빼기가 안 돼서 원곡 그대로 열었어요. ' + friendly(e).text); T.results.sepFail3 = e.message; }
    }
    const b0 = stems ? 0.52 : 0;
    const H = await DSP.analyzeHarmony(mono22, 22050, (l, f) => P(l, b0 + f * (stems ? 0.15 : 0.6)), { chromaSrc: acc22 });
    let lines = [];
    if (lyr !== 'none') {
      try {
        const v22 = voc22 || await DSP.centerVocal(buf, 22050, f => P('보컬 강조(간이)', 0.6 + 0.1 * f));
        const v16 = await DSP.resampleArray(v22, 22050, 16000);
        const r = await Lyrics.transcribe(v16, lyr, (l, f, x) => P(l, 0.7 + 0.28 * f, x), { fixed: !voc22 });
        lines = Lyrics.lines(r.words); T.results.banjugiWords = r.words;
      } catch (e) { log('lyrics fail', e.message); }
    }
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    progDone('p3', `분석 완료 — ${secs}초 · 템포 ${Math.round(H.bpm)} · 키 ${H.keyName} · ${H.meter}/4`);
    const bars = barTimes(H);
    const customLyr = applyCustomLyrics3(bars, lines, null);
    lines = customLyr.lines;
    T.results.banjugi = { sep: !!stems, bpm: +H.bpm.toFixed(1), key: H.keyName, meter: H.meter, bars: bars.length, lines: lines.length, secs: +secs };
    return { buf, H, bars, lines, syls: customLyr.syls, title: file.name.replace(/\.[^.]+$/, ''), acc: stems ? stems.acc : null };
  }
  function barTimes(H) { // [{n, t0, t1, chords:[{t,name}]}] ; bar 1 = first downbeat at/after 0 s that is not in silence
    const M = H.meter, b = H.beats, out = []; let start = H.phase % M;
    const per = 60 / H.bpm;
    for (let i = start, n = 1; i < b.length; i += M, n++) {
      const t0 = b[i], t1 = b[i + M] ?? t0 + M * per, chords = [];
      for (let k = 0; k < M; k++) { const c = H.chordsBeat[i + k]; if (c && (!chords.length || chords[chords.length - 1].name !== c.name)) chords.push({ t: b[i + k], name: c.name, root: c.root, q: c.q }); }
      out.push({ n, t0, t1, chords });
    }
    // simplify: per bar keep max 2 chords (on beat 1 and 3)
    for (const bar of out) if (bar.chords.length > 2) { const mid = (bar.t0 + bar.t1) / 2; const a = bar.chords.filter(c => c.t < mid)[0], c2 = bar.chords.filter(c => c.t >= mid)[0]; bar.chords = [a, c2].filter(Boolean); if (bar.chords.length === 2 && bar.chords[0].name === bar.chords[1].name) bar.chords.pop(); }
    return out;
  }
  function transName(c, semi, fifths) { if (!c) return '–'; return DSP.pcName((c.root + semi + 120) % 12, fifths + semi * 7 > 6 ? -1 : fifths) + c.q; }
  function openBanjugi(B) {
    if (state.t3 && state.t3.stop) state.t3.stop();
    const S = state.t3 = { ...B, semi: 0, tempo: 1, A: null, Bp: null, vocalCut: false, accStem: B.acc || null };
    { const lab = $('k3voc').parentElement; lab.lastChild.textContent = B.acc ? '목소리 빼기 (AI 분리 반주)' : '보컬 줄이기 (간이)'; }
    const [L, R] = DSP.channels(B.buf), sr = B.buf.sampleRate, dur = B.buf.duration;
    let ctx = null, node = null, gainNode = null, compNode = null, filter = null, st = null, playing = false, pos = 0, timer = null;
    const fifthsFor = semi => { const f = ((B.H.fifths + semi * 7) % 12 + 12) % 12; return f > 6 ? f - 12 : f; };
    const setUI = () => {
      $('k3kv').textContent = S.semi === 0 ? '원키' : (S.semi > 0 ? '+' : '') + S.semi; $('k3tv').textContent = Math.round(S.tempo * 100) + '%';
      $('k3abv').textContent = S.A != null ? `반복: ${fmtT(S.A)} ~ ${S.Bp != null ? fmtT(S.Bp) : '?'}` : '';
      $('k3a').classList.toggle('on', S.A != null); $('k3b').classList.toggle('on', S.Bp != null);
    };
    const show = t => {
      const bars = B.bars; let bi = bars.findIndex(b => t >= b.t0 && t < b.t1); if (bi < 0) bi = t < (bars[0]?.t0 ?? 0) ? -1 : bars.length - 1;
      const f = fifthsFor(S.semi);
      if (bi < 0) { $('k3m').textContent = '전'; $('k3c').textContent = '–'; $('k3n').textContent = transName(bars[0]?.chords[0], S.semi, f); }
      else {
        const bar = bars[bi]; $('k3m').textContent = bar.label || bar.n;
        let cur = null; for (const c of bar.chords) if (c.t <= t + 0.05) cur = c; if (!cur) { for (let j = bi - 1; j >= 0 && !cur; j--) cur = bars[j].chords[bars[j].chords.length - 1]; }
        let nxt = null; outer: for (let j = bi; j < bars.length; j++) for (const c of bars[j].chords) if (c.t > t + 0.05 && (!cur || c.name !== cur.name)) { nxt = c; break outer; }
        $('k3c').textContent = transName(cur, S.semi, f); $('k3n').textContent = nxt ? transName(nxt, S.semi, f) : '–';
      }
      const li = B.lines.findIndex(l => t >= l.t0 - 0.3 && t < l.t1 + 0.6);
      const L1 = li >= 0 ? B.lines[li] : B.lines.find(l => l.t0 > t);
      if (L1) { $('k3l').innerHTML = L1.words.map(w => `<span class="${t >= w.t0 ? 'sung' : ''}">${esc4(w.text)}</span>`).join(' '); const nx = B.lines[B.lines.indexOf(L1) + 1]; $('k3l2').textContent = nx ? nx.words.map(w => w.text).join(' ') : ''; }
      else { $('k3l').textContent = B.lines.length ? '' : '(가사 표시 안 함)'; $('k3l2').textContent = ''; }
      $('k3t').textContent = `${fmtT(t)} / ${fmtT(dur)}`; $('k3seek').value = 1000 * t / dur;
      G.show(t, S.semi, f, bi); scoreCtl.update(bi, t);
    };
    const G = gridInit(B, fifthsFor, transName);
    let scoreCtl = { update: () => {}, clear: () => {}, setKeyTempo: () => {} };
    const scoreXml = B.xml || (state.t1 && state.t1.xml) || null;
    if ($('k3vscore')) $('k3vscore').style.display = scoreXml ? '' : 'none';
    ensureScore3 = null;
    if (scoreXml) renderScore3(scoreXml, B.bars, tSeek => { if (S.seek) S.seek(tSeek); }, B.H.bpm).then(c => { scoreCtl = c; ensureScore3 = c.ensure; c.setKeyTempo(S.semi, S.tempo); if (document.querySelector('#r3 .kara.scoremode')) c.ensure(); }).catch(() => {});
    S.grid = G;
    const build = async () => {
      const lib = await loadST(); ctx = ctx || new AudioContext({ sampleRate: sr });
      st = new lib.SoundTouch(); st.pitchSemitones = S.semi; st.tempo = S.tempo;
      filter = new lib.SimpleFilter(makeSource(L, R, S.vocalCut, S.accStem), st, () => { });
      filter.sourcePosition = Math.round(pos * sr);
      node = lib.getWebAudioNode(ctx, filter, sp => { pos = sp / sr; }, 4096);
      if (!gainNode) {
        gainNode = ctx.createGain();
        compNode = ctx.createDynamicsCompressor();
        compNode.threshold.value = -2; compNode.knee.value = 6; compNode.ratio.value = 12; compNode.attack.value = 0.002; compNode.release.value = 0.08;
        gainNode.connect(compNode); compNode.connect(ctx.destination);
      }
      gainNode.gain.value = +($('k3mvol')?.value ?? 100) / 100;
    };
    if ($('k3mvol')) {
      const fMv3 = () => { const v = +$('k3mvol').value; $('v3mvol').textContent = v; if (gainNode && ctx) { try { gainNode.gain.setTargetAtTime(v / 100, ctx.currentTime, 0.02); } catch { gainNode.gain.value = v / 100; } } };
      $('k3mvol').oninput = fMv3; fMv3();
    }
    const play = async () => {
      await build(); node.connect(gainNode); if (ctx.state === 'suspended') await ctx.resume();
      playing = true; $('k3play').textContent = '❚❚ 멈춤';
      timer = setInterval(() => {
        const lag = 4096 / sr * S.tempo * 1.5; const t = Math.max(0, pos - lag);
        if (S.A != null && S.Bp != null && pos >= S.Bp) { pos = S.A; filter.sourcePosition = Math.round(S.A * sr); }
        if (pos >= dur - 0.05) { stop(); pos = 0; }
        show(t); T.results.banjugiNow = { t, meas: $('k3m').textContent, chord: $('k3c').textContent };
      }, 80);
    };
    const stop = () => { if (node) { try { node.disconnect(); } catch { } node.onaudioprocess = null; } playing = false; clearInterval(timer); $('k3play').textContent = '▶ 재생'; };
    S.stop = stop;
    $('k3play').onclick = () => playing ? stop() : play();
    const live = () => { if (st) { st.pitchSemitones = S.semi; st.tempo = S.tempo; } G.chordsChanged(); scoreCtl.setKeyTempo(S.semi, S.tempo); setUI(); show(pos); };
    $('k3kd').onclick = () => { S.semi = Math.max(-6, S.semi - 1); live(); }; $('k3ku').onclick = () => { S.semi = Math.min(6, S.semi + 1); live(); };
    $('k3td').onclick = () => { S.tempo = Math.max(0.7, +(S.tempo - 0.05).toFixed(2)); live(); }; $('k3tu').onclick = () => { S.tempo = Math.min(1.3, +(S.tempo + 0.05).toFixed(2)); live(); };
    $('k3a').onclick = () => { S.A = pos; S.Bp = null; setUI(); }; $('k3b').onclick = () => { if (S.A != null && pos > S.A) S.Bp = pos; setUI(); }; $('k3ab0').onclick = () => { S.A = S.Bp = null; setUI(); };
    $('k3voc').checked = false; $('k3voc').onchange = async () => { S.vocalCut = $('k3voc').checked; if (playing) { stop(); await play(); } };
    $('k3seek').oninput = () => { pos = dur * $('k3seek').value / 1000; if (filter) filter.sourcePosition = Math.round(pos * sr); show(pos); };
    S.seek = t => { pos = t; if (filter) filter.sourcePosition = Math.round(t * sr); show(t); };
    S.getPos = () => pos;
    if ($('k3instbar') && !B.fromScore) $('k3instbar').style.display = 'none';
    $('r3').style.display = ''; setUI(); show(0);
    try { $('r3').scrollIntoView({ block: 'start' }); } catch { } // 2.4단계: 반주기 화면(격자·조절 버튼)이 한 화면에 보이게
    const exportMR = async (fmt) => {
      const lib = await loadST(), t0 = performance.now();
      prog('p3b', 'MR 만드는 중', 0);
      const s2 = new lib.SoundTouch(); s2.pitchSemitones = S.semi; s2.tempo = S.tempo;
      const f2 = new lib.SimpleFilter(makeSource(L, R, S.vocalCut, S.accStem), s2, () => { });
      const outL = [], outR = []; const CH = 16384, tmp = new Float32Array(CH * 2); let total = 0;
      for (let k = 0; ; k++) { const n = f2.extract(tmp, CH); if (!n) break; const l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { l[i] = tmp[2 * i]; r[i] = tmp[2 * i + 1]; } outL.push(l); outR.push(r); total += n; if (k % 20 === 0) { prog('p3b', 'MR 만드는 중', Math.min(0.6, 0.6 * f2.sourcePosition / L.length)); await DSP.sleep0(); } }
      const cat = a => { const o = new Float32Array(total); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
      let y = [cat(outL), cat(outR)];
      if (sr !== 44100) { y = await Promise.all(y.map(c => DSP.resampleArray(c, sr, 44100))); }
      y = await Mix.normalizeLimit(y, -15, -1, f => prog('p3b', '음량 맞추기 (−15 LUFS)', 0.6 + 0.3 * f));
      const keyTxt = S.semi === 0 ? '원키' : `키${S.semi > 0 ? '+' : ''}${S.semi}`, tempoTxt = S.tempo === 1 ? '' : `_템포${Math.round(S.tempo * 100)}`;
      const name = `${safeName(B.title)}_MR_${keyTxt}${tempoTxt}`;
      let blob = fmt === 'mp3' ? await Mix.mp3Blob(y, 44100, 192, f => prog('p3b', 'MP3 만드는 중', 0.9 + 0.1 * f)) : Mix.wavBlob(y);
      const st2 = { lufs: Mix.lufs(y), tp: Mix.truePeakDb(y), secs: ((performance.now() - t0) / 1000).toFixed(1), len: total / sr };
      progDone('p3b', `MR 완료 — ${st2.lufs.toFixed(1)} LUFS · 트루피크 ${fmtDb(st2.tp)} dBTP · ${st2.secs}초`);
      T.results.banjugiMR = { ...st2, semi: S.semi, tempo: S.tempo, srcLen: dur };
      saveFile(blob, name + '.' + fmt, 'fb3');
    };
    $('b3wav').onclick = () => exportMR('wav'); $('b3mp3').onclick = () => exportMR('mp3');
  }
  // ---------- 2.2단계: ③ '코드·가사 진행' 화면 — 한 칸 = 한 마디, 한 줄에 4칸, 3줄(12마디)씩. 지금 마디·지금 글자에 노래방처럼 색이 차오름
  function gridInit(B, fifthsFor, transName) {
    const box = $('k3gin'), bars = B.bars;
    let syls = B.syls;
    if (!syls) syls = B.lines && B.lines.length ? Score.toSyllables(B.lines.flatMap(l => l.words)) : [];
    const per = bars.map(() => []);
    for (const x of syls) { let bi = bars.findIndex(b => x.t0 >= b.t0 - 0.12 && x.t0 < b.t1 - 0.12); if (bi < 0) bi = x.t0 < (bars[0]?.t0 ?? 0) ? 0 : bars.length - 1; per[bi].push(x); }
    const rows = Math.ceil(bars.length / 4);
    let h = '';
    for (let r = 0; r < rows; r++) {
      const idx = [0, 1, 2, 3].map(k => r * 4 + k).filter(i => i < bars.length);
      const sec = idx.map(i => bars[i].sec).filter(Boolean);
      let cur = ''; for (let i = r * 4; i >= 0 && !cur; i--) if (bars[i] && bars[i].sec) cur = bars[i].sec;
      h += `<div class="krow" data-r="${r}"><div class="khead">${sec.length ? sec.map(x => `<b>${x.replace(/</g, '&lt;')}</b>`).join(' → ') : cur ? `<span>${cur.replace(/</g, '&lt;')}</span>` : ''}</div><div class="kcells">`;
      for (let k = 0; k < 4; k++) {
        const i = r * 4 + k, b = bars[i];
        if (!b) { h += '<div class="kc empty"></div>'; continue; }
        const len = Math.max(0.01, b.t1 - b.t0);
        const ch = b.chords.map((c, k) => `<span class="kch" style="left:${k === 0 ? 0 : Math.max(50, Math.min(58, Math.round((c.t - b.t0) / len * 100)))}%"></span>`).join('');
        const ly = per[i].map((x, j) => `<span class="ks" data-s="${i}:${j}">${x.s.replace(/</g, '&lt;')}</span>`).join('');
        h += `<div class="kc${b.sec ? ' secstart' : ''}${b.chords.length > 1 ? ' two' : ''}" data-i="${i}"><div class="kno">${esc4(b.label || b.n)}${b.sec ? ` <em>${b.sec.replace(/</g, '&lt;')}</em>` : ''}</div><div class="kchs">${ch || '<span class="kch none" style="left:0"></span>'}</div><div class="kly">${ly}</div></div>`;
      }
      h += '</div></div>';
    }
    box.innerHTML = h || '<div class="kc empty">마디 정보가 없어요</div>';
    const cells = [...box.querySelectorAll('.kc[data-i]')], spans = per.map((l, i) => l.map((_, j) => box.querySelector(`[data-s="${i}:${j}"]`)));
    let lastBi = -2, lastRow = -1, semi0 = null;
    const chordsChanged = () => { semi0 = null; };
    const show = (t, semi, f, bi) => {
      if (semi0 !== semi) { // 키 바꾸면 코드 글자를 다시 씀
        cells.forEach(c => { const b = bars[+c.dataset.i]; c.querySelectorAll('.kch').forEach((sp, k) => { const ch = b.chords[k]; sp.textContent = ch ? transName(ch, semi, f) : (k === 0 ? '·' : ''); }); });
        semi0 = semi;
      }
      if (bi !== lastBi) { if (lastBi >= 0 && cells[lastBi]) cells[lastBi].classList.remove('cur'); if (bi >= 0 && cells[bi]) cells[bi].classList.add('cur'); for (const c of cells) c.classList.toggle('past', +c.dataset.i < bi); lastBi = bi; }
      const row = Math.max(0, Math.floor(Math.max(0, bi) / 4)), top = Math.max(0, row - 1);
      if (row !== lastRow) { const rh = box.querySelector('.krow')?.offsetHeight || 0; box.style.transform = `translateY(${-top * rh}px)`; lastRow = row; }
      // 글자 색 채우기 (지금 마디와 앞뒤 마디만 고침)
      for (let i = Math.max(0, bi - 1); i <= Math.min(bars.length - 1, bi + 1); i++) per[i].forEach((x, j) => {
        const sp = spans[i][j]; if (!sp) return;
        const p = t <= x.t0 ? 0 : t >= x.t1 ? 100 : Math.round((t - x.t0) / Math.max(0.05, x.t1 - x.t0) * 100);
        sp.style.setProperty('--p', p + '%'); sp.classList.toggle('done', p >= 100); sp.classList.toggle('now', p > 0 && p < 100);
      });
      if (bi > 1) per[bi - 2]?.forEach((x, j) => { const sp = spans[bi - 2][j]; if (sp) { sp.classList.add('done'); sp.classList.remove('now'); } });
      T.results.gridNow = { bar: bi, label: bars[bi] ? (bars[bi].label || bars[bi].n) : null, row, top, sec: bars[bi] ? bars[bi].sec || null : null, chord: cells[bi] ? cells[bi].querySelector('.kch')?.textContent : null, now: spans[bi] ? spans[bi].map((sp, j) => sp && sp.classList.contains('now') ? per[bi][j].s : '').join('') : '' };
    };
    T.results.grid = { bars: bars.length, rows, syls: syls.length, sections: bars.filter(b => b.sec).map(b => [b.label || b.n, b.sec]) };
    return { show, chordsChanged };
  }
  function setView3(v) {
    const k = document.querySelector('#r3 .kara');
    k.classList.toggle('gridmode', v === 'grid');
    k.classList.toggle('scoremode', v === 'score');
    $('k3vgrid').classList.toggle('on', v === 'grid');
    if ($('k3vscore')) $('k3vscore').classList.toggle('on', v === 'score');
    $('k3vbasic').classList.toggle('on', v === 'basic');
    T.results.view3 = v;
    if (v === 'score' && typeof ensureScore3 === 'function') ensureScore3();
  }
  async function openBanjugiFromScore(S1) {
    if (!S1) return;
    if (S1._edited || !S1.H || !S1.H.beats) {
      prog('p3', '편집 악보(되돌이표 펼침) 불러오는 중', 0.05);
      const sc = Score.parseMusicXML(S1.xml);
      sc._xml = S1.xml;
      const B = await banjugiFromScoreObj(sc, S1.title);
      openBanjugi(B);
      return;
    }
    if (S1.sheetCtx) return openBanjugiFromSheet(S1);
    // ① 에서 넘어올 때: 넣은 가사(또는 받아쓴 가사)·구간 이름·접은 악보의 마디 번호를 같이 넘김 (소리는 원곡 그대로 = 펼친 순서)
    const lines = S1.words.length ? Lyrics.lines(S1.words) : [];
    const bars = barTimes(S1.H);
    if (S1.beatMul === 1 && S1.song) {
      const M = S1.H.meter, i0 = S1.H.phase % M;
      const secAt = {}; for (const m of (S1.secMarks || [])) if (m.label) secAt[m.bar] = m.label;
      const useFold = S1.fold && S1.shown !== S1.flat;
      bars.forEach((b, n) => {
        const k = (i0 + n * M - S1.b0) / M; if (!Number.isInteger(k) || k < 0) return;
        if (secAt[k]) b.sec = secAt[k];
        if (useFold && S1.fold.map[k]) { const m = S1.fold.map[k]; b.pm = m.bar + 1; b.label = (m.bar + 1) + (m.pass > 1 ? ` (${m.pass}번째)` : ''); }
        else { b.pm = k + 1; b.label = String(k + 1); }
      });
    }
    let syls = S1.notes.filter(n => n.lyric).map(n => ({ s: n.lyric, t0: n.on, t1: Math.max(n.on + 0.12, n.off) }));
    let finalLines = syls.length && S1.LP ? Lyrics.lines(syls.map(x => ({ text: x.s, t0: x.t0, t1: x.t1 }))) : lines;
    const customLyr = applyCustomLyrics3(bars, finalLines, syls);
    finalLines = customLyr.lines; syls = customLyr.syls || syls;
    T.results.banjugi = { from1: true, bars: bars.length, folded: !!(S1.fold && S1.shown !== S1.flat), labels: bars.map(b => b.label || '').filter(Boolean).slice(0, 400), secs: bars.filter(b => b.sec).map(b => [b.label, b.sec]), syls: syls.length };
    openBanjugi({ buf: S1.buf, H: S1.H, bars, lines: finalLines, syls: syls.length ? syls : null, title: S1.title, acc: S1.stems ? S1.stems.acc : null, xml: S1.xml });
  }
  // 2.3단계: ① 이 MusicXML 기준일 때 ③ — 화면 악보(접힌 것)를 연주 순서대로 펼쳐서: 음원이 있으면 음원을 틀고 마디를 음원 박에 맞춤, 없으면 악보대로 반주를 만듦
  async function openBanjugiFromSheet(S1) {
    const sc = Score.parseMusicXML(S1.xml);
    if (S1.buf && S1.align && S1.align.score >= 0.35) {
      const A = S1.align, L = S1.sheetCtx.barLen, ms = sc.measureStarts, order = sc.unroll.order, fifths = S1.sheetCtx.meta.fifths;
      const chords = sc.chords.slice().sort((a, b) => a.q4 - b.q4);
      const bars = ms.map((q, i) => {
        const q1 = i + 1 < ms.length ? ms[i + 1] : sc.lengthQ, t0 = A.toTime(q * 4), t1 = A.toTime(q1 * 4);
        let cs = chords.filter(c => c.q4 >= q - 1e-6 && c.q4 < q1 - 1e-6).map(c => ({ t: A.toTime(c.q4 * 4), name: DSP.pcName(c.root, fifths) + c.q, root: c.root, q: c.q }));
        if (!cs.length) { const pv = chords.filter(c => c.q4 < q).pop(); if (pv) cs = [{ t: t0, name: DSP.pcName(pv.root, fifths) + pv.q, root: pv.root, q: pv.q }]; }
        const [pm, pass] = order[i] || [i + 1, 1];
        return { n: i + 1, pm, t0, t1, chords: cs.slice(0, 2), label: pm + (pass > 1 ? ` (${pass}번째)` : '') };
      });
      for (const s of (sc.sections || [])) { const bi = ms.findIndex(q => Math.abs(q - s.q4) < 1e-6); if (bi >= 0 && !bars[bi].sec) bars[bi].sec = s.label; }
      let syls = sc.notes.filter(n => n.lyric).map(n => ({ s: n.lyric, t0: A.toTime(n.q0 * 4), t1: Math.max(A.toTime(n.q0 * 4) + 0.12, A.toTime(n.q1 * 4)) }));
      let finalLines = Lyrics.lines(syls.map(x => ({ text: x.s, t0: x.t0, t1: x.t1 })));
      const customLyr = applyCustomLyrics3(bars, finalLines, syls);
      finalLines = customLyr.lines; syls = customLyr.syls || syls;
      T.results.banjugi = { fromScore: true, fromSheetAudio: true, bars: bars.length, printedBars: sc.unroll.printedBars, folded: sc.unroll.folded, order: order.map(o => o.join(':')).join(' '), syls: syls.length };
      return openBanjugi({ buf: S1.buf, H: S1.H, bars, lines: finalLines, syls, title: S1.title, acc: null, xml: S1.xml });
    }
    $('r3').style.display = 'none';
    sc._xml = S1.xml;
    try { openBanjugi(await banjugiFromScoreObj(sc, S1.title)); } catch (e) { log('t3 from sheet error', e.stack || e.message); showError('p3', e); T.results.error3 = e.message; }
  }
  // ③ 에 악보 파일(MusicXML·MXL·MIDI)을 넣으면: 펼친 연주 순서대로 반주를 만들어 틀고, 마디 칸에 악보 마디 번호(몇 번째 반복)·구간 이름을 보여 줌
  async function banjugiFromScoreFile(file) {
    prog('p3', '악보 읽는 중', 0.05);
    return banjugiFromScoreObj(await readScoreFile(file), file.name.replace(/\.[^.]+$/, ''));
  }
  function renderK3InstBar(sc, title, curOpts) {
    const box = $('k3instbar'); if (!box) return;
    box.style.display = '';
    const st = Synth.STYLES[curOpts.style] || Synth.STYLES.ballad;
    const isOn = k => curOpts.inst ? !!curOpts.inst[k] : st.inst.includes(k);
    const volOf = k => Math.round((curOpts.vol?.[k] ?? 1) * 100);
    const melList = [['flute','플루트'],['piano','피아노'],['epiano','일렉 피아노'],['guitar','어쿠스틱 기타'],['eguitar','일렉기타'],['wind','윈드(색소폰)'],['accordion','아코디언'],['strings','스트링']];
    const soloList = [['none','사용 안 함'],['wind','윈드(색소폰)'],['eguitar','일렉기타'],['piano','피아노'],['guitar','어쿠스틱 기타'],['flute','플루트'],['accordion','아코디언'],['strings','스트링']];
    const curMel = curOpts.melodyInst || 'flute', curSolo = curOpts.soloInst || 'none';
    box.innerHTML = `<h4>🎹 반주기 가상악기 · 스타일 · 솔로/애드립 · 악기별 볼륨 조절</h4>
      <div class="inst-grid" style="margin-bottom:8px">
        <label class="inst-item"><span>스타일</span><select id="k3style">${Object.entries(Synth.STYLES).map(([k, v]) => `<option value="${k}" ${k === curOpts.style ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <label class="inst-item"><span>멜로디 악기</span><select id="k3melinst">${melList.map(([k, l]) => `<option value="${k}" ${k === curMel ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="inst-item"><span>솔로 악기</span><select id="k3solo">${soloList.map(([k, l]) => `<option value="${k}" ${k === curSolo ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="inst-item"><input type="checkbox" id="k3adlib" ${curOpts.adlib !== false ? 'checked' : ''}><span>애드립 넣기</span></label>
        <button class="big" id="k3applyInst">🎹 악기 설정으로 반주 다시 적용</button>
      </div>
      <div class="inst-grid">
        ${Object.entries(Synth.INSTR).filter(([k]) => k !== 'flute').map(([k, v]) => `<label class="inst-item"><input type="checkbox" data-k3i="${k}" ${isOn(k) ? 'checked' : ''}><span>${v.label}</span><input type="range" min="0" max="150" step="5" value="${volOf(k)}" data-k3v="${k}"></label>`).join('')}
        <label class="inst-item"><input type="checkbox" id="k3drum" ${curOpts.drums !== false ? 'checked' : ''}><span>드럼</span><input type="range" min="0" max="150" step="5" value="${volOf('drums')}" id="k3drumv"></label>
        <label class="inst-item"><input type="checkbox" id="k3mel2" ${curOpts.melodyGuide ? 'checked' : ''}><span>멜로디 연주</span><input type="range" min="0" max="150" step="5" value="${volOf(curMel)}" id="k3melv"></label>
      </div>`;
    $('k3style').onchange = () => {
      const s2 = Synth.STYLES[$('k3style').value];
      box.querySelectorAll('[data-k3i]').forEach(c => { c.checked = s2.inst.includes(c.dataset.k3i); });
      $('k3drum').checked = s2.drums !== 'none';
    };
    $('k3applyInst').onclick = async () => {
      if (state.t3?.stop) state.t3.stop();
      const inst = {}, vol = {};
      box.querySelectorAll('[data-k3i]').forEach(c => { inst[c.dataset.k3i] = c.checked; });
      box.querySelectorAll('[data-k3v]').forEach(r => { vol[r.dataset.k3v] = +r.value / 100; });
      const mInst = $('k3melinst').value;
      vol.drums = +$('k3drumv').value / 100;
      vol[mInst] = Math.max(vol[mInst] ?? 0, +$('k3melv').value / 100);
      vol.flute = +$('k3melv').value / 100;
      const newOpts = { style: $('k3style').value, inst, vol, drums: $('k3drum').checked, transpose: 0, tempoPct: 100, melodyGuide: $('k3mel2').checked, melodyInst: mInst, soloInst: $('k3solo').value, adlib: $('k3adlib').checked, countInBars: 1, synthMode: $('o3synth')?.value || 'auto' };
      const B = await banjugiFromScoreObj(sc, title, newOpts);
      openBanjugi(B);
    };
  }
  async function banjugiFromScoreObj(sc, title, customOpts = null) {
    warn('w3', ''); const t0 = performance.now();
    const opts = customOpts || { style: sc.meter === 3 ? 'waltz' : 'ballad', inst: null, vol: {}, drums: true, transpose: 0, tempoPct: 100, melodyGuide: $('o3mel') ? $('o3mel').checked : true, melodyInst: $('o3melinst')?.value || 'flute', soloInst: $('o3solo')?.value || 'none', adlib: $('o3adlib') ? $('o3adlib').checked : true, countInBars: 1, synthMode: $('o3synth')?.value || 'auto' };
    const A = Synth.arrange(sc, opts);
    let buf;
    try { buf = await Synth.renderAccompFast(A, opts, (l, f) => prog('p3', '반주 만드는 중', 0.1 + 0.7 * f)); }
    catch (e) { log('fast render fail → old', e.message); buf = await Synth.renderAccomp(A, opts, (l, f) => prog('p3', '반주 만드는 중', 0.1 + 0.7 * f)); }
    // 가상악기 음량을 -14 LUFS로 정규화해 시원하고 또렷하게 출력
    const normChs = await Mix.normalizeLimit(Mix.toStereo(buf, buf.length), -14, -1, f => prog('p3', '반주 음량 최적화 (−14 LUFS)', 0.8 + 0.15 * f));
    buf = Mix.arrToBuffer(normChs, buf.sampleRate);
    renderK3InstBar(sc, title, opts);
    const spq = A.spq, T0 = A.countIn, ms = Score.arrangementBarStarts(sc), order = sc.unroll ? sc.unroll.order : ms.map((_, i) => [i + 1, 1]);
    const chords = (sc.chords.length ? sc.chords : Score.chordsFromMelody(sc)).slice().sort((a, b) => a.q4 - b.q4);
    const keyTonicMaj = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5][(sc.fifths + 12) % 12];
    const name = c => DSP.pcName(c.root, sc.fifths) + c.q;
    const bars = ms.map((q, i) => {
      const q1 = i + 1 < ms.length ? ms[i + 1] : sc.lengthQ, cs = chords.filter(c => c.q4 >= q - 1e-6 && c.q4 < q1 - 1e-6).map(c => ({ t: T0 + c.q4 * spq, name: name(c), root: c.root, q: c.q })).filter((c, k, A) => k === 0 || c.name !== A[k - 1].name).slice(0, 2);
      if (!cs.length) { const prev = chords.filter(c => c.q4 < q).pop(); if (prev) cs.push({ t: T0 + q * spq, name: name(prev), root: prev.root, q: prev.q }); }
      const [pm, pass] = order[i] || [i + 1, 1];
      return { n: i + 1, pm, t0: T0 + q * spq, t1: T0 + q1 * spq, chords: cs, label: pm + (pass > 1 ? ` (${pass}번째)` : '') };
    });
    for (const s of (sc.sections || [])) { const bi = ms.findIndex(q => Math.abs(q - s.q4) < 1e-6); if (bi >= 0 && !bars[bi].sec) bars[bi].sec = s.label; }
    let syls = sc.notes.filter(n => n.lyric).map(n => ({ s: n.lyric, t0: T0 + n.q0 * spq, t1: T0 + n.q1 * spq }));
    let finalLines = Lyrics.lines(syls.map(x => ({ text: x.s, t0: x.t0, t1: x.t1 })));
    const customLyr = applyCustomLyrics3(bars, finalLines, syls);
    finalLines = customLyr.lines; syls = customLyr.syls || syls;
    const H = { bpm: sc.bpm, keyName: sc.mode === 'minor' ? DSP.pcName((keyTonicMaj + 9) % 12, sc.fifths) + 'm' : DSP.pcName(keyTonicMaj, sc.fifths), fifths: sc.fifths, meter: sc.meter };
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    progDone('p3', `악보 반주 준비 완료 — ${secs}초 · 템포 ${Math.round(sc.bpm)} · 키 ${H.keyName} · ${sc.meter}/${sc.beatType || 4} · 악보 ${sc.unroll ? sc.unroll.printedBars : bars.length}마디 → 연주 ${bars.length}마디${sc.unroll && sc.unroll.folded ? ' (되돌이표·D.S. 펼침)' : ''}`);
    T.results.banjugi = { fromScore: true, bpm: sc.bpm, key: H.keyName, meter: sc.meter, bars: bars.length, printedBars: sc.unroll ? sc.unroll.printedBars : null, folded: sc.unroll ? sc.unroll.folded : false, order: order.map(o => o.join(':')).join(' '), syls: syls.length, secs: +secs };
    return { buf, H, bars, lines: finalLines, syls, title, acc: null, fromScore: true, xml: sc._xml || Score.toPreviewXML(sc, title) };
  }
  function t3Init() {
    fillLyricOptions('o3lyr', 'none');
    let file = null, dur3 = 0; dropInit('d3', 'f3', 'f3n', f => { file = f; $('b3go').disabled = false; durationOf(f).then(d => { dur3 = d; est3(); }); });
    const est3 = () => showEstimate('est3', dur3 || 210, { sep: $('o3sep').checked, lyr: $('o3lyr').value }, !!dur3);
    $('o3lyr').addEventListener('change', est3); $('o3sep').addEventListener('change', est3); est3();
    $('k3vgrid').onclick = () => setView3('grid'); if ($('k3vscore')) $('k3vscore').onclick = () => setView3('score'); $('k3vbasic').onclick = () => setView3('basic'); setView3('grid');
    $('b3go').onclick = async () => { $('b3go').disabled = true; try { openBanjugi(/\.(musicxml|xml|mxl|mid|midi)$/i.test(file.name) ? await banjugiFromScoreFile(file) : await banjugiAnalyze(file, $('o3lyr').value, $('o3sep').checked)); } catch (e) { log('t3 error', e.stack || e.message); showError('p3', e, () => $('b3go').click()); T.results.error3 = e.message; } $('b3go').disabled = false; };
  }

  // =====================================================================================
  // ④ 악보로 노래 만들기
  // MusicXML 글 꺼내기 (.musicxml · .xml · 압축된 .mxl)
  async function xmlTextOf(f) {
    if(f.size>20000000)throw new Error('악보 파일은 20MB 이하만 지원해요.');
    const name = f.name.toLowerCase(), ab = new Uint8Array(await f.arrayBuffer());
    if (name.endsWith('.mxl') || (ab[0] === 0x50 && ab[1] === 0x4b)) {
      const ff = await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm');
      let unpacked=0,entries=0;
      const files=ff.unzipSync(ab,{filter:info=>{
        if(!/\.(xml|musicxml)$/i.test(info.name))return false;
        if(++entries>100||!Number.isSafeInteger(info.originalSize)||info.originalSize<0||info.originalSize>20000000||(unpacked+=info.originalSize)>20000000)throw new Error('압축 악보의 XML 크기가 20MB 한도를 넘어요.');
        return true;
      }});
      const dec = new TextDecoder();
      let root = null; const cont = files['META-INF/container.xml']; if (cont) { const m = dec.decode(cont).match(/full-path="([^"]+)"/); if (m) root = m[1]; }
      if (!root) root = Object.keys(files).find(k => /\.(xml|musicxml)$/.test(k) && !k.startsWith('META-INF'));
      if(!root||!Object.hasOwn(files,root))throw new Error('압축 악보에서 MusicXML을 찾지 못했어요.');
      return dec.decode(files[root]);
    }
    return new TextDecoder().decode(ab);
  }
  async function chooseMidiMelody(bytes) {
    const score=Score.parseMIDI(bytes,{listTracks:true});
    const choices=score.melodyChoices;
    delete score.melodyChoices;
    if(!choices || choices.length<2)return score;
    const dialog=document.createElement('dialog');
    if(!dialog.showModal)return score;
    dialog.style.cssText='max-width:min(90vw,440px);border-radius:14px;padding:20px';
    dialog.innerHTML='<form method="dialog"><label><b>악보에 쓸 주선율 선택</b><select style="display:block;width:100%;margin:14px 0"></select></label><p>화음은 동시에 시작하는 음 중 가장 높은 음으로 표시합니다.</p><div class="row"><button value="ok">악보 열기</button><button value="cancel">취소</button></div></form>';
    const select=dialog.querySelector('select');
    for(const t of choices){
      const label=(t.display||t.name||'트랙 '+(t.index+1))+' · 채널 '+t.channel+' · '+t.count+'음'+(t.selected?' (자동 선택)':'');
      select.add(new Option(label,String(t.index),t.selected,t.selected));
    }
    document.body.append(dialog);
    try{
      await new Promise(resolve=>{dialog.onclose=resolve;dialog.showModal();});
      if(dialog.returnValue!=='ok')return null;
      const trackIndex=Number(select.value);
      return choices.some(t=>t.selected&&t.index===trackIndex)?score:Score.parseMIDI(bytes,{trackIndex});
    }finally{dialog.remove();}
  }
  async function readScoreFile(f,chooseTrack=false) {
    const name = f.name.toLowerCase();
    if(f.size>20000000)throw new Error('악보/MIDI 파일은 20MB 이하만 지원해요.');
    if (name.endsWith('.mid') || name.endsWith('.midi') || name.endsWith('.kar')) {
      const bytes=new Uint8Array(await f.arrayBuffer());
      return chooseTrack?chooseMidiMelody(bytes):Score.parseMIDI(bytes);
    }
    const xt = await xmlTextOf(f); const sc = Score.parseMusicXML(xt); sc._xml = xt; return sc;
  }
  function setScore4(sc, title) {
    flushAutosave4();
    if($('refAudio')){
      resetReference4();
      $('refAudio').value='';
      if($('scoreMode')){
        $('scoreMode').checked=true;
        if($('mixVoice')){
          if(sepOwner==='4')Sep.cancel();
          $('mixVoice').disabled=true;$('mixFit').hidden=true;$('mixVoiceInfo').textContent='';
        }
        if(sepOwner==='Voice4')Sep.cancel();
        if($('voicePick4')){$('voicePick4').hidden=true;$('voiceFile4').value='';}
        originalPlayer4(null);
        if($('mixPanel')){$('mixPanel').hidden=true;$('mixFile').value='';$('mixStatus').textContent='';$('mixRun').disabled=false;}
$('sourcePanel').hidden=false;$('sourcePanel').open=false;$('stemMap4').replaceChildren();
    $('sessionPanel4').hidden=false;$('sessionPanel4').append($('words4'));
    $('sessionText4').value='';$('sessionInfo4').textContent='';
        $('scorePresets').hidden=false;$('arrNote').textContent='';
      }
    }
    if (player4) { player4.stop(); player4 = null; }
    const S = state.t4 = { sc, title: title || sc.title || '곡', acc: null, guide: null, takes: [], take: null };
    const nLy = sc.notes.filter(n => n.lyric).length;
    const keyTonicMaj = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5][(sc.fifths + 12) % 12];
    S.keyName = sc.mode === 'minor' ? DSP.pcName((keyTonicMaj + 9) % 12, sc.fifths) + 'm' : DSP.pcName(keyTonicMaj, sc.fifths);
    $('s4').innerHTML = [['제목', S.title], ['키', S.keyName], ['박자', `${sc.meter}/${sc.beatType || 4}`], ['템포', `${Math.round(sc.bpm)} BPM`], ['음표', sc.notes.length], ['가사 음절', nLy], ['코드', sc.chords.length ? sc.chords.length + '개' : '멜로디로 추정']].concat(sc.unroll && sc.unroll.folded ? [['되돌이표·D.S.', `악보 ${sc.unroll.printedBars}마디 → 펼쳐서 ${sc.unroll.order.length}마디`]] : [])
      .map(([a, b]) => `<div class="stat"><small>${esc4(a)}</small><b>${esc4(b)}</b></div>`).join('');
    $('r4').style.display = ''; $('o4style').value = sc.meter === 3 ? 'waltz' : 'ballad'; styleChanged();
    setTempoRange4(100);vocalControls4(null);
    if($('refLead')){$('refLead').value=100;$('refRate').value=0;updateSyncLabels4();}
    $('o4k').value = 0; $('o4t').value = 100; $('o4k').oninput(); $('o4t').oninput();
    $('b4guide').disabled = true; $('b4rec').disabled = true; $('b4mix').disabled = true; $('b4accplay').disabled = true;
    if ($('b4midi')) $('b4midi').disabled = true;
    if ($('b4stems')) $('b4stems').disabled = true;
    if ($('b4stemFiles')) $('b4stemFiles').innerHTML = '';
    if ($('b4MixPlay')) $('b4MixPlay').disabled = true;
    if ($('b4MixWav')) $('b4MixWav').disabled = true;
    if ($('b4MixMp3')) $('b4MixMp3').disabled = true;
    if ($('b4MixStems')) $('b4MixStems').disabled = true;
    t4Mixer.reset([]);
    $('r4b').style.display = 'none'; $('takes').innerHTML = '';
    T.results.score4 = { title: S.title, key: S.keyName, bpm: sc.bpm, notes: sc.notes.length, lyrics: nLy, chords: sc.chords.length, meter: sc.meter, unroll: sc.unroll ? { folded: sc.unroll.folded, printedBars: sc.unroll.printedBars, played: sc.unroll.order.length, order: sc.unroll.order.map(o => o.join(':')).join(' ') } : null, lyricText: sc.notes.map(n => n.lyric || '').join('') };
    S.lyrFromScore = Score.lyricsFromScore(sc.notes); $('o4lyr').value = S.lyrFromScore; lyrUpdate();
    const xml4 = sc._xml || scToSimpleXml(sc, S.title);
    S.xml4 = xml4;
    renderScore4(sc, xml4, tSeek => {
      if (player4 && player4.buf) playBuf(player4.buf, player4.btn, player4.label, tSeek, true);
      else if (S.acc) playBuf(S.acc, $('b4accplay'), '▶ 편곡 듣기', tSeek, true);
    }).then(c => {
      if(state.t4!==S)return;
      S.scoreCtl=c;
      if(S.A&&S.opts)c.setKeyTempo(S.opts.transpose,S.opts.tempoPct,S.A.countIn);
      else c.setKeyTempo(+$('o4k').value,+$('o4t').value,0);
    }).catch(() => {});
  }
  // ---------- ④ 가사 ↔ 음표 맞추기 (2.1단계)
  function arrangementLyrics4(text){
    const tags=[];
    // Preserve UTF-16 positions for editing syllables in the original textarea.
    const plain=text.replace(/\[([^\]\r\n]+)\]/g,(full,label,pos)=>{
      tags.push({label:label.trim(),pos});
      return ' '.repeat(full.length);
    });
    return {tags,toks:Score.lyricTokens(plain)};
  }

  function sessionPlan4(sc,prompt,chosen){
    const text=prompt.toLowerCase().replace(/\s+/g,'');
    const genres={rockballad:/[락록]발라드|rockballad/,kballad:/k-?발라드|kballad/,folkrock:/포크[락록]|folkrock/,slowrock:/슬로[우]?[락록]|slowrock/,rockdance:/[락록]댄스|rockdance/,poprock:/팝[락록]|poprock|rock/,citypop:/시티팝|citypop/,jazzpop:/재즈팝|jazzpop/,jazz:/재즈|스윙|jazz|swing/,shuffle:/셔플|shuffle/,disco:/디스코|disco/,gogo:/고고|gogo/,funk:/펑[키크]|funk/,bossa:/보사노바|bossa/,trot:/트로트|trot/,ccm:/찬양|ccm/,waltz:/왈츠|waltz/,ballad:/발라드|ballad/,acoustic:/포크|어쿠스틱|acoustic|folk/};
    const style=Object.keys(genres).find(k=>genres[k].test(text))||chosen;
    const kinds={eguitar:'일렉(?:트릭)?기타|electricguitar|eguitar',epiano:'전자피아노|일렉피아노|건반|epiano|electricpiano',guitar:'통기타|어쿠스틱기타|기타|acousticguitar|guitar',piano:'피아노|piano',bass:'베이스|bass',strings:'스트링|현악|strings?',wind:'색소폰|관악|sax|wind',accordion:'아코디언|accordion',percussion:'퍼커션|봉고|셰이커|percussion',drums:'드럼|drums?'};
    const pianoMode=s=>/피아노(?:는|로|만|양손)?아르페지오|pianoarpeggio|분산화음/.test(s)?'arp':
      /피아노(?:는|로|만)?(?:코드|화음|블록)|블록코드|blockchord/.test(s)?'block':
      /양손피아노|피아노양손|피아노페달/.test(s)?'auto':'';
    const acousticMode=s=>/핑거스타일|핑거피킹|fingerstyle|fingerpick|통기타아르페지오/.test(s)?'pick':
      /스트로크|스트럼|스트러밍|strum/.test(s)?'strum':'';
    function read(s){
      const yes=[],no=[];
      if(pianoMode(s)&&!/전자피아노|일렉피아노/.test(s))yes.push('piano');
      if(acousticMode(s)&&!/일렉기타|electricguitar/.test(s))yes.push('guitar');
      for(const [id,pat] of Object.entries(kinds)){
        s=s.replace(new RegExp('(?:no|without)?(?:'+pat+')(?:은|는|을|를)?(?:없이|없는|빼고|제외|금지|빼줘)?','g'),m=>{
          (/^(no|without)|없이|없는|빼고|제외|금지|빼줘/.test(m)?no:yes).push(id);return ' ';
        });
      }
      return {yes,no};
    }
    const sectionRe=/(마지막후렴|finalchorus|프리코러스|pre-?chorus|후렴|chorus|전주|intro|간주|interlude|엔딩|후주|outro|브릿지|브리지|bridge|[12]절|verse[12]?)/g;
    const category=s=>/마지막후렴|finalchorus/.test(s)?'final':/pre-?chorus|프리코러스/.test(s)?'build':/후렴|chorus/.test(s)?'chorus':/전주|intro/.test(s)?'intro':/간주|interlude/.test(s)?'interlude':/후주|엔딩|outro/.test(s)?'outro':/bridge|브릿지|브리지/.test(s)?'bridge':/2절|verse2/.test(s)?'second':'verse';
    const pieces=text.split(sectionRe),base=read(pieces[0]),rules={};
    for(let i=1;i<pieces.length;i+=2)rules[category(pieces[i])]=pieces[i+1];
    const st=Synth.STYLES[style],only=s=>/만으로|(?:기타|피아노|드럼|베이스|스트링)만|only/.test(s);
    const core=[...new Set([...(only(pieces[0])&&base.yes.length?[]:[...st.inst,...(st.drums==='none'?[]:['drums'])]),...base.yes])].filter(k=>!base.no.includes(k));
    const starts=Score.arrangementBarStarts(sc),cuts=new Map();
    for(const sec of sc.sections||[]){
      const label=String(sec.label).toLowerCase().replace(/\s+/g,'');
      if(!Number.isFinite(sec.q4)||!label.match(sectionRe))continue;
      const bar=starts.findIndex((s,i)=>sec.q4<(starts[i+1]??sc.lengthQ)-1e-6);
      if(bar>=0)cuts.set(bar,category(label));
    }
    const inferred=!cuts.size,n=starts.length;
    if(inferred){
      cuts.set(0,'verse');
      if(n>=4)cuts.set(Math.floor(n/2),'chorus');
      if(n>=12){
        cuts.set(0,'intro');cuts.set(Math.min(4,Math.floor(n/8)),'verse');
        cuts.delete(Math.floor(n/2));cuts.set(Math.floor(n*.32),'chorus');
        cuts.set(Math.floor(n*.5),'interlude');cuts.set(Math.floor(n*.6),'second');
        cuts.set(Math.floor(n*.74),'final');cuts.set(n-1,'outro');
      }
    }
    if(!cuts.has(0))cuts.set(0,'intro');
    const rows=[...cuts].sort((a,b)=>a[0]-b[0]);
    const last=rows.findLastIndex(([,s])=>s==='chorus');
    const sections=rows.map(([bar,s],i)=>{
      if(i===last&&s==='chorus'&&(rules.final||rows.slice(0,i).some(x=>x[1]==='chorus')))s='final';
      const phrase=rules[s]??rules[s==='final'?'chorus':s==='second'?'verse':s]??'';
      const {yes,no}=read(phrase);
      const thin=['intro','outro','verse'].includes(s);
      const band=core.filter(k=>!no.includes(k));
      let ids=thin?band.filter(k=>!['drums','percussion','eguitar',...(s==='verse'?[]:['bass'])].includes(k)):band;
      if(yes.length)ids=only(phrase)||thin?yes:[...band,...yes];
      ids=[...new Set(ids.length?ids:band)].filter(k=>!base.no.includes(k)&&!no.includes(k));
      const gain=/잔잔|조용|soft/.test(phrase)?.77:/강렬|웅장|폭발|power/.test(phrase)?1.12:s==='final'?1.07:s==='second'?1.03:1;
      const acoustic=acousticMode(phrase)||acousticMode(pieces[0])||
        (style==='acoustic'?'pick':style==='folkrock'?'strum':'');
      const piano=pianoMode(phrase)||pianoMode(pieces[0])||
        (['ballad','kballad','rockballad'].includes(style)?'auto':'');
      const keys=piano==='auto'?(['chorus','final','outro'].includes(s)?'block':'arp'):piano;
      return {bar,q4:starts[bar],acoustic,keys,pedal:!/페달(?:은|을)?(?:없이|빼|제외)|nopedal/.test(text),label:({final:'Final Chorus',second:'Verse 2',build:'Pre-Chorus'})[s]||s,ids,gain,locked:!!phrase||only(pieces[0])||!!acousticMode(pieces[0])||!!pianoMode(pieces[0])};
    });
    if(!sections.some(s=>s.ids.length))throw Error('연주할 악기를 한 가지 이상 지정하세요.');
    if(/잔잔|차분|부드|soft|gentle/.test(text))for(const row of sections)if(!row.locked)row.gain*=.86;
    return {style,sections,inferred,solo:/일렉(?:트릭)?기타솔로|electricguitarsolo/.test(text),fills:!/애드리브없이|nofills/.test(text),
      rhythm:/필인(?:은|을)?(?:없이|제외|빼|금지)|nofills|withoutfills|변주없이/.test(text)?'off':
        /화려|강렬|폭발|파워풀|강한필인|powerful|bigfills/.test(text)?'bold':
        /잔잔|차분|절제|담백|gentle|subtle/.test(text)?'light':'natural',mood:/잔잔|차분|부드|soft|gentle/.test(text)?'gentle':/강렬|웅장|폭발|power/.test(text)?'powerful':'balanced'};
  }
  async function directSession4(plan,sc){
    const model=globalThis.LanguageModel;
    if(!model||plan.sections.length>32)return false;
    let session;
    try{
      const options={expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]};
      if(await model.availability(options)!=='available')return false;
      const signal=AbortSignal.timeout(18000);
      session=await model.create({...options,signal});
      const rows=plan.sections.map(({bar,label,ids},i)=>({label,bars:(plan.sections[i+1]?.bar??Score.arrangementBarStarts(sc).length)-bar,ids}));
      const reply=await session.prompt('Act as a session arranger. Select a tasteful subset of the listed ids per section, preserve the groove, leave space in verses and build toward the climax. Give each section a dynamic multiplier gain from 0.75 to 1.15. Return JSON only, an array of objects with ids and gain in the same order. '+JSON.stringify({genre:plan.style,mood:plan.mood,bpm:sc.bpm,meter:sc.meter,sections:rows}),{signal});
      const arr=JSON.parse(reply.replace(/^\s*```(?:json)?|```\s*$/g,''));
      if(!Array.isArray(arr)||arr.length!==rows.length)return false;
      const next=plan.sections.map((s,i)=>{
        const r=arr[i];
        if(!Array.isArray(r.ids)||!Number.isFinite(r.gain))throw Error();
        const ids=s.ids.filter(id=>r.ids.includes(id));
        return {...s,ids:s.locked||!ids.length?s.ids:ids,gain:Math.max(.65,Math.min(1.2,s.gain*r.gain))};
      });
      plan.sections=next;return true;
    }catch{return false;}finally{session?.destroy();}
  }
  function taggedScore4(sc,text){
    if(sc.sections?.some(x=>/intro|verse|chorus|interlude|bridge|outro|전주|간주|절|후렴|후주|엔딩/i.test(x.label))||!sc.notes.length)return sc;
    const {tags,toks}=arrangementLyrics4(text);
    const sections=[];
    let i=0;
    for(const {label,pos} of tags){
      while(i<toks.length&&toks[i].pos<pos)i++;
      if(!/^(intro|verse|pre[- ]?chorus|final chorus|chorus|bridge|interlude|instrumental|outro|[12]절|마지막 후렴|전주|간주|후렴|절|브릿지|후주|엔딩)/i.test(label))continue;
      const instrumental=/^(intro|interlude|instrumental|outro|전주|간주|후주|엔딩)/i.test(label);
      const q4=instrumental?(i?sc.notes[i-1]?.q1:0):sc.notes[i]?.q0;
      if(!Number.isFinite(q4)||q4>=sc.lengthQ)continue;
      const entry={q4,label:label.replace(/^instrumental/i,'Interlude')};
      if(sections.length&&sections[sections.length-1].q4===q4)sections.pop();
      sections.push(entry);
    }
    return sections.length?{...sc,sections}:sc;
  }
  function lyrState() {
    const S = state.t4; if (!S) return null;
    const toks = arrangementLyrics4($('o4lyr').value).toks, N = S.sc.notes.length;
    return { S, toks, N, M: toks.length, syl: S.sc.notes.map((_, i) => toks[i] ? toks[i].t : '') };
  }
  function lyrUpdate() {
    if($('refLyrics') && $('refLyrics').value!==$('o4lyr').value)$('refLyrics').value=$('o4lyr').value;
    const L = lyrState(); if (!L) return;
    const { S, toks, N, M } = L, fifths = S.sc.fifths;
    const nSyl = toks.filter(t => t.t !== '-' && t.t !== '_').length, nCont = toks.filter(t => t.t === '-').length, nSkip = toks.filter(t => t.t === '_').length;
    const c = $('lyrCount');
    c.className = 'cnt ' + (M === N ? 'ok' : 'bad');
    c.textContent = `음표 ${N}개 / 글자 ${M}개` + (nCont || nSkip ? ` (글자 ${nSyl} · 늘이기 - ${nCont} · 안 부름 _ ${nSkip})` : '') + (M === N ? ' ✔ 딱 맞아요' : M < N ? ` — 글자가 ${N - M}개 모자라요 (남는 음표는 '아'로 불러요)` : ` — 글자가 ${M - N}개 남아요 (뒤의 ${M - N}글자는 부르지 않아요)`);
    const name = p => { const sp = Score.spell(p, fifths); return sp.step + (sp.alter > 0 ? '♯' : sp.alter < 0 ? '♭' : '') + sp.octave; };
    let h = ''; const notes = S.sc.notes;
    for (let i = 0; i < Math.max(N, M); i++) {
      const n = notes[i], t = toks[i] ? toks[i].t : '';
      if (n && i > 0 && n.q0 - notes[i - 1].q1 >= 1 - 1e-6) h += '<span class="br"></span>';
      const cls = !n ? 'extra' : !t ? 'none' : t === '-' ? 'cont' : t === '_' ? 'skip' : '';
      h += `<button type="button" class="${cls}" data-i="${i}" title="${n ? (i + 1) + '번째 음표' : '음표 없음 (남는 글자)'}"><small>${n ? name(n.pitch) : '—'}</small><b>${t ? t.replace(/</g, '&lt;') : '아'}</b></button>`;
    }
    $('lyrMap').innerHTML = h;
    S.syllables = L.syl;
    T.results.lyr4 = { notes: N, tokens: M, syl: nSyl, cont: nCont, skip: nSkip, match: M === N, first: L.syl.slice(0, 12).join('') };
  }
  function lyrClick(i) { // 칸 누르기: 글자 앞에 '-' 넣기 / '-'·'_' 지우기
    const L = lyrState(); if (!L) return; const ta = $('o4lyr'), v = ta.value, tk = L.toks[i];
    if (!tk) { ta.value = v.replace(/\s*$/, '') + ' -'; }
    else if (tk.t === '-' || tk.t === '_') { ta.value = (v.slice(0, tk.pos) + v.slice(tk.pos + tk.len)).replace(/ {2,}/g, ' '); }
    else ta.value = v.slice(0, tk.pos) + '- ' + v.slice(tk.pos);
    lyrChanged();
  }
  function lyrChanged() { lyrUpdate(); requestAutosave4(); const S = state.t4; if (S && S.guide) { S.guide = null; $('b4guideplay').disabled = true; $('p4').querySelector('.txt').textContent = '가사가 바뀌었어요 — "가이드 보컬 만들기"를 다시 눌러 주세요.'; } }
  function loadScoreFrom1() {
    const S1 = state.t1; if (!S1) return;
    const sc = Score.parseMusicXML(S1.xml); setScore4(sc, S1.title);
    if(S1.stems?.vocal)state.t4.scoreVocal=S1.stems.vocal; $('f4n').textContent = '편집한 악보 · ' + S1.title;
  }
  function syncMelody4(){
    const menu=$('o4melinst'), on=$('o4mel').checked;
    if(menu.value && menu.value!=='none')menu.dataset.last=menu.value;
    menu.value=on?(menu.dataset.last||'flute'):'none';
    $('o4melv').disabled=!on;
  }
  function styleChanged() {
    const guideOn=$('o4mel')?.checked && $('o4melinst').value!=='none';
    const st = Synth.STYLES[$('o4style').value];
    $('o4inst').innerHTML = '<div class="inst-grid">' + Object.entries(Synth.INSTR).filter(([k]) => k !== 'flute').map(([k, v]) => `<label class="inst-item"><input type="checkbox" data-inst="${k}" ${st.inst.includes(k) ? 'checked' : ''}><span>${v.label}</span><input type="range" min="0" max="150" step="5" value="100" data-vol="${k}" title="볼륨"></label>`).join('') +
      `<label class="inst-item"><input type="checkbox" id="o4drum" ${st.drums !== 'none' ? 'checked' : ''}><span>드럼</span><input type="range" min="0" max="150" step="5" value="100" id="o4drumv" title="드럼 볼륨"></label>` +
      `<label class="inst-item"><input type="checkbox" id="o4mel"><span>멜로디 연주</span><input type="range" min="0" max="150" step="5" value="100" id="o4melv" title="멜로디 볼륨"></label></div>`;
    $('o4mel').checked=!!guideOn;
    syncMelody4();
  }
  let refJob4=null;
  const refChoices4={
epiano:['전자피아노','epiano'],eguitar:['일렉기타','eguitar'],wind:['관악기','wind'],percussion:['퍼커션','percussion'],
    piano:['피아노','piano','epiano'], guitar:['기타','guitar','eguitar'],
    bass:['베이스','bass'], other:['기타 혼합 악기','strings','wind','accordion'], drums:['드럼','drums']
  };
  function refControl4(id){
    return id==='drums'?$('o4drum'):document.querySelector('#o4inst [data-inst="'+id+'"]');
  }
  function syncRef4(apply=false){
    const ref=state.t4?.reference, panel=$('refParts');
    if(!panel||!ref)return;
    panel.disabled=!$('refUse').checked;
    if(panel.disabled)return;
    for(const k of Object.keys(ref.routes)){
      const control=refControl4(ref.routes[k]), box=$('refInclude_'+k);
      if(apply)control.checked=box.checked;
      else box.checked=control.checked;
    }
  }
  function showRef4(ref,restoring=false){
    ref.routes={...ref.routes};
    const panel=$('refParts');
    if(!panel)return;
    const list=$('refRows');
    list.replaceChildren();
    for(const [k,[label,...choices]] of Object.entries(refChoices4)){
      const notes=ref.tracks[k];
      if(!notes?.length)continue;
      ref.routes[k]??=choices[0];
      const row=document.createElement('div'), name=document.createElement('label');
      row.className='row';
      const box=document.createElement('input');
      box.type='checkbox';box.id='refInclude_'+k;box.checked=restoring?refControl4(ref.routes[k]).checked:true;
      name.append(box,' '+label+' · '+notes.length+(k==='drums'?'타':'음'));
      name.style.minWidth='12em';
      box.onchange=()=>{
        refControl4(ref.routes[k]).checked=box.checked;
        $('o4inst').onchange({target:refControl4(ref.routes[k])});
      };
      row.append(name);
      const source=document.createElement('select');
      source.id='refSource_'+k;
      source.setAttribute('aria-label',label+' 재생 방식');
      source.add(new Option('스템 원음 우선','audio'));
      source.add(new Option('가상악기','virtual'));
      source.hidden=!ref.audio?.[k];
      source.value=source.hidden?'virtual':'audio';
      source.onchange=()=>{
        (ref.virtual??={})[k]=source.value==='virtual';
        panel.onSource(k,source);
      };
      row.append(source);
if(choices.length>1){
        for(let i=choices.length-1;i>0;i--)if(ref.tracks[choices[i]])choices.splice(i,1);
        const select=document.createElement('select');
        select.setAttribute('aria-label',label+' 연주 음색');
        for(const id of choices)select.add(new Option(Synth.INSTR[id].label,id));
        select.value=ref.routes[k];
        select.onchange=()=>{
          refControl4(ref.routes[k]).checked=false;
          ref.routes[k]=select.value;
          source.value=select.value===choices[0]?'audio':'virtual';
          (ref.virtual??={})[k]=source.value==='virtual';
          source.disabled=select.value!==choices[0];
          refControl4(select.value).checked=box.checked;
          $('o4inst').onchange();
        };
        row.append(select);
      }
      list.append(row);
    }
    panel.hidden=false;
    syncRef4(true);
  }
  function setTempoRange4(pct){
    const el=$('o4t');
    el.min=Math.min(70,Math.floor(pct));el.max=Math.max(130,Math.ceil(pct));
    el.value=Math.round(pct);
  }
  function sourceTempo4(sc,ref){
    const pct=6000*sc.lengthQ/(sc.bpm*ref.duration);
    const bpm=sc.bpm*pct/100;
    return bpm>=10&&bpm<=1000&&pct>=1&&pct<=10000&&sc.meter*4/(sc.beatType||4)*60/bpm<=120?pct:null;
  }
  function attachPerformance4(A,ref,opts,saved,preferAudio){
    if(!saved?.enabled||!ref?.audio||opts.transpose!==0)return;
    const length=A.dur-A.countIn-2.5;
    if(Math.abs(length-ref.duration)>.0001)return;
    if(ref.vocals)A.previewVocal=ref.vocals;
    if(!preferAudio||saved.followChords)return;
    const live={};
    for(const [kind,id] of Object.entries(saved.routes)){
      if(id!==refChoices4[kind][1]||!ref.audio[kind])continue;
      if(ref.virtual?.[kind])continue;
      if((opts.melodyGuide&&opts.melodyInst===id)||opts.soloInst===id)continue;
      live[id]=ref.audio[kind];
    }
    if(Object.keys(live).length)A.stemAudio=live;
  }
  function originalPlayer4(file){
    const audio=$('mixOriginal');
    if(!audio)return;
    audio.pause();
    if(audio.src?.startsWith('blob:'))URL.revokeObjectURL(audio.src);
    audio.removeAttribute('src');
    if(file)audio.src=URL.createObjectURL(file);
    audio.hidden=!file;
    audio.load();
  }
  function vocalControls4(A){
    if(!$('refVocal'))return;
    const p=$('mixMode')?.checked && state.t4?.mix;
    const S=state.t4;
    if(A && !A.previewVocal && !p && S?.manualVoice)A.previewVocal=S.manualVoice;
    if($('refSync'))$('refSync').hidden=!A?.previewVocal;
    $('refVocal').disabled=!!(p?.busy||S?.voiceBusy);
    if(!A?.previewVocal&&!p)$('refVocal').checked=false;
    $('refVocalVol').disabled=!A?.previewVocal&&!p?.voice;
    if(p&&!A?.previewVocal){
      $('refVocal').checked=!!(p.busy||p.wantVoice);
      $('refPlayInfo').textContent=p.busy?'원곡 보컬 추출 중…':p.voice?'보컬 준비 완료 · 원곡 길이에 맞춰 반주를 만들면 함께 들립니다.':'원곡 보컬 듣기를 체크하면 AI 보컬 추출을 시작합니다.';
      return;
    }
    const active=A?StudioTracks.trackIds(A):[];
    const n=active.filter(id=>A.stemAudio?.[id]).length;
    for(const [k,id] of Object.entries(state.t4?.reference?.routes||{})){
      const menu=$('refSource_'+k);
      if(menu)menu.options[0].textContent=A&&active.includes(id)&&!A.stemAudio?.[id]&&menu.value==='audio'?'현재 가상악기 (원음 조건 확인)':'스템 원음 우선';
    }
    $('refPlayInfo').textContent=!A?'':(n?'원곡 악기 '+n+'개 사용':'가상악기 연주')+
      (A.previewVocal?(S.opts?.transpose||Math.abs(S.sc.lengthQ*A.spq-A.previewVocal.duration)>.12?' · 원곡 보컬과 키 또는 길이가 달라 싱크가 어긋날 수 있습니다.':' · 원곡 보컬 사용 가능'):' · 원곡 보컬 듣기를 체크해 원곡 또는 보컬 파일을 연결하세요.');
  }
  function resetReference4(){
    if($('refParts')){$('refParts').hidden=true;$('refRows').replaceChildren();}
    refJob4?.abort();refJob4=null;
    if(state.t4)state.t4.reference=null;
    $('refChord').checked=$('refRights').checked=false;
    $('refStop').disabled=true;
    $('refRun').disabled=false;
    $('refStatus').textContent='';
  }
function bindReference4(refresh){
  const rows=$('stemMap4');
  function assignments(){return Array.from(rows.querySelectorAll('select'),s=>({file:s.stemFile,id:s.value}));}
    $('refAudio').onchange=()=>{
      resetReference4();
rows.replaceChildren();
    let voice=false;
    for(const file of $('refAudio').files){
      const label=document.createElement('label'),sel=document.createElement('select');
      label.className='row';sel.stemFile=file;
      sel.add(new Option('제외',''));
      for(const [id,[name]] of Object.entries(refChoices4))sel.add(new Option(id==='other'?'스트링':name,id));
      sel.add(new Option('보컬 미리듣기','vocals'));
      const name=file.name.toLowerCase(),k=StemMidi.kind(name);
      sel.value=k==='vocals'?(voice||/backing|background|백보컬/.test(name)?'':'vocals'):
        /percussion|퍼커션/.test(name)?'percussion':/electric.?guitar|eguitar|일렉기타/.test(name)?'eguitar':
        /synth|epiano|electric.?piano|신스/.test(name)?'epiano':/brass|horn|관악/.test(name)?'wind':
        k==='strings'?'other':k==='other'||k==='instrumental'?'':k;
      if(sel.value==='vocals')voice=true;
      sel.onchange=()=>{resetReference4();$('refStatus').textContent='배정 변경 후 스템 연주를 다시 분석하세요.';};
      label.append(file.name+' ',sel);rows.append(label);
    }
    if(rows.childElementCount){
      $('refUse').checked=true;$('refUse').onchange();
      $('refStatus').textContent='파일별 악기를 확인한 뒤 사용 권한에 체크하세요.';
    }
    };
    $('refRights').onchange=()=>{
      if(!$('refRights').checked){refJob4?.abort();return;}
      if($('refAudio').files.length&&!state.t4?.reference)$('refRun').click();
      else if(!$('refAudio').files.length)$('refStatus').textContent='스템 파일을 먼저 선택하세요.';
    };
    for(const button of document.querySelectorAll('#refTags button')){
      button.onclick=()=>{
        const ta=$('refLyrics'),pos=ta.selectionStart;
        const prefix=pos&&ta.value[pos-1]!=='\n'?'\n':'';
        ta.setRangeText(prefix+button.textContent+'\n',pos,pos,'end');
        ta.focus();ta.oninput();
      };
    }
    $('refLyrics').oninput=()=>{$('o4lyr').value=$('refLyrics').value;lyrChanged();};
    $('refStop').onclick=()=>refJob4?.abort();
    $('refRun').onclick=async()=>{
      if(refJob4)return;
      if($('b4acc').disabled){$('refStatus').textContent='편곡 작업이 끝난 뒤 분석을 눌러 주세요.';return;}
      const S=state.t4,file=$('refAudio').files[0],status=$('refStatus');
if(!file)return status.textContent='악기 스템을 선택하세요.';
    if(!$('b4stop').disabled)return status.textContent='재생을 멈춘 뒤 분석하세요.';
      if(!$('refRights').checked)return status.textContent='사용 권한을 확인하세요.';
      const job=refJob4=new AbortController();
      $('refRun').disabled=true;$('refStop').disabled=false;
      status.textContent='스템 읽는 중…';
      try{
const ref=await StemMidi.importParts(assignments(),S.sc,job.signal,(label,f)=>{
          if(refJob4===job)status.textContent=label+' '+Math.round((f||0)*100)+'%';
        });
        if(refJob4!==job||S!==state.t4)return;
        job.signal.throwIfAborted();
S.reference=ref;S.modeSettings={};const keep=$('refUse').checked;

        document.querySelectorAll('#o4inst [data-inst]').forEach(c=>{
          c.checked=!!ref.tracks[c.dataset.inst==='strings'?'other':c.dataset.inst];
        });
        $('o4drum').checked=!!ref.tracks.drums;
        $('o4adlib').checked=$('o4introSolo').checked=false;
        const pct=sourceTempo4(S.sc,ref);
        $('refChord').checked=false;
        $('o4mel').checked=false;syncMelody4();$('o4solo').value='none';
        $('o4k').value=0;$('o4k').oninput();
        if($('refVocal'))$('refVocal').checked=true;
setTempoRange4(keep?(pct??100):100);$('o4t').oninput();
$('refUse').disabled=false;
showRef4(ref);refresh();
        const panel=$('o4inst').closest('details');
        if(panel){
          panel.open=true;
          if(panel.getClientRects().length)panel.scrollIntoView({block:'start'});
        }
status.textContent='분석 완료 · '+Object.keys(ref.tracks).length+'개 악기 배정'+(ref.skipped.length?' · 음표 없음 '+ref.skipped.join(', '):'');
      }catch(e){
        if(refJob4===job)status.textContent=job.signal.aborted?'분석 중단됨':'분석 실패 · '+e.message;
      }finally{
        if(refJob4===job){refJob4=null;$('refRun').disabled=false;$('refStop').disabled=true;}
      }
    };
  }
  function opts4() {
    const inst = {}, vol = {};
    document.querySelectorAll('#o4inst [data-inst]').forEach(c => inst[c.dataset.inst] = c.checked);
    document.querySelectorAll('#o4inst [data-vol]').forEach(r => vol[r.dataset.vol] = +r.value / 100);
    const menu=$('o4melinst'), guide=$('o4mel').checked && menu.value!=='none';
    // Project files require a valid instrument ID even when the guide is off.
    const mInst=guide?menu.value:(menu.dataset.last||'flute');
    vol.drums = +($('o4drumv')?.value ?? 100) / 100;
    if(guide) vol[mInst] = Math.max(vol[mInst] ?? 0, +($('o4melv')?.value ?? 100) / 100);
    vol.flute = +($('o4melv')?.value ?? 100) / 100;
    return { style: $('o4style').value, inst, vol, drums: $('o4drum').checked, transpose: +$('o4k').value, tempoPct: +$('o4t').value, melodyGuide: guide, melodyInst: mInst, soloInst: $('o4solo')?.value || 'none', adlib: $('o4adlib') ? $('o4adlib').checked : true, instrumentalSolo: $('o4introSolo').checked, countInBars: 1, synthMode: $('o4synth')?.value || 'auto' };
  }
  // Shift the visual cursor only. Both clocks start at the first musical beat.
  function refCursorTime4(time,countIn,leadMs,ratePct){
    if(time<countIn)return time;
    return countIn+(time-countIn)*(1+ratePct/100)+leadMs/1000;
  }
  function refAudioTime4(scoreTime,countIn,leadMs,ratePct){
    if(scoreTime<countIn)return scoreTime;
    const elapsed=(scoreTime-countIn-leadMs/1000)/(1+ratePct/100);
    // Compensate for rounding at a bar boundary without seeking into the count-in.
    return countIn+Math.max(0,elapsed+1e-9);
  }
  function updateSyncLabels4(){
    const lead=+$('refLead').value,rate=+$('refRate').value;
    $('refLeadText').textContent=(lead>0?'+':'')+(lead/1000).toFixed(2)+'초';
    $('refRateText').textContent=(rate>0?'+':'')+rate.toFixed(2)+'%';
  }
  let player4 = null;
  // Each part shares the same count-in and time origin. Cache the rendered
  // stereo part, not a second copy of every possible combination.
  function partKeys4(A){
    const parts=new Map();
    for(const e of A.ev){
      const key=e.guide?'guide:'+e.inst:e.inst;
      if(!parts.has(key))parts.set(key,{id:e.inst,ev:[],drum:[],on:true});
      parts.get(key).ev.push(e);
    }
    if(A.drum.length)parts.set('drums',{id:'drums',ev:[],drum:A.drum,on:true});
    return parts;
  }
  async function renderPart4(A,opts,part,progress){
    const stem={...A,ev:part.ev,drum:part.drum,clicks:[]};
    if(part.ev[0]?.guide)delete stem.stemAudio;
    const config={...opts,clicksInMix:false};
    try{return await Synth.renderAccompFast(stem,config,progress);}
    catch(error){
      if(stem.stemAudio?.[part.id]||error instanceof RangeError)throw error;
      return Synth.renderAccomp(stem,config,progress);
    }
  }
  function addPart4(output,input,gain){
    for(let c=0;c<2;c++){
      const dst=output.getChannelData(c),src=input.getChannelData(Math.min(c,input.numberOfChannels-1));
      const len=Math.min(src.length,dst.length);
      for(let i=0;i<len;i++)dst[i]+=src[i]*gain;
    }
  }
  async function prepareParts4(S,A,opts){
    const parts=partKeys4(A),sr=44100;
    const sum=new AudioBuffer({length:Math.ceil(A.dur*sr),sampleRate:sr,numberOfChannels:2});
    let index=0;
    for(const part of parts.values()){
      if(S!==state.t4||S.A!==A)throw Error('작업이 변경되었습니다.');
      part.buf=await renderPart4(A,opts,part,(msg,f)=>prog('p4',msg,.86*(index+f)/parts.size));
      addPart4(sum,part.buf,1);index++;
    }
    // A single fixed trim prevents other instruments getting louder on mute.
    const channels=[sum.getChannelData(0),sum.getChannelData(1)];
    const loud=Mix.lufs(channels),peak=Mix.samplePeakDb(channels);
    const trim=Mix.dB(Math.min(8,Number.isFinite(loud)?-14-loud:0,Number.isFinite(peak)?-1-peak:0));
    for(const ch of channels)for(let j=0;j<ch.length;j++)ch[j]*=trim;
    return {parts,trim,sum,A};
  }
  function liveParts4(ctx,bus,bank,offset,t0){
    const nodes=new Map();
    function update(key,initial=false,replace=false){
      const part=bank.parts.get(key);
      if(!part||ctx.state==='closed')return;
      const old=nodes.get(key);
      if(old&&replace){
        old.gain.setTargetAtTime(0,ctx.currentTime,.009);
        nodes.delete(key);
        setTimeout(()=>old.disconnect?.(),150);
      }else if(old){
        old.gain.setTargetAtTime(part.on?bank.trim:0,ctx.currentTime,.009);
        return;
      }
      if(!part.on)return;
      const start=Math.max(t0,ctx.currentTime+.008),pos=offset+start-t0;
      if(pos>=part.buf.duration)return;
      const src=ctx.createBufferSource(),gain=ctx.createGain();
      src.buffer=part.buf;src.connect(gain);gain.connect(bus);
      gain.gain.value=initial?bank.trim:0;
      if(!initial)gain.gain.setTargetAtTime(bank.trim,start,.009);
      src.start(start,pos);nodes.set(key,gain);
    }
    for(const key of bank.parts.keys())update(key,true);
    return update;
  }
  function playBuf(buf, btn, label, startAt = 0, fromScore = false) {
    $('mixOriginal')?.pause();
    if (player4) { const sameBtn = player4.btn === btn && startAt === 0 && !fromScore; player4.stop(); if (sameBtn) { player4 = null; return; } }
    const ctx = new AudioContext(), s = ctx.createBufferSource(), g = ctx.createGain(), comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -2; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.08;
    g.gain.value = +($('o4mvol')?.value ?? 100) / 100;
    const bank=btn.id==='b4accplay'&&state.t4?.bank?.sum===buf?state.t4.bank:null;
    s.buffer = buf;
    const soloGain=btn.id==='mixVoice'?ctx.createGain():null;
    if(soloGain){soloGain.gain.value=+$('refVocalVol').value/100;s.connect(soloGain);soloGain.connect(g);}
    else if(!bank)s.connect(g);
    g.connect(comp); comp.connect(ctx.destination);
    const A=state.t4?.A;
    const vocal=A?.previewVocal;
    const monitor=vocal&&['b4accplay','b4MixPlay'].includes(btn.id);
    // A timeline seek already supplies audio seconds. Only score clicks need the inverse.
    if(fromScore&&monitor&&$('refLead')){
      startAt=refAudioTime4(startAt,A.countIn,+$('refLead').value,+$('refRate').value);
    }
    const offset=Math.max(0,Math.min(buf.duration-.05,startAt));
    let voice=monitor?ctx.createGain():null;
    const setVocal=()=>{
      if(soloGain)soloGain.gain.setTargetAtTime(+$('refVocalVol').value/100,ctx.currentTime,.015);
      if(voice)voice.gain.setTargetAtTime($('refVocal').checked?+$('refVocalVol').value/100:0,ctx.currentTime,.015);
    };
    if(ctx.state==='suspended')ctx.resume().catch(()=>{});
    const t0=ctx.currentTime+.025;
    if(monitor&&offset<A.countIn+vocal.duration){
      const vs=ctx.createBufferSource();vs.buffer=vocal;
      voice.gain.value=$('refVocal').checked?+$('refVocalVol').value/100:0;
      vs.connect(voice);voice.connect(g);
      vs.start(t0+Math.max(0,A.countIn-offset),Math.max(0,offset-A.countIn));
    }
    const switchPart=bank?liveParts4(ctx,g,bank,offset,t0):null;
    s.start(t0,offset);

    btn.textContent = '■ 멈춤';
    let frame;
    const advance=()=>{
      const curT=offset+Math.max(0,ctx.currentTime-t0);
      const cursor=monitor&&$('refLead')?refCursorTime4(curT,A.countIn,+$('refLead').value,+$('refRate').value):curT;
      state.t4?.scoreCtl?.update(cursor);
      frame=requestAnimationFrame(advance);
    };
    frame=requestAnimationFrame(advance);
    const stop = () => { cancelAnimationFrame(frame); try { s.stop(); } catch { } ctx.close(); btn.textContent = label; state.t4?.scoreCtl?.clear(); };
    const setGain = v => { try { g.gain.setTargetAtTime(v, ctx.currentTime, 0.02); } catch { g.gain.value = v; } };
    s.onended = () => { cancelAnimationFrame(frame); if(ctx.state!=='closed')ctx.close().catch(()=>{}); if (player4?.stop === stop) { player4 = null; btn.textContent = label; state.t4?.scoreCtl?.clear(); } };
    const joinVoice=()=>{
      if(voice||!A?.previewVocal||A!==state.t4?.A||!['b4accplay','b4MixPlay'].includes(btn.id)||ctx.state==='closed')return;
      const now=Math.max(ctx.currentTime,t0),pos=offset+now-t0-A.countIn;
      if(pos>=A.previewVocal.duration)return;
      const vs=ctx.createBufferSource();vs.buffer=A.previewVocal;
      voice=ctx.createGain();voice.gain.value=$('refVocal').checked?+$('refVocalVol').value/100:0;
      vs.connect(voice);voice.connect(g);vs.start(now+Math.max(0,-pos),Math.max(0,pos));
    };
    player4 = { stop, btn, setGain, setVocal, buf, label, joinVoice,bank,switchPart };
  }
  // ---------- ④ 악기별 트랙 믹서 · 이펙트(EQ·리버브·딜레이) · 마스터링 · WAV/MP3 엔진
  const t4Mixer = (() => {
    const INST_NAMES = {
      piano: '피아노', epiano: '전자피아노', guitar: '어쿠스틱 기타', eguitar: '일렉기타',
      strings: '스트링', bass: '베이스', wind: '관악기', flute: '플루트',
      accordion: '아코디언', percussion: '퍼커션', drums: '드럼'
    };
    const stateMix = {
      tracks: new Map(), // id -> { id, label, vol, pan, mute, solo, low, mid, high, rev, dly, buf }
      dryMode: false,
      revDecay: 1.8,
      revReturn: 0.3,
      dlyTime: 0.3,
      dlyFb: 0.35,
      dlyReturn: 0.25,
      masterLow: 0,
      masterHigh: 0,
      masterCompThresh: -14,
      masterLimiter: true,
      renderedBuf: null
    };

    function getInstLabel(id) {
      if (id === 'drums') return '드럼';
      return (typeof Synth !== 'undefined' && Synth.INSTR && Synth.INSTR[id]?.label) || INST_NAMES[id] || id;
    }

    function createImpulse(ctx, duration, decay) {
      const rate = ctx.sampleRate;
      const len = Math.max(1, Math.floor(rate * duration));
      const buf = ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
      return buf;
    }

    function reset(trackIds, preserve = false) {
      const previous = preserve ? new Map(stateMix.tracks) : new Map();
      stateMix.tracks.clear();
      stateMix.renderedBuf = null;
      for (const id of trackIds) {
        stateMix.tracks.set(id, {
          id,
          label: getInstLabel(id),
          vol: 1.0,
          pan: 0,
          mute: false,
          solo: false,
          low: 0,
          mid: 0,
          high: 0,
          rev: 0.2,
          dly: 0,
          ...(previous.get(id) || {}),
          buf: null
        });
      }
      renderUI();
    }

    function invalidateRender() {
      stateMix.renderedBuf = null;requestAutosave4();
    }
    function snapshot() {
      const {tracks,renderedBuf,...rest}=stateMix;
      return {...rest,tracks:Array.from(tracks.values(),({buf,label,...t})=>t)};
    }
    function restore(m) {
      for(const t of m.tracks){const current=stateMix.tracks.get(t.id);if(current)Object.assign(current,t,{buf:null});}
      const mapping={revDecay:['t4RevDec',1],revReturn:['t4RevRet',100],dlyTime:['t4DlyTime',1],dlyFb:['t4DlyFb',100],dlyReturn:['t4DlyRet',100],masterLow:['t4MLow',1],masterHigh:['t4MHigh',1],masterCompThresh:['t4MComp',1]};
      for(const [k,[id,mult]] of Object.entries(mapping)){stateMix[k]=m[k];$(id).value=m[k]*mult;$(id).oninput();}
      stateMix.dryMode=m.dryMode;$('t4DryMode').checked=m.dryMode;
      stateMix.masterLimiter=m.masterLimiter;$('t4MasterLim').checked=m.masterLimiter;
      invalidateRender();renderUI();
    }
    async function dryStem(S,source,id,onProg) {
      return Synth.renderAccompFast(StudioTracks.stem(source,id),{...S.opts,dry:true,clicksInMix:false},onProg);
    }


    function renderUI() {
      const grid = $('t4ChannelsGrid');
      if (!grid) return;
      if (!stateMix.tracks.size) {
        grid.innerHTML = '<div class="hint">반주를 만들면 악기별 믹서(볼륨·좌우 패닝·M/S·3밴드 EQ·리버브/딜레이 센드)가 나타납니다.</div>';
        return;
      }
      grid.innerHTML = Array.from(stateMix.tracks.values()).map(t => `
        <div class="inst-item" style="flex-direction:column;align-items:stretch;gap:5px;padding:10px" data-trk="${t.id}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <b>${t.label}</b>
            <span style="display:flex;gap:4px">
              <button type="button" class="btn ${t.mute ? 'on' : ''}" data-act="mute" style="padding:2px 8px">M</button>
              <button type="button" class="btn ${t.solo ? 'on' : ''}" data-act="solo" style="padding:2px 8px">S</button>
            </span>
          </div>
          <label style="font-size:.82rem">볼륨 <b data-out="vol">${Math.round(t.vol * 100)}</b>% <input type="range" min="0" max="150" step="5" value="${Math.round(t.vol * 100)}" data-p="vol"></label>
          <label style="font-size:.82rem">좌우 <b data-out="pan">${t.pan === 0 ? 'C' : (t.pan < 0 ? 'L' + Math.abs(Math.round(t.pan * 100)) : 'R' + Math.round(t.pan * 100))}</b> <input type="range" min="-100" max="100" step="5" value="${Math.round(t.pan * 100)}" data-p="pan"></label>
          <label style="font-size:.82rem">Low EQ <b data-out="low">${t.low}</b>dB <input type="range" min="-12" max="12" step="1" value="${t.low}" data-p="low"></label>
          <label style="font-size:.82rem">Mid EQ <b data-out="mid">${t.mid}</b>dB <input type="range" min="-12" max="12" step="1" value="${t.mid}" data-p="mid"></label>
          <label style="font-size:.82rem">High EQ <b data-out="high">${t.high}</b>dB <input type="range" min="-12" max="12" step="1" value="${t.high}" data-p="high"></label>
          <label style="font-size:.82rem">리버브 <b data-out="rev">${Math.round(t.rev * 100)}</b>% <input type="range" min="0" max="100" step="5" value="${Math.round(t.rev * 100)}" data-p="rev"></label>
          <label style="font-size:.82rem">딜레이 <b data-out="dly">${Math.round(t.dly * 100)}</b>% <input type="range" min="0" max="100" step="5" value="${Math.round(t.dly * 100)}" data-p="dly"></label>
        </div>
      `).join('');

      grid.querySelectorAll('[data-trk]').forEach(card => {
        const t = stateMix.tracks.get(card.dataset.trk);
        if (!t) return;
        card.querySelectorAll('input[type=range]').forEach(inp => {
          inp.oninput = () => {
            invalidateRender();
            const p = inp.dataset.p, v = +inp.value;
            if (p === 'vol') { t.vol = v / 100; card.querySelector('[data-out="vol"]').textContent = v; }
            else if (p === 'pan') { t.pan = v / 100; card.querySelector('[data-out="pan"]').textContent = v === 0 ? 'C' : (v < 0 ? 'L' + Math.abs(v) : 'R' + v); }
            else if (p === 'low') { t.low = v; card.querySelector('[data-out="low"]').textContent = v; }
            else if (p === 'mid') { t.mid = v; card.querySelector('[data-out="mid"]').textContent = v; }
            else if (p === 'high') { t.high = v; card.querySelector('[data-out="high"]').textContent = v; }
            else if (p === 'rev') { t.rev = v / 100; card.querySelector('[data-out="rev"]').textContent = v; }
            else if (p === 'dly') { t.dly = v / 100; card.querySelector('[data-out="dly"]').textContent = v; }
          };
        });
        card.querySelectorAll('button[data-act]').forEach(btn => {
          btn.onclick = () => {
            invalidateRender();
            if (btn.dataset.act === 'mute') { t.mute = !t.mute; btn.classList.toggle('on', t.mute); }
            if (btn.dataset.act === 'solo') { t.solo = !t.solo; btn.classList.toggle('on', t.solo); }
            
          };
        });
      });
      
    }

    async function ensureAllTrackBuffers(onProg) {
      const S = state.t4;
      if (!S || !S.A) throw new Error('먼저 반주를 만들어 주세요.');
      const source = S.A;
      const list = Array.from(stateMix.tracks.values());
      for (let i = 0; i < list.length; i++) {
        if (state.t4 !== S || S.A !== source) throw new Error('반주가 바뀌었어요. 다시 실행해 주세요.');
        const t = list[i];
        if (!t.buf) {
          const stemA = {
            ...S.A,
            ev: t.id === 'drums' ? [] : (S.A.ev || []).filter(e => e.inst === t.id),
            drum: t.id === 'drums' ? (S.A.drum || []) : [],
            clicks: []
          };
          const stemOpts = { ...(S.opts || {}), clicksInMix: false };
          const buf = await Synth.renderAccompFast(stemA, stemOpts, (msg, f) => {
            if (onProg) onProg(`${t.label} 트랙 준비 중 (${i + 1}/${list.length})`, ((i + f) / list.length) * 0.65);
          });
          if (state.t4 !== S || S.A !== source) throw new Error('반주가 바뀌었어요. 다시 실행해 주세요.');
          t.buf=buf;
        }
      }
      return list;
    }

    async function renderMixMaster(onProg, options = {}) {
      const { soloTrackId = null, forceDry = false } = options;
      const S=state.t4, source=S?.A;
      const list = await ensureAllTrackBuffers(onProg);
      if (!list.length) throw new Error('렌더링할 악기 트랙이 없습니다.');

      const useDry = forceDry || stateMix.dryMode;
      const hasSolo = soloTrackId ? true : list.some(t => t.solo);
      const active = list.filter(t => soloTrackId ? t.id === soloTrackId : (hasSolo ? t.solo : !t.mute));

      const sr = list[0].buf.sampleRate;
      const tail = useDry ? 0 : Math.floor(sr * 1.5);
      const maxLen = Math.max(...list.map(t => t.buf.length)) + tail;
      const octx = new OfflineAudioContext(2, maxLen, sr);

      const mLow = octx.createBiquadFilter(); mLow.type = 'lowshelf'; mLow.frequency.value = 120; mLow.gain.value = useDry ? 0 : stateMix.masterLow;
      const mHigh = octx.createBiquadFilter(); mHigh.type = 'highshelf'; mHigh.frequency.value = 8000; mHigh.gain.value = useDry ? 0 : stateMix.masterHigh;
      const comp = octx.createDynamicsCompressor();
      comp.threshold.value = (!useDry && stateMix.masterLimiter) ? stateMix.masterCompThresh : 0;
      comp.ratio.value = (!useDry && stateMix.masterLimiter) ? 4 : 1;
      comp.knee.value = 6; comp.attack.value = 0.005; comp.release.value = 0.15;
      const mGain = octx.createGain(); mGain.gain.value = 0.9;

      mLow.connect(mHigh); mHigh.connect(comp); comp.connect(mGain); mGain.connect(octx.destination);

      const rev = octx.createConvolver();
      rev.buffer = createImpulse(octx, stateMix.revDecay, 2.0);
      const revRet = octx.createGain();
      revRet.gain.value = useDry ? 0 : stateMix.revReturn;
      rev.connect(revRet); revRet.connect(mLow);

      const dly = octx.createDelay(2.0);
      dly.delayTime.value = stateMix.dlyTime;
      const dlyFb = octx.createGain();
      dlyFb.gain.value = stateMix.dlyFb;
      const dlyRet = octx.createGain();
      dlyRet.gain.value = useDry ? 0 : stateMix.dlyReturn;
      dly.connect(dlyFb); dlyFb.connect(dly); dly.connect(dlyRet); dlyRet.connect(mLow);

      for (const t of active) {
        if (!t.buf) continue;
        const src = octx.createBufferSource(); src.buffer = t.buf;
        const eqL = octx.createBiquadFilter(); eqL.type = 'lowshelf'; eqL.frequency.value = 250; eqL.gain.value = useDry ? 0 : t.low;
        const eqM = octx.createBiquadFilter(); eqM.type = 'peaking'; eqM.frequency.value = 1200; eqM.Q.value = 1; eqM.gain.value = useDry ? 0 : t.mid;
        const eqH = octx.createBiquadFilter(); eqH.type = 'highshelf'; eqH.frequency.value = 4500; eqH.gain.value = useDry ? 0 : t.high;
        const g = octx.createGain(); g.gain.value = t.vol;
        const pan = octx.createStereoPanner(); pan.pan.value = useDry ? 0 : t.pan;
        const rSend = octx.createGain(); rSend.gain.value = useDry ? 0 : t.rev;
        const dSend = octx.createGain(); dSend.gain.value = useDry ? 0 : t.dly;

        src.connect(eqL); eqL.connect(eqM); eqM.connect(eqH); eqH.connect(g); g.connect(pan); pan.connect(mLow);
        g.connect(rSend); rSend.connect(rev);
        g.connect(dSend); dSend.connect(dly);
        src.start(0);
      }

      if (onProg) onProg('믹스·마스터링 오디오 렌더링 중', 0.72);
      const rendered = await octx.startRendering();
      const norm = await Mix.normalizeLimit(Mix.toStereo(rendered, rendered.length), -14, -1, f => onProg && onProg('마스터 레벨 최적화 (−14 LUFS)', 0.8 + 0.2 * f));
      let outBuf = Mix.arrToBuffer(norm, sr);
      const live=active.filter(t=>t.vol>0&&(S.opts.vol?.[t.id]??1)>0);
      if(!live.length)throw Error('재생할 악기의 음소거와 음량을 확인하세요.');
      const ids=new Set(live.map(t=>t.id));
      const expected={ev:source.ev.filter(e=>ids.has(e.inst)),drum:ids.has('drums')?source.drum:[]};
      if(Synth.checkPlayback){
        try{Synth.checkPlayback(outBuf,expected,S.opts);}
        catch(e){
          if(!options.preview||forceDry||soloTrackId||state.t4!==S||S.A!==source)throw e;
          onProg?.('믹서 효과를 우회해 소리 복구 중',.95);
          const L=outBuf.getChannelData(0),R=outBuf.getChannelData(1);
          L.fill(0);R.fill(0);
          for(const t of live){
            const l=t.buf.getChannelData(0),r=t.buf.getChannelData(1);
            for(let i=0;i<l.length;i++){L[i]+=l[i]*t.vol;R[i]+=r[i]*t.vol;}
          }
          for(let i=0;i<L.length;i++){L[i]=Math.tanh(L[i]);R[i]=Math.tanh(R[i]);}
          Synth.checkPlayback(outBuf,expected,S.opts);
          $('refPlayInfo').textContent='믹서 효과를 우회해 재생합니다. 저장 전에 효과 설정을 확인하세요.';
          return outBuf;
        }
      }
      if(state.t4!==S||S.A!==source)throw new Error('반주가 바뀌었어요. 다시 실행해 주세요.');
      if (!soloTrackId && !forceDry) stateMix.renderedBuf = outBuf;
      return outBuf;
    }

    function initControls() {
      const bindSl = (id, outId, fn) => {
        const el = $(id); if (!el) return;
        el.oninput = () => { invalidateRender(); const v = +el.value; if ($(outId)) $(outId).textContent = fn(v, el); };
        el.oninput();
      };
      if ($('t4DryMode')) $('t4DryMode').onchange = e => { invalidateRender(); stateMix.dryMode = e.target.checked; };
      bindSl('t4RevDec', 'v4RevDec', v => { stateMix.revDecay = v; return v.toFixed(1); });
      bindSl('t4RevRet', 'v4RevRet', v => { stateMix.revReturn = v / 100; return v; });
      bindSl('t4DlyTime', 'v4DlyTime', v => { stateMix.dlyTime = v; return v.toFixed(2); });
      bindSl('t4DlyFb', 'v4DlyFb', v => { stateMix.dlyFb = v / 100; return v; });
      bindSl('t4DlyRet', 'v4DlyRet', v => { stateMix.dlyReturn = v / 100; return v; });
      bindSl('t4MLow', 'v4MLow', v => { stateMix.masterLow = v; return v; });
      bindSl('t4MHigh', 'v4MHigh', v => { stateMix.masterHigh = v; return v; });
      bindSl('t4MComp', 'v4MComp', v => { stateMix.masterCompThresh = v; return v; });
      if ($('t4MasterLim')) $('t4MasterLim').onchange = e => { invalidateRender(); stateMix.masterLimiter = e.target.checked; };

      if ($('b4MixPlay')) $('b4MixPlay').onclick = async () => {
        const btn = $('b4MixPlay');
        if (player4 && player4.btn === btn) { playBuf(null, btn, '▶ 믹스·마스터 편곡 듣기'); return; }
        btn.disabled = true;
        try {
          const buf = stateMix.renderedBuf || await renderMixMaster((l, f) => prog('p4', l, f),{preview:true});
          progDone('p4', '믹스·마스터 반주 재생 중');
          btn.disabled = false;
          playBuf(buf, btn, '▶ 믹스·마스터 편곡 듣기');
        } catch (e) { btn.disabled = false; showError('p4', e); }
      };

      if ($('b4MixWav')) $('b4MixWav').onclick = async () => {
        const btn = $('b4MixWav'); btn.disabled = true;
        try {
          const buf = stateMix.renderedBuf || await renderMixMaster((l, f) => prog('p4', l, f));
          const blob = Mix.wavBlob([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate);
          saveFile(blob, safeName(state.t4?.title) + '(믹스마스터).wav', 'fb4');
          progDone('p4', '믹스·마스터 WAV 저장 완료 · ' + (blob.size / 1048576).toFixed(1) + ' MB');
        } catch (e) { showError('p4', e); }
        btn.disabled = false;
      };

      if ($('b4MixMp3')) $('b4MixMp3').onclick = async () => {
        const btn = $('b4MixMp3'); btn.disabled = true;
        try {
          const buf = stateMix.renderedBuf || await renderMixMaster((l, f) => prog('p4', l, f * 0.7));
          const blob = await Mix.mp3Blob([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate, 192, f => prog('p4', 'MP3 인코딩 중', 0.7 + 0.3 * f));
          saveFile(blob, safeName(state.t4?.title) + '(믹스마스터).mp3', 'fb4');
          progDone('p4', '믹스·마스터 MP3 저장 완료 · ' + (blob.size / 1048576).toFixed(1) + ' MB');
        } catch (e) { showError('p4', e); }
        btn.disabled = false;
      };

      if ($('b4MixStems')) $('b4MixStems').onclick = async () => {
        const btn = $('b4MixStems'); btn.disabled = true;
        try {
          const S=state.t4, arrangement = S?.A;
          if (!arrangement) throw new Error('먼저 반주를 만들어 주세요.');
          const isDry = stateMix.dryMode;
          const modeTxt = isDry ? 'Dry' : 'Wet';
          const list = isDry ? Array.from(stateMix.tracks.values()) : await ensureAllTrackBuffers((l, f) => prog('p4', l, f * 0.5));
          for (let i = 0; i < list.length; i++) {
            const t = list[i];
            prog('p4', `Cubase용 스템 출력 (${i + 1}/${list.length}): ${t.label} [${modeTxt}]`, 0.5 + 0.5 * (i / list.length));
            if (state.t4!==S||S.A!==arrangement) throw new Error('반주가 바뀌었어요. 스템을 다시 저장해 주세요.');
            const buf = isDry ? await dryStem(S,arrangement,t.id) : await renderMixMaster(null, { soloTrackId: t.id, forceDry: false });
            if (state.t4?.A !== arrangement) throw new Error('반주가 바뀌었어요. 스템을 다시 저장해 주세요.');
            const blob = Mix.stemWavBlob(buf, arrangement.countIn);
            saveFile(blob, `${safeName(state.t4?.title)}_${String(i + 1).padStart(2, '0')}_${t.label}_${modeTxt}.wav`, 'fb4');
            await new Promise(r => setTimeout(r, 250));
          }
          progDone('p4', `Cubase용 악기별 WAV 스템 ${list.length}개 저장 완료 (${modeTxt} · MIDI 곡 시작점에 맞춤)`);
        } catch (e) { showError('p4', e); }
        btn.disabled = false;
      };
    }

    return { refresh:renderUI, reset, snapshot, restore, dryStem, renderMixMaster, initControls, state: stateMix, getTrack: id => stateMix.tracks.get(id) };
  })();

  function mixProfile4(x,H,sc){
    const rate=22050, grid=DSP.makeGrid(H.beats);
    if(H.beats.length<4 || !(H.bpm>0))throw Error('박자를 찾기 어렵습니다. 더 긴 구간을 선택하세요.');
    const bpm=[H.bpm,H.bpm/2,H.bpm*2].filter(b=>b>=45&&b<=220)
      .sort((a,b)=>Math.abs(Math.log(a/sc.bpm))-Math.abs(Math.log(b/sc.bpm)))[0];
    if(!bpm)throw Error('템포를 추정하지 못했습니다.');
    const ratio=bpm/H.bpm, start=(H.phase||0)-(H.meter||4);
    const origin=Math.abs(grid.time(start))<Math.abs(grid.time(H.phase||0))?start:H.phase||0;
    const slots=[], offsets=[], span=4*sc.meter*4/(sc.beatType||4);
    let lo=0,mid=0,prev=[0,0,0],sum=0;
    for(let i=0;i<x.length;i+=220){
      const e=[0,0,0];
      for(let j=i;j<Math.min(i+220,x.length);j++){
        lo+=.044*(x[j]-lo);mid+=.52*(x[j]-mid);
        e[0]+=lo*lo;e[1]+=(mid-lo)**2;e[2]+=(x[j]-mid)**2;
      }
      const exact=(grid.pos(i/rate)-origin)*ratio*4, at=Math.round(exact);
      if(at<0)continue;
      const s=slots[at] ||= [0,0,0,0];
      for(let k=0;k<3;k++){
        const v=Math.sqrt(e[k]/220);
        if(v-prev[k]>s[k]){s[k]=v-prev[k];(offsets[at] ||= [0,0,0])[k]=exact-at;}
        prev[k]=v;
        s[3]=Math.max(s[3],v);sum+=v;
      }
    }
    if(!slots.length||sum<.0001*x.length/220)throw Error('소리가 너무 작습니다.');
    const scale=[0,1,2,3].map(k=>{
      const values=slots.filter(Boolean).map(s=>s[k]).sort((a,b)=>a-b);
      return Math.max(.00001,values[Math.floor(values.length*.92)]);
    });
    const data=Array.from(slots,s=>(s||[0,0,0,0]).map((v,k)=>Math.min(1,v/scale[k])));
    const density=data.filter(s=>s[2]>.55).length/data.length;
    const bright=scale[2]/scale[3], low=scale[0]/scale[3];
    const style=sc.meter===3?'waltz':bright>.12&&density>.19?'poprock':bpm<89?(low>.32&&bright>.08?'rockballad':'ballad'):bright>.055?'folkrock':'ballad';
    return {style,bpm,data,offsets,span,drums:bright>.022||low>.26,bass:low>.07};
  }
  // Transfer attacks, never pitches, from the local mix to score voices.
  function followRhythm4(A,p,sc,o,source){
    const unit=A.spq/4,total=sc.lengthQ*4,end=A.countIn+total*unit;
    const tick=t=>(t-A.countIn)/unit, time=i=>A.countIn+i*unit;
    const levels=i=>p.data[source(i)]||[0,0,0,0];
    const hits=[[],[],[]], silent=new Set();
    for(let i=0;i<total;i++){
      const j=source(i), s=p.data[j];
      if(!s)continue;
      if(s[3]<.045 && levels(i-1)[3]<.07 && levels(i+1)[3]<.07)silent.add(i);
      for(let k=0;k<3;k++){
        if(s[3]<.13||s[k]<.56||s[k]< (p.data[j-1]?.[k]||0)||s[k]<= (p.data[j+1]?.[k]||0))continue;
        const drift=Math.max(-.38,Math.min(.38,p.offsets?.[j]?.[k]||0));
        const pos=Math.max(0,i+drift);
        if(pos<total-.18)hits[k].push({i,pos,v:s[k],level:s[3]});
      }
    }
    const byTick=hits.map(list=>new Map(list.map(h=>[h.i,h])));
    const groups=new Map(), extra=[];
    const boundaries=[0,...(sc.chords||[]).map(c=>c.q4*4),total].filter(Number.isFinite).sort((a,b)=>a-b);
    const chord=i=>{
      let l=0,r=boundaries.length;
      while(l<r){const m=(l+r)>>1;if(boundaries[m]>i+.001)r=m;else l=m+1;}
      return l;
    };
    for(const e of A.ev){
      if((o.melodyGuide&&o.melodyInst===e.inst)||o.soloInst===e.inst)continue;
      if(!['bass','guitar','eguitar','piano','epiano'].includes(e.inst))continue;
      const i=Math.max(0,Math.round(tick(e.t))), key=e.inst+':'+i;
      if(!groups.has(key))groups.set(key,{i,k:e.inst==='bass'?0:1,notes:[]});
      groups.get(key).notes.push(e);
    }
    const occupied=new Set(groups.keys()), used=new Set();
    // Reserve strong on-grid attacks before moving nearby offbeats.
    for(const g of [...groups.values()].sort((a,b)=>levels(b.i)[b.k]-levels(a.i)[a.k])){
      const {i,k,notes}=g, inst=notes[0].inst;
      const head=Math.min(...notes.map(n=>n.t));
      const match=byTick[k].get(i)||[byTick[k].get(i-1),byTick[k].get(i+1)].find(h=>h&&h.v>.76&&
        !occupied.has(inst+':'+h.i)&&!used.has(inst+':'+h.i)&&chord(h.i)===chord(i)&&
        Math.floor(h.i/p.span)===Math.floor(i/p.span)&&levels(i)[k]<.36);
      if(!match){if(silent.has(i))for(const n of notes)n.v=Math.max(1,Math.round(n.v*.15));continue;}
      const target=Math.max(Math.floor(i/p.span)*p.span,match.pos),shift=time(target)-head;
      if(chord(target)!==chord(i)||notes.some(n=>n.d-shift<.045||n.t+shift>=end))continue;
      used.add(inst+':'+match.i);
      for(const n of notes){
        n.t+=shift;n.d=Math.min(n.d-shift,end-n.t);
        n.v=Math.min(127,Math.round(n.v*(.96+.12*match.v)));
      }
    }
    // Re-articulate sustained notes only where the reference attacks again.
    for(const {i,k,notes} of groups.values()){
      const inst=notes[0].inst;
      const h=Array.from({length:6},(_,j)=>byTick[k].get(i+j+2)).find(h=>h && h.v>=.86 && h.level>.3 &&
        chord(h.pos)===chord(i)&&!occupied.has(inst+':'+h.i)&&!used.has(inst+':'+h.i)&&
        Math.floor(h.i/p.span)===Math.floor(i/p.span));
      if(!h)continue;
      const t=time(h.pos);
      for(const n of notes){
        const tail=n.t+n.d-t;
        if(t-n.t<unit*1.35||tail<unit*.85)continue;
        n.d=t-n.t-.012;
        extra.push({...n,t,d:tail*.95,v:Math.max(1,Math.round(n.v*.87))});
        used.add(inst+':'+h.i);
      }
    }
    for(const note of extra)A.ev.push(note);A.ev.sort((a,b)=>a.t-b.t);
    const last=new Map();
    for(const n of A.ev){
      const key=n.inst+':'+n.p, prev=last.get(key);
      if(prev&&prev.t+prev.d>n.t&&n.t-prev.t>.025&&!(o.melodyGuide&&o.melodyInst===n.inst)&&o.soloInst!==n.inst)
        prev.d=n.t-prev.t-.004;
      last.set(key,n);
    }
    if(!o.drums)return;
    const drum=[];
    for(let b=0;b<total;b+=p.span){
      const bar=A.drum.filter(e=>{const t=tick(e.t);return t>=b-.001&&t<b+p.span-.001;});
      const kicks=hits[0].filter(h=>h.i>=b&&h.i<b+p.span&&h.v>.73&&h.level>.28);
      const replace=kicks.length>=2&&kicks.length<=Math.ceil(p.span/2);
      for(const d of bar){
        const i=Math.round(tick(d.t));
        if(silent.has(i)||(replace&&d.k==='kick'))continue;
        const band=d.k==='kick'?0:2;
        const h=byTick[band].get(i);
        if(h)d.t=time(h.pos);
        else if(levels(i)[band]<.18)d.v*=.48;
        drum.push(d);
      }
      if(replace)for(const h of kicks)drum.push({t:time(h.pos),k:'kick',v:.42+.54*h.level});
      if(bar.some(d=>d.k==='hat')){
        for(const h of hits[2])if(h.i>=b&&h.i<b+p.span&&h.i%2&&h.v>.88&&h.level>.24&&
          !bar.some(d=>Math.abs(tick(d.t)-h.pos)<.65))
          drum.push({k:'hat',t:time(h.pos),v:.26+.28*h.level});
      }
    }
    A.drum=drum.sort((a,b)=>a.t-b.t);
  }
  function applyMix4(A,p,sc,o,follow=true){
    const {data,span}=p, bars=Math.ceil(data.length/span), count=Math.ceil(sc.lengthQ*4/span);
    const source=j=>{
      const b=Math.floor(j/span);
      const k=Math.abs(bars-count)<=1?b:Math.floor(b*bars/count);
      return Math.max(0,Math.min(data.length-1,k*span+j%span));
    };
    const slot=q=>data[source(Math.max(0,Math.round(q*4)))]||[0,0,0,0];
    const at=e=>slot((e.t-A.countIn)/A.spq);
    for(const e of A.ev){
      if((o.melodyGuide&&e.inst===o.melodyInst)||e.inst===o.soloInst)continue;
      const s=at(e), accent=s[e.inst==='bass'?0:e.inst==='percussion'?2:1];
      e.v=Math.max(1,Math.min(127,Math.round(e.v*(.52+.43*s[3]+.28*accent))));
    }
    for(const e of A.drum){
      const s=at(e);
      e.v=Math.min(1.25,e.v*(.38+.47*s[3]+.45*s[e.k==='kick'?0:2]));
    }
    if(follow)return followRhythm4(A,p,sc,o,source);
    if(o.drums){
      const ticks=new Set(A.drum.filter(d=>d.k==='kick').map(d=>Math.round((d.t-A.countIn)*4/A.spq)));
      for(let i=2;i<sc.lengthQ*4;i+=2){
        const s=slot(i/4);
        if(s[0]<.92||s[3]<.45||ticks.has(i)||ticks.has(i-1)||ticks.has(i+1)||slot((i-1)/4)[0]>.65)continue;
        A.drum.push({k:'kick',t:A.countIn+i*A.spq/4,v:.55+.23*s[3]});ticks.add(i);
      }
      A.drum.sort((a,b)=>a.t-b.t);
    }
  }
  function t4Init() {
    t4Mixer.initControls();
    const sel = $('o4style'); for (const [k, v] of Object.entries(Synth.STYLES)) { const o = document.createElement('option'); o.value = k; o.textContent = v.label; sel.appendChild(o); }
    sel.onchange = styleChanged; styleChanged();
    const sl4 = (id, out, fmt) => { const s = $(id); if (!s) return; const f = () => $(out).textContent = fmt(+s.value); s.oninput = f; f(); };
    sl4('o4vd', 'v4vd', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v));
    sl4('o4md', 'v4md', v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v));
    sl4('o4rv', 'v4rv', v => v);
    if ($('o4mvol')) {
      const fMv = () => { const v = +$('o4mvol').value; $('v4mvol').textContent = v; if (player4?.setGain) player4.setGain(v / 100); };
      $('o4mvol').oninput = fMv; fMv();
    }
    $('o4k').oninput = () => { const v = +$('o4k').value; $('v4k').textContent = v === 0 ? '원키' : (v > 0 ? '+' : '') + v; state.t4?.scoreCtl?.setKeyTempo(v, +$('o4t').value, state.t4?.A?.countIn || 0); invalidate(); };
    $('o4t').oninput = () => { $('v4t').textContent = $('o4t').value; const S = state.t4; $('v4bpm').textContent = S.sc ? Math.round(S.sc.bpm * $('o4t').value / 100) : ''; S?.scoreCtl?.setKeyTempo(+$('o4k').value, +$('o4t').value, S?.A?.countIn || 0); invalidate(); };
    if($('refLead')){
      $('refLead').oninput=$('refRate').oninput=updateSyncLabels4;
      $('refSyncReset').onclick=()=>{$('refLead').value=0;$('refRate').value=0;updateSyncLabels4();};
    }
    if ($('b4scoretog')) $('b4scoretog').onclick = () => {
      const w = $('t4scoreWrap'), show = w.style.display === 'none';
      w.style.display = show ? 'block' : 'none';
      $('b4scoretog').classList.toggle('on', show);
      $('b4scoretog').textContent = show ? '🎼 악보 진행바 숨기기' : '🎼 악보 진행바 보기';
      if (show) state.t4?.scoreCtl?.ensure?.();
    };
    const exportButtons = ['b4midi','b4stems','b4MixPlay','b4MixWav','b4MixMp3','b4MixStems','b4projectSave','b4cubaseZip'];
    let rendering = false, exportingCubase = false;
    function enableExports(S) {
      vocalControls4(S?.A);
      const ready=!!S?.A&&!S.bank?.pending.size, tracks=ready&&StudioTracks.trackIds(S.A).length>0;
      for(const id of exportButtons)$(id).disabled=!ready||(id!=='b4midi'&&id!=='b4projectSave'&&!tracks)||(id==='b4cubaseZip'&&exportingCubase);
      requestAutosave4();
    }
    const invalidate = () => {
      const S=state.t4;if(!S)return;
      if(S.A&&S.edited){
        // A control change is only a pending regeneration, never silently discard hand-edited notes.
        S.scoreCtl?.setKeyTempo(S.opts.transpose,S.opts.tempoPct,S.A.countIn);
        $('arrNote').textContent='새 설정은 자동 반주를 다시 만들 때 적용됩니다. 현재 편집 내용과 내보내기는 유지됩니다.';
        return;
      }
      if(player4){player4.stop();player4=null;}
      const had=!!S.A;S.bank=null;S.A=null;S.mixArrangement=null;
      if($('mixMode')?.checked && S.mix?.voice)monitorMix(S);
      S.acc=null;S.guide=null;S.final=null;S.edited=false;
      $('b4accplay').disabled=true;$('b4guide').disabled=true;$('b4guideplay').disabled=true;$('b4rec').disabled=true;$('b4mix').disabled=true;$('r4b').style.display='none';
      $('b4stemFiles').innerHTML='';enableExports(S);t4Mixer.reset([]);
      if(had)progDone('p4','설정이 바뀌었어요 — 반주를 다시 만들어 주세요.');
    };
    sel.onchange=()=>{
if(!state.t4?.reference)styleChanged();
      syncRef4(true);invalidate();
    };
    function publishParts(S,bank){
      const A=S.A;
      const ev=[],drum=[];
      for(const part of bank.parts.values())if(part.on){
        for(const n of part.ev)ev.push(n);
        for(const n of part.drum)drum.push(n);
      }
      A.ev=ev;A.drum=drum;
      S.final=null;$('b4stemFiles').replaceChildren();
      const old=t4Mixer.state.tracks;
      for(const [id,t] of old)bank.settings.set(id,{...t,buf:null});
      t4Mixer.reset(StudioTracks.trackIds(A));
      for(const [id,t] of t4Mixer.state.tracks){
        if(bank.settings.has(id))Object.assign(t,bank.settings.get(id));
        const rows=[...bank.parts.values()].filter(x=>x.on&&x.id===id);
        if(rows.length===1)t.buf=rows[0].buf;
      }
      t4Mixer.refresh();
      enableExports(S);
    }
    function buildPart(S,key,config){
      const guide=key.startsWith('guide:'),id=guide?key.slice(6):key;
      const single={...config,inst:guide?{}:{[id]:true},drums:id==='drums',melodyGuide:guide,
        soloInst:'none',adlib:false,instrumentalSolo:false};
      const sc=config.session?{...S.sc,sections:config.session.sections}:taggedScore4(S.sc,$('o4lyr').value);
      const ref=S.savedReference?.enabled?S.savedReference:null;
      let part;
      // Some styles have no written part for the requested instrument.
      for(const style of new Set([single.style,'ballad','folkrock','rockballad','jazz','trot','poprock'])){
        const candidate=Synth.arrange(sc,{...single,style},ref);
        if(S.mixArrangement===S.A&&S.mix&&!guide)applyMix4(candidate,S.mix,S.sc,single,$('mixFollow')?.checked!==false);
        part=partKeys4(candidate).get(key);
        if(part)break;
      }
      if(!part)throw Error('이 악기로 연주할 음표가 없습니다.');
      return part;
    }
    async function changePart(control){
      const S=state.t4,bank=S?.bank;
      if(!bank||S.A!==bank.A||!S.acc){if(!rendering)invalidate();return;}
      const guide=control.id==='o4mel',id=guide?($('o4melinst').dataset.last||'flute'):
        control.id==='o4drum'?'drums':control.dataset.inst;
      const key=guide?'guide:'+id:id,enabled=control.checked;
      if(guide){
        for(const k of bank.versions.keys())if(k.startsWith('guide:')&&k!==key)bank.versions.set(k,bank.versions.get(k)+1);
      }
      const label=guide?'멜로디':id==='drums'?'드럼':Synth.INSTR[id]?.label||id;
      const current=()=>state.t4===S&&S.A===bank.A&&S.bank===bank;
      const version=(bank.versions.get(key)||0)+1;
      bank.versions.set(key,version);
      const status=$('arrNote');
      try{
        let part=bank.parts.get(key);
        if(enabled&&!part){
          status.textContent=label+' 소리 준비 중 · 다른 악기는 계속 연주됩니다.';
          const config={...S.opts,melodyInst:guide?id:S.opts.melodyInst,vol:{...S.opts.vol,[id]:opts4().vol[id]??1}};
          if(!bank.pending.has(key)){
            const item=buildPart(S,key,config);
            item.on=false;
            const job=renderPart4(S.A,config,item,()=>{}).then(buf=>{
              item.buf=buf;bank.parts.set(key,item);return item;
            }).finally(()=>bank.pending.delete(key));
            bank.pending.set(key,job);
            for(const button of exportButtons)$(button).disabled=true;
            job.then(()=>{},()=>{}).then(()=>{if(current()&&!bank.pending.size)enableExports(S);});
          }
          part=await bank.pending.get(key);
          if(!current()||bank.versions.get(key)!==version)return;
          S.opts.vol[id]=config.vol[id];
        }
        if(guide){
          for(const [k,other] of bank.parts)if(k.startsWith('guide:')&&k!==key&&other.on){
            other.on=false;addPart4(S.acc,other.buf,-bank.trim);
            if(player4?.bank===bank)player4.switchPart(k);
          }
          S.opts.melodyGuide=enabled;S.opts.melodyInst=id;
        }
        else if(id==='drums')S.opts.drums=enabled;
        else (S.opts.inst ||= {})[id]=enabled;
        if(part&&enabled!==part.on){
          part.on=enabled;
          if(player4?.bank===bank)player4.switchPart(key);
          addPart4(S.acc,part.buf,enabled?bank.trim:-bank.trim);
          publishParts(S,bank);
        }
        if(player4?.btn?.id==='b4MixPlay'){
          status.textContent='믹스·마스터 재생에는 다음 재생부터 적용됩니다. 실시간 변경은 편곡 듣기에서 가능합니다.';
          return;
        }
        status.textContent=label+(enabled?' 연주 켬':' 연주 끔');
      }catch(e){
        if(!current()||bank.versions.get(key)!==version)return;
        control.checked=!!bank.parts.get(key)?.on;syncMelody4();syncRef4();
        status.textContent=label+' 변경 실패 · '+e.message;
      }
    }
    $('refParts').onSource=async(k,control)=>{
      const S=state.t4,A=S?.A,bank=S?.bank,ref=S?.reference;
      if(!A||!bank||!ref||!S.savedReference?.enabled)return;
      const id=ref.routes[k],part=bank.parts.get(id),info=$('arrNote');
      const trial={...A,stemAudio:{}};
      attachPerformance4(trial,ref,S.opts,S.savedReference,true);
      const files=trial.stemAudio[id];
      const rollback=()=>{control.value=A.stemAudio?.[id]?'audio':'virtual';ref.virtual[k]=control.value==='virtual';};
      if(control.value==='audio'&&!files){
        rollback();info.textContent='원음은 원키·원래 빠르기에서 코드 보정과 같은 악기의 솔로를 끄면 사용할 수 있습니다.';return;
      }
      if(bank.pending.size||exportingCubase||rendering||S.edited){
        rollback();info.textContent='현재 작업을 마친 뒤 다시 선택하세요.';return;
      }
      const commit=()=>{if(files)(A.stemAudio??={})[id]=files;else if(A.stemAudio)delete A.stemAudio[id];};
      if(!part){commit();return;}
      control.disabled=true;
      info.textContent='선택한 악기의 소리를 준비합니다…';
      const job=renderPart4(trial,S.opts,part,()=>{});
      bank.pending.set('source:'+id,job);enableExports(S);
      try{
        const buf=await job;
        if(state.t4!==S||S.bank!==bank||S.A!==A||S.reference!==ref)return;
        if(part.on)addPart4(S.acc,part.buf,-bank.trim);
        part.buf=buf;commit();
        if(part.on)addPart4(S.acc,buf,bank.trim);
        if(player4?.bank===bank)player4.switchPart(id,false,true);
        else if(player4?.btn?.id==='b4MixPlay'){player4.stop();player4=null;}
        publishParts(S,bank);vocalControls4(A);
        info.textContent=refChoices4[k][0]+' · '+(files?'스템 원음':'가상악기')+' 적용';
      }catch(e){rollback();info.textContent='악기 교체 실패 · '+e.message;}
      finally{bank.pending.delete('source:'+id);control.disabled=false;enableExports(state.t4);}
    };
    $('o4inst').onchange=event=>{
      syncMelody4();syncRef4();
      const c=event?.target;
      if(c?.type==='checkbox')changePart(c);
      else invalidate();
    };
      function linkVoice(S,voice){
      const A=S.A;
      if(!A)return;
      A.previewVocal=voice;
      $('refVocal').checked=true;
      if($('voicePick4'))$('voicePick4').hidden=true;
      vocalControls4(A);
      const mismatch=S.opts?.transpose || Math.abs(voice.duration-S.sc.lengthQ*A.spq)>.12;
      $('refPlayInfo').textContent=mismatch?'원음 그대로 재생합니다. 편곡과 키 또는 길이가 달라 싱크가 어긋날 수 있습니다.':'원곡 보컬 연결 완료 · 편곡 듣기를 눌러 주세요.';
      if(player4?.btn?.id==='b4accplay'||player4?.btn?.id==='b4MixPlay')player4.joinVoice?.();
    }
    function voiceBuffer(ch){
      const v=new AudioBuffer({length:ch[0].length,numberOfChannels:ch.length,sampleRate:44100});
      ch.forEach((x,i)=>v.copyToChannel(x,i));return v;
    }
    if($('refUse')){
      if(!$('scoreMode'))$('refUse').onchange=()=>{syncRef4(true);invalidate();};
      $('refChord').onchange=invalidate;
      if($('refSound'))$('refSound').onchange=invalidate;
    if($('voiceFile4'))$('voiceFile4').onchange=async()=>{
      const S=state.t4,file=$('voiceFile4').files[0],solo=$('voiceKind4').value==='solo';
      if(!file||!S?.A||S.voiceBusy)return;
      const A=S.A,active=()=>S===state.t4&&S.A===A;
      const info=$('refPlayInfo');
      S.voiceBusy=true;vocalControls4(A);$('voiceFile4').disabled=true;
      try{
        info.textContent='음원 읽는 중…';
        const buf=await DSP.decodeFile(file,44100);
        if(!active())return;
        const voice=solo?buf:voiceBuffer((await separateFor('Voice4',buf,(l,f)=>{
          if(active())info.textContent=l+' '+Math.round((f||0)*100)+'%';
        })).vocal);
        if(active()){S.manualVoice=voice;linkVoice(S,voice);}
      }catch(e){if(active()){info.textContent='보컬 연결 실패 · '+e.message;$('refVocal').checked=false;}}
      finally{
        S.voiceBusy=false;$('voiceFile4').value='';$('voiceFile4').disabled=false;
        if(state.t4===S)$('refVocal').disabled=false;
      }
    };
    if($('refVocal')){
        $('refVocalVol').oninput=()=>player4?.setVocal?.();
      $('refVocal').onchange=()=>{
        const S=state.t4,p=$('mixMode')?.checked&&S?.mix;
        if(p){
          p.wantVoice=$('refVocal').checked;
          if(p.wantVoice&&!p.voice){$('mixVoice').click();return;}
          if(p.wantVoice&&!S.A){$('mixFit').scrollIntoView({block:'center'});return;}
        }
        if(!S?.A?.previewVocal && $('voicePick4')){
          if(!$('refVocal').checked){$('voicePick4').hidden=true;vocalControls4(S?.A);return;}
          if(!S?.A){$('refVocal').checked=false;$('refPlayInfo').textContent='먼저 반주를 만들어 주세요.';return;}
          const ready=p?.voice||S.reference?.vocals||S.manualVoice||(S.scoreVocal&&voiceBuffer(S.scoreVocal));
          if(ready){linkVoice(S,ready);return;}
          $('voicePick4').hidden=false;$('refPlayInfo').textContent='아래에서 원곡 또는 분리된 보컬 파일을 선택하세요.';
          return;
        }
        player4?.setVocal?.();
      };
      }
    }
    $('o4melinst').onchange=()=>{
      $('o4mel').checked=$('o4melinst').value!=='none';
      syncMelody4();changePart($('o4mel'));
    };
    for(const id of ['o4solo','o4adlib','o4introSolo','o4synth'])$(id).onchange=invalidate;
    $('o4synth').onchange=()=>{$('samplePanel4').hidden=$('o4synth').value!=='local';invalidate();};
    $('sampleFiles4').onchange=async function(){
      if(!this.files.length)return;
      const info=$('sampleInfo4');this.disabled=true;info.textContent='샘플 준비 중…';
      try{info.textContent='적용 · '+await Synth.installSamples([...this.files]);invalidate();}
      catch(e){info.textContent='교체 실패 · '+e.message;}
      finally{this.disabled=false;this.value='';}
    };
    function restoreOpts(o) {
      sel.value=o.style;styleChanged();
      $('o4k').value=o.transpose;$('v4k').textContent=o.transpose===0?'원키':(o.transpose>0?'+':'')+o.transpose;
      setTempoRange4(o.tempoPct);$('v4t').textContent=Math.round(o.tempoPct);$('v4bpm').textContent=Math.round(state.t4.sc.bpm*o.tempoPct/100);
      $('o4melinst').value=o.melodyInst;$('o4solo').value=o.soloInst;$('o4synth').value=o.synthMode;$('samplePanel4').hidden=o.synthMode!=='local';
      $('o4adlib').checked=o.adlib;$('o4introSolo').checked=o.instrumentalSolo;$('o4drum').checked=o.drums;$('o4mel').checked=o.melodyGuide;syncMelody4();
      document.querySelectorAll('#o4inst [data-inst]').forEach(c=>c.checked=!!o.inst[c.dataset.inst]);
      document.querySelectorAll('#o4inst [data-vol]').forEach(r=>r.value=(o.vol[r.dataset.vol]??1)*100);
      $('o4drumv').value=(o.vol.drums??1)*100;$('o4melv').value=(o.vol[o.melodyInst]??1)*100;
    }
    function resetMixVoice(){
      if(sepOwner==='4')Sep.cancel();
      $('mixVoice').disabled=true;$('mixFit').hidden=true;$('mixVoiceInfo').textContent='';
      $('mixVoice').textContent='원곡 보컬 듣기 준비';
    }
    function monitorMix(S){
      const p=S.mix,A=S.A;
      if(!p?.voice||!$('mixMode').checked)return;
      const linked=A && S.mixArrangement===A;
      const aligned=linked && !S.opts.transpose && Math.abs(S.sc.lengthQ*A.spq-p.voice.duration)<.12;
      const status=$('mixVoiceInfo');
      $('mixFit').hidden=!!aligned;
      if(linked&&!aligned&&p.wantVoice){
        linkVoice(S,p.voice);status.textContent='원곡 보컬 연결됨 · 길이나 키가 다르면 아래 맞춤 버튼을 사용하세요.';return;
      }
      if(aligned){
        A.previewVocal=p.voice;
        vocalControls4(A);
        status.textContent='보컬 준비 완료 · 편곡 듣기에서 보컬을 켜거나 끌 수 있습니다. 재생 중이었다면 다시 시작하세요.';
      }else{
        status.textContent='보컬 준비 완료 · 원키와 원곡 길이에 맞춰 반주를 만들면 함께 들을 수 있습니다.';
      }
    }
    if($('mixVoice')){
      $('mixVoice').onclick=async()=>{
        const S=state.t4,p=S?.mix,status=$('mixVoiceInfo');
        if(!p||p.busy)return;
        if(p.voice){
          playBuf(p.voice,$('mixVoice'),'보컬만 듣기');
          return;
        }
        if($('mixFile').files[0]!==p.file){status.textContent='선택한 파일의 스타일을 먼저 분석하세요.';return;}
        const active=()=>state.t4===S&&S.mix===p&&$('mixMode').checked;
        p.busy=true;$('mixVoice').disabled=true;vocalControls4(S.A);
        try{
          status.textContent='보컬 추출 준비 중…';
          const buf=await DSP.decodeFile(p.file,44100);
          if(!active())return;
          const {vocal}=await separateFor('4',buf,(label,f)=>{
            if(active())status.textContent=label+(Number.isFinite(f)?' '+Math.round(100*f)+'%':'');
          });
          if(!active())return;
          const voice=new AudioBuffer({length:vocal[0].length,numberOfChannels:2,sampleRate:44100});
          vocal.forEach((ch,i)=>voice.copyToChannel(ch,i));
          p.voice=voice;p.wantVoice=true;$('refVocal').checked=true;
          $('mixVoice').textContent='보컬만 듣기';monitorMix(S);
          if(S.A?.previewVocal===voice)player4?.joinVoice?.();
        }catch(e){if(active())status.textContent='보컬 추출 중단 · '+e.message+' · 보컬 없이 편곡할 수 있습니다.';}
        finally{
          p.busy=false;if(!p.voice)p.wantVoice=false;
          if(active()){$('mixVoice').disabled=false;vocalControls4(S.A);}
        }
      };
      $('mixFit').onclick=()=>{
        const S=state.t4,p=S?.mix;
        if(!p?.voice||!$('mixMode').checked)return;
        if(rendering||!$('b4stop').disabled){$('mixVoiceInfo').textContent='현재 작업이 끝나면 다시 눌러 주세요.';return;}
        const pct=sourceTempo4(S.sc,p.voice);
        if(!pct){$('mixVoiceInfo').textContent='악보와 원곡 길이를 확인해 주세요.';return;}
        $('o4k').value=0;$('o4k').oninput();setTempoRange4(pct);$('o4t').oninput();
        $('b4acc').click();
      };
    }
    async function analyzeMix(){
      const S=state.t4,file=$('mixFile').files[0],status=$('mixStatus');
      if(rendering||!$('b4stop').disabled){status.textContent='재생 또는 편곡이 끝난 뒤 다시 분석하세요.';return;}
      if(!S||!file){status.textContent='원곡 파일을 선택하세요.';return;}
      const id=S.mixJob={};
      const active=()=>state.t4===S&&S.mixJob===id&&$('mixMode').checked;
      if($('mixVoice'))resetMixVoice();
      S.mix=null;$('mixRun').disabled=true;invalidate();
      try{
        status.textContent='원곡 읽는 중…';
        const buf=await DSP.decodeFile(file);
        if(!active())return;
        if(buf.duration<4||buf.duration>600)throw Error('4초 이상 10분 이하 음원을 선택하세요.');
        const x=await DSP.resampleMono(buf,22050);
        if(!active())return;
        const H=await DSP.analyzeHarmony(x,22050,(label,f)=>{
          if(!active())throw Error('중단');
          status.textContent=label+' '+Math.round(100*f)+'%';
        });
        if(!active())return;
        const p=mixProfile4(x,H,S.sc);
        sel.value=p.style;styleChanged();
        $('o4drum').checked=p.drums;
        document.querySelectorAll('#o4inst [data-inst]').forEach(c=>{if(c.dataset.inst==='bass')c.checked=p.bass;});
        setTempoRange4(p.bpm*100/S.sc.bpm);$('o4t').oninput();
        const names=Object.entries(opts4().inst).filter(([,yes])=>yes).map(([k])=>Synth.INSTR[k].label);
        if(p.drums)names.push('드럼');
        p.file=file;S.mix=p;
        if($('mixVoice')){$('mixVoice').textContent='원곡 보컬 듣기 준비';$('mixVoice').disabled=false;vocalControls4(S.A);}
        status.textContent=Synth.STYLES[p.style].label+' · 약 '+Math.round(p.bpm)+' BPM · 추천 '+names.join(', ')+' · 편곡을 생성해 주세요.';
      }catch(e){if(active())status.textContent='분석 실패 · '+e.message;}
      finally{if(active()){$('mixRun').disabled=false;S.mixJob=null;}}
    }
    if($('mixMode')){
      $('mixMode').onchange=switchMode;
      if($('mixFollow'))$('mixFollow').onchange=invalidate;
      $('mixRun').onclick=analyzeMix;
      $('mixFile').onchange=()=>{
        const file=$('mixFile').files[0];
        originalPlayer4(file);
        if(file)analyzeMix();
        else{const S=state.t4;S.mixJob=null;S.mix=null;resetMixVoice();invalidate();$('mixStatus').textContent='';$('mixRun').disabled=false;}
      };
      if($('mixOriginal'))$('mixOriginal').onplay=()=>{if(player4){player4.stop();player4=null;}};
    }
    function updateModeUI(){
      const mix=$('mixMode')?.checked;
      if($('mixPanel'))$('mixPanel').hidden=!mix;
      if($('mixVoice')){
        const p=state.t4?.mix;
        if(!mix){$('mixOriginal')?.pause();resetMixVoice();$('refVocal').checked=true;}
        else{
          $('mixVoice').disabled=!p||!!p.busy;
          $('mixVoice').textContent=p?.voice?'보컬만 듣기':'원곡 보컬 듣기 준비';
          if(p?.voice){$('mixFit').hidden=false;$('mixVoiceInfo').textContent='보컬 준비 완료 · 원곡 길이에 맞춰 편곡할 수 있습니다.';}
        }
      }
      if(state.t4)state.t4.mode=mix?'mixMode':$('refUse').checked?'refUse':'scoreMode';
      const original=$('refUse').checked;
$('sourcePanel').hidden=false;
$('sessionPanel4').hidden=original;
      (original?$('sourcePanel').querySelector('.ref-layout'):$('sessionPanel4')).append($('words4'));
      $('sourcePanel').open=original;
      $('scorePresets').hidden=original;
      $('refParts').hidden=!original||!state.t4?.reference;
$('arrNote').textContent=original?'원음과 가상악기를 악기별로 선택하세요. 악보와 전주·반복 순서를 맞춰 주세요.':'악보 코드와 스타일로 새 연주를 만듭니다. 스템을 분석했다면 악기 배정을 이어받습니다.';
    }
    function switchMode(){
      const S=state.t4;
      if(!S)return;
      const original=$('refUse').checked;
      if(rendering||!$('b4stop').disabled){
        $(S.mode||'scoreMode').checked=true;
        $('arrNote').textContent='현재 작업이 끝난 뒤 편곡 방식을 바꿔 주세요.';
        return;
      }
      if(!original&&refJob4){
        refJob4.abort();refJob4=null;
        $('refStop').disabled=true;$('refRun').disabled=false;
        $('refStatus').textContent='분석 중단됨';
      }
      const current=opts4();
      const mode=$('mixMode')?.checked?'mixMode':original?'refUse':'scoreMode';
      const setups=S.modeSettings ||= {};
      setups[S.mode||'scoreMode']=current;
      if(S.mixJob&&!S.mix){S.mixJob=null;$('mixStatus').textContent='분석 중단됨';$('mixRun').disabled=false;}
      const previous=setups[mode];
      if(previous)restoreOpts(previous);
      else if(original&&S.reference){
        const pct=sourceTempo4(S.sc,S.reference)??100;
        restoreOpts({...current,tempoPct:pct,transpose:0,adlib:false,instrumentalSolo:false,
          melodyGuide:false,soloInst:'none',inst:{},drums:false});
        for(const k of Object.keys(S.reference.routes))$('refInclude_'+k).checked=true;
        syncRef4(true);
      }else if(!original){
        restoreOpts({...current,tempoPct:100,transpose:0,soloInst:'none',melodyGuide:false,instrumentalSolo:false});
if(!S.reference)styleChanged();
      }
      updateModeUI();syncRef4();
      state.t4.scoreCtl?.setKeyTempo(+$('o4k').value,+$('o4t').value,0);
      invalidate();
    }
    function simpleBand(id){
      if(!state.t4||$('refUse').checked)return;
      if(id)sel.value=id==='piano'?'ballad':'folkrock';
      styleChanged();
      if(id){
        document.querySelectorAll('#o4inst [data-inst]').forEach(c=>c.checked=c.dataset.inst===id);
        $('o4drum').checked=false;
      }
      $('o4adlib').checked=$('o4introSolo').checked=$('o4mel').checked=false;syncMelody4();
      $('o4solo').value='none';
      $('arrNote').textContent=(id?Synth.INSTR[id].label+' 한 악기만 선택했습니다.':'스타일 기본 악기를 선택했습니다.')+' 반주 만들기를 누르면 적용됩니다.';
      invalidate();
    }
    if($('scoreMode')){
      $('scoreMode').onchange=$('refUse').onchange=switchMode;
      $('onlyGuitar').onclick=()=>simpleBand('guitar');
      $('onlyPiano').onclick=()=>simpleBand('piano');
      $('styleBand').onclick=()=>simpleBand(null);
    }
    $('b4cubaseZip').onclick=async()=>{
      const S=state.t4,A=S?.A;
      if(exportingCubase||!A)return;
      exportingCubase=true;enableExports(S);
      try{
        const data=StudioTracks.serialize({title:S.title,lyrics:$('o4lyr').value,score:S.opts.session?{...S.sc,sections:S.opts.session.sections}:S.sc,arrangement:A,options:S.opts,mixer:t4Mixer.snapshot()});
        const check=()=>{if(state.t4!==S||S.A!==A)throw new Error('반주가 바뀌었어요. ZIP을 다시 저장해 주세요.');};
        const blob=await StudioTracks.cubasePackage(data,async id=>{check();const buf=await t4Mixer.dryStem(S,A,id);check();return buf;},(id,f)=>prog('p4',id==='zip'?'ZIP 파일 묶는 중':'Cubase Dry WAV · '+id,Math.min(.95,f)));
        check();saveFile(blob,safeName(S.title)+'_Cubase.zip','fb4');
        progDone('p4','Cubase 전달 ZIP 준비 완료 · '+(blob.size/1048576).toFixed(1)+' MB');
      }catch(e){showError('p4',e);}finally{exportingCubase=false;enableExports(state.t4);}
    };
    $('b4projectSave').onclick=()=>{
      const S=state.t4;
      try{
        if(!S?.A)throw new Error('먼저 반주를 만들어 주세요.');
        const data=StudioTracks.serialize({title:S.title,lyrics:$('o4lyr').value,score:S.sc,arrangement:S.A,options:S.opts,reference:S.savedReference,mixer:t4Mixer.snapshot()});
        saveFile(new Blob([data],{type:'application/json'}),safeName(S.title)+'.mgproject.json','fb4',{text:data});
        progDone('p4','프로젝트 저장 완료 — 악보·편곡·편집·믹서 설정 포함. 녹음 파일은 별도 저장하세요.');
      }catch(e){showError('p4',e);}
    };
    async function openProject4(p){
      if(rendering||!$('b4stop').disabled)throw new Error('현재 작업이 끝난 뒤 프로젝트를 불러와 주세요.');
      setScore4(p.score,p.title);const S=state.t4;
      restoreOpts(p.options);$('sessionText4').value=p.options.sessionPrompt||'';$('sessionGuide4').checked=p.options.melodyGuide;S.opts=p.options;S.A=p.arrangement;S.edited=true;
      $('o4lyr').value=p.lyrics;lyrUpdate();
      if(p.reference){
        S.savedReference=p.reference;
        S.reference={...p.reference};
        $('refUse').disabled=false;
        $('refUse').checked=p.reference.enabled;
        $('refChord').checked=p.reference.followChords;
        showRef4(S.reference,true);
        if($('scoreMode'))updateModeUI();
        $('refStatus').textContent='저장된 스템 분석을 복원했습니다. 음원 없이 악기를 변경할 수 있습니다.';
        const panel=$('o4inst').closest('details');
        if(panel)panel.open=true;
      }
      t4Mixer.reset(StudioTracks.trackIds(S.A));t4Mixer.restore(p.mixer);enableExports(S);
      await renderCurrent(S);
    }
    $('f4project').onchange=async()=>{
      const input=$('f4project'),file=input.files[0];if(!file)return;input.value='';
      try{
        if(file.size>20000000)throw new Error('프로젝트 파일이 너무 커요.');
        await openProject4(StudioTracks.parse(await file.text()));
      }catch(e){$('s4').textContent='프로젝트 불러오기 실패: '+e.message;showError('p4',e);}
    };
    // Autosave copies remain local and are never automatically deleted or opened.
    const enabled=$('o4autosave'),autoStatus=$('auto4status'),draftList=$('auto4list');
    let autoTimer=null,autoQueue=Promise.resolve(),lastId='',lastText='',refreshN=0,saveRev=0;
    try{enabled.checked=localStorage.getItem('mg-autosave4')!=='off';}catch{}
    function recoveryButtons(){const id=draftList.value;$('b4recover').disabled=!id;$('b4forget').disabled=!id||id===state.t4?.draftId;}
    async function refreshRecovery(){
      const seq=++refreshN,previous=draftList.value;
      try{
        const records=await StudioRecovery.list();if(seq!==refreshN)return;
        draftList.replaceChildren(new Option(records.length?'보관본 선택':'보관된 프로젝트 없음',''));
        for(const r of records)draftList.add(new Option(r.title+' · '+new Date(r.updated).toLocaleString('ko-KR'),r.id));
        if(records.some(r=>r.id===previous))draftList.value=previous;
        recoveryButtons();
      }catch(e){if(seq===refreshN)autoStatus.textContent='자동저장 공간 확인 실패: '+e.message;}
    }
    function draftId(){return typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
    flushAutosave4=()=>{
      clearTimeout(autoTimer);const S=state.t4;if(!enabled.checked||!S?.A)return autoQueue;
      let data;
      try{data=StudioTracks.serialize({title:S.title,lyrics:$('o4lyr').value,score:S.sc,arrangement:S.A,options:S.opts,reference:S.savedReference,mixer:t4Mixer.snapshot()});}
      catch(e){autoStatus.textContent='자동저장할 수 없어요. 수동 프로젝트 저장을 확인하세요: '+e.message;return autoQueue;}
      const id=S.draftId||(S.draftId=draftId()),rev=saveRev;
      autoQueue=autoQueue.then(async()=>{
        if(lastId===id&&lastText===data){if(state.t4===S&&enabled.checked&&saveRev===rev)autoStatus.textContent='자동저장 완료';return;}
        try{
          await StudioRecovery.save(id,data);lastId=id;lastText=data;
          if(state.t4===S&&enabled.checked&&saveRev===rev)autoStatus.textContent='자동저장 완료 · '+new Date().toLocaleTimeString('ko-KR');
          await refreshRecovery();
        }catch(e){if(state.t4===S&&enabled.checked&&saveRev===rev)autoStatus.textContent='자동저장 실패 (기존 보관본 유지): '+e.message;}
      });
      return autoQueue;
    };
    requestAutosave4=()=>{
      clearTimeout(autoTimer);
      if(!enabled.checked||!state.t4?.A)return;
      saveRev++;autoStatus.textContent='자동저장 대기 중…';
      autoTimer=setTimeout(flushAutosave4,550);
    };
    enabled.onchange=()=>{
      try{localStorage.setItem('mg-autosave4',enabled.checked?'on':'off');}catch{}
      if(enabled.checked)requestAutosave4();else{clearTimeout(autoTimer);autoStatus.textContent='자동저장 꺼짐 (보관본 유지)';}
    };
    draftList.onchange=recoveryButtons;
    $('b4recover').onclick=async()=>{
      const id=draftList.value;if(!id)return;
      if(rendering||!$('b4stop').disabled){autoStatus.textContent='현재 작업이 끝난 뒤 복구해 주세요.';return;}
      if(state.t4?.A&&!window.confirm('현재 화면을 보관본으로 바꿀까요? 녹음 오디오는 자동저장되지 않습니다.'))return;
      try{await flushAutosave4();await openProject4(StudioTracks.parse(await StudioRecovery.read(id)));autoStatus.textContent='보관본 복구 완료 · 원래 보관본 유지';}
      catch(e){autoStatus.textContent='복구 실패: '+e.message;}
      recoveryButtons();
    };
    $('b4forget').onclick=async()=>{
      const id=draftList.value;
      if(!id||id===state.t4?.draftId||!window.confirm('선택한 브라우저 보관본만 삭제할까요? 저장한 프로젝트 파일에는 영향이 없습니다.'))return;
      try{await StudioRecovery.remove(id);await refreshRecovery();autoStatus.textContent='보관본 삭제 완료';}catch(e){autoStatus.textContent='보관본 삭제 실패: '+e.message;}
    };
    window.addEventListener('pagehide',()=>{flushAutosave4();});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushAutosave4();});
    if(!enabled.checked)autoStatus.textContent='자동저장 꺼짐 (보관본 유지)';
    refreshRecovery();
    dropInit('d4', 'f4', 'f4n', async f => { try { $('f4').value=''; const imported=await readScoreFile(f,true); if(!imported){$('f4n').textContent=state.t4?.title||'';return;} setScore4(imported, f.name.replace(/\.[^.]+$/, '')); } catch (e) { $('s4').innerHTML = `<div class="note bad">악보를 읽지 못했어요: ${esc4(e.message)}</div>`; T.results.error4 = e.message; } });
    $('b4from1').onclick = loadScoreFrom1;
    let lyrT = null; $('o4lyr').addEventListener('input', () => { clearTimeout(lyrT); lyrT = setTimeout(lyrChanged, 250); });
if($('refAudio'))bindReference4(()=>{updateModeUI();invalidate();});
    $('b4lyrReset').onclick = () => { const S = state.t4; if (!S) return; $('o4lyr').value = S.lyrFromScore || ''; lyrChanged(); };
    $('b4lyrClear').onclick = () => { $('o4lyr').value = ''; lyrChanged(); };
    $('lyrMap').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) lyrClick(+b.dataset.i); });
    async function renderCurrent(S) {
      if(rendering||!S?.A)return;
      const A=S.A,opts=S.opts,t0=performance.now();
      $('o4inst').inert=true;$('o4melinst').disabled=true;
      rendering=true;$('b4acc').disabled=true;$('f4project').disabled=true;
      for(const id of exportButtons)$(id).disabled=true;
      $('b4accplay').disabled=true;$('b4rec').disabled=true;$('b4mix').disabled=true;$('b4guide').disabled=true;
      try {
        S.bank=null;
        const bank=await prepareParts4(S,A,opts);
        const clicks=await Synth.clickBuffer(A);
        if(state.t4!==S||S.A!==A)return;
        const preview=bank.sum,engine='parts';
        Synth.checkPlayback?.(preview,A,opts);
        S.bank=Object.assign(bank,{pending:new Map(),versions:new Map(),settings:new Map()});
        for(const [id,t] of t4Mixer.state.tracks){
          const rows=[...bank.parts.values()].filter(x=>x.id===id);
          if(rows.length===1)t.buf=rows[0].buf;
        }
        $('arrNote').textContent='편곡 듣기 중 악기를 체크하거나 해제하면 해당 파트만 바뀝니다.';
        S.acc=preview;S.clicks=clicks;S.accEngine=engine;
        S.scoreCtl?.setKeyTempo(opts.transpose,opts.tempoPct,A.countIn);
        const secs=((performance.now()-t0)/1000).toFixed(1);
        progDone('p4',`반주 완료 — ${fmtT(S.acc.duration)} 길이 · ${fmtDur(secs)} 걸림 (첫 마디는 카운트인 자리)`);
        $('b4accplay').disabled=false;$('b4guide').disabled=false;$('b4rec').disabled=!micOK;$('b4mix').disabled=!(S.guide||S.take);
        T.results.accomp={engine,secs:+secs,dur:S.acc.duration,events:A.ev.length,drums:A.drum.length,style:opts.style,transpose:opts.transpose,tempoPct:opts.tempoPct};
      }catch(e){if(state.t4===S&&S.A===A){log('t4 acc error',e.stack||e.message);showError('p4',e);T.results.error4=e.message;}}
      finally{$('o4inst').inert=false;$('o4melinst').disabled=false;rendering=false;$('b4acc').disabled=false;$('f4project').disabled=false;enableExports(state.t4);}
    }
    $('sessionExample4').onclick=()=>{$('sessionText4').value=$('sessionText4').placeholder;$('sessionText4').focus();};
    $('sessionRun4').onclick=()=>{
      if(!$('sessionText4').value.trim()){$('sessionInfo4').textContent='원하는 장르와 악기를 입력하세요.';return;}
      if($('b4acc').disabled||!$('b4stop').disabled){$('sessionInfo4').textContent='재생이나 진행 중인 작업이 끝난 뒤 다시 눌러 주세요.';return;}
      if(state.t4)state.t4.planKey=null;
      $('b4acc').click();
    };
    $('b4acc').onclick=async()=>{
      if($('mixMode')?.checked && state.t4?.mix && $('mixFile').files[0]!==state.t4.mix.file){
        $('mixStatus').textContent='선택한 파일의 스타일을 다시 분석해 주세요.';return;
      }
      if($('mixMode')?.checked&&!state.t4?.mix){
        if(!$('mixFile').files.length)$('mixStatus').textContent='먼저 원곡 파일을 선택하세요.';
        $('mixPanel').scrollIntoView({block:'center'});return;
      }
      if($('scoreMode')&&$('refUse').checked&&!state.t4?.reference&&!refJob4){
        $('sourcePanel').open=true;
$('refStatus').textContent='악기 스템을 선택하고 분석하세요. 악보만 쓸 때는 새 스타일을 선택하세요.';
        $('refAudio').focus();return;
      }
      if(refJob4){
        const group=$('refRun').closest('details');
        if(group)group.open=true;
        $('refStatus').scrollIntoView({block:'center'});
        return;
      }
      const S=state.t4;if(!S?.sc||rendering||S.bank?.pending.size||!$('b4stop').disabled)return;
      try{
        if(S.edited&&!window.confirm('자동 반주를 새로 만들면 현재 트랙 편집이 사라집니다. 계속할까요?'))return;
        if(player4){player4.stop();player4=null;}
        let sc=taggedScore4(S.sc,$('o4lyr').value);
        const prompt=$('scoreMode').checked?$('sessionText4').value.trim():'';
        if(prompt){
          const key=JSON.stringify([prompt,$('o4lyr').value,$('sessionGuide4').checked]);
          if(S.planKey!==key){
            const plan=sessionPlan4(sc,prompt,$('o4style').value);
            const info=$('sessionInfo4');
            info.textContent='구간별 악기와 연주 강약을 정하고 있습니다…';
            $('r4').inert=true;
            let ai;
            try{ai=await directSession4(plan,sc);}finally{$('r4').inert=false;}
            if(state.t4!==S||!$('scoreMode').checked)return;
            const band=new Set(plan.sections.flatMap(r=>r.ids));
            $('o4style').value=plan.style;styleChanged();
            document.querySelectorAll('#o4inst [data-inst]').forEach(c=>c.checked=band.has(c.dataset.inst));
            $('o4drum').checked=band.has('drums');
            $('o4adlib').checked=plan.fills;$('o4introSolo').checked=plan.solo&&band.has('eguitar');
            $('o4solo').value='none';$('o4mel').checked=$('sessionGuide4').checked;syncMelody4();
            const names={intro:'전주',verse:'1절','Verse 2':'2절',chorus:'후렴','Final Chorus':'마지막 후렴',outro:'엔딩',interlude:'간주',bridge:'브리지','Pre-Chorus':'프리코러스'};
            info.textContent=(ai?'브라우저 AI':'키워드 편곡')+' · '+Synth.STYLES[plan.style].label+' · '+({off:'필인 끔',light:'절제된 리듬',natural:'자연스러운 리듬',bold:'강한 리듬'})[plan.rhythm]+(plan.inferred?' · 구간 추정':' · 구간 태그')+'\n'+plan.sections.map(r=>(r.bar+1)+'마디 '+names[r.label]+' · '+(r.ids.map(k=>k==='piano'&&r.keys?(r.keys==='arp'?'피아노 아르페지오':'피아노 코드'):k==='guitar'&&r.acoustic?(r.acoustic==='pick'?'통기타 핑거스타일':'통기타 스트로크'):Synth.INSTR[k]?.label||'드럼').join(', ')||'쉼')).join('\n');
            S.planKey=key;S.session=plan;
          }
          sc={...sc,sections:S.session.sections};
        }else if($('scoreMode').checked){S.planKey=null;S.session=null;$('sessionInfo4').textContent='';}
        const nextOpts=opts4();
        if(prompt){nextOpts.session=S.session;nextOpts.sessionPrompt=prompt;}
        const saved=S.reference&&!$('mixMode')?.checked?{duration:S.reference.duration,tracks:S.reference.tracks,routes:{...S.reference.routes},
          enabled:$('refUse').checked,followChords:$('refChord').checked}:null;
        if(saved?.enabled){
          const exact=sourceTempo4(S.sc,saved);
          if(exact&&Math.round(exact)===nextOpts.tempoPct)nextOpts.tempoPct=exact;
        }
        if($('mixMode')?.checked && S.mix?.voice && !nextOpts.transpose){
          const pct=sourceTempo4(S.sc,S.mix.voice);
          if(pct&&Math.round(pct)===nextOpts.tempoPct)nextOpts.tempoPct=pct;
        }
        const next=Synth.arrange(sc,nextOpts,saved?.enabled?saved:null);
        if($('mixMode')?.checked)applyMix4(next,S.mix,S.sc,nextOpts,$('mixFollow')?.checked!==false);
        attachPerformance4(next,S.reference,nextOpts,saved,$('refSound')?.checked);
        S.opts=nextOpts;S.A=next;S.savedReference=saved;S.acc=null;S.guide=null;S.final=null;S.edited=false;
        $('b4guideplay').disabled=true;$('r4b').style.display='none';$('b4stemFiles').innerHTML='';
        S.mixArrangement=$('mixMode')?.checked?next:null;
        if(S.mixArrangement)monitorMix(S);
        t4Mixer.reset(StudioTracks.trackIds(S.A));
        await renderCurrent(S);
      }catch(e){showError('p4',e);}
    };
    $('b4accplay').onclick = () => playBuf(state.t4.acc, $('b4accplay'), '▶ 편곡 듣기');
    if ($('b4midi')) $('b4midi').onclick = () => {
      const S = state.t4; if (!S || !S.sc || !S.A) return;
      try {
        if (typeof Score.toArrangementMIDI !== 'function') {
          throw new Error('이 버전의 score.js에 악기별 MIDI 내보내기 함수가 없습니다.');
        }
        const bytes = Score.toArrangementMIDI(S.sc, S.A, S.opts || {});
        saveFile(new Blob([bytes], { type: 'audio/midi' }), safeName(S.title) + '_악기별.mid', 'fb4');
        progDone('p4', '악기별 MIDI 파일을 저장했습니다. Cubase에서 트랙을 확인하세요.');
      } catch (e) { showError('p4', e); }
    };
    if ($('b4stems')) $('b4stems').onclick = () => {
      const S = state.t4;
      if (!S || !S.A || !S.A.ev) return;
      const names = { piano: '피아노', epiano: '전자피아노', guitar: '어쿠스틱 기타', eguitar: '일렉기타', strings: '스트링', bass: '베이스', wind: '관악기', flute: '플루트', accordion: '아코디언', percussion: '퍼커션' };
      const tracks = [...new Set(S.A.ev.map(e => e.inst))];
      if (S.A.drum && S.A.drum.length) tracks.push('drums');
      const box = $('b4stemFiles');
      box.innerHTML = '';
      for (const inst of tracks) {
        const label = inst === 'drums' ? '드럼' : (Synth.INSTR[inst]?.label || names[inst] || inst);
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = label + ' WAV 저장';
        btn.onclick = async () => {
          btn.disabled = true;
          const old = btn.textContent;
          const stemLabel = inst === 'drums' ? '드럼' : label;
          try {
            const stemSource = S.A;
            const stemA = { ...stemSource, ev: inst === 'drums' ? [] : S.A.ev.filter(e => e.inst === inst), drum: inst === 'drums' ? S.A.drum : [], clicks: [] };
            const stemOpts = { ...(S.opts || {}), clicksInMix: false };
            prog('p4', stemLabel + ' WAV 렌더링 중', 0);
            const isDry=t4Mixer.state.dryMode;
            const audio = isDry ? await t4Mixer.dryStem(S,stemSource,inst,(msg,f)=>prog('p4',stemLabel+' · '+msg,f)) : await Synth.renderAccompFast(stemA, stemOpts, (msg, f) => prog('p4', stemLabel + ' · ' + msg, f));
            if (state.t4 !== S || S.A !== stemSource) throw new Error('반주가 바뀌었어요. 스템을 다시 저장해 주세요.');
            const trkObj = t4Mixer.getTrack(inst);
            if (trkObj && !isDry) trkObj.buf = audio;
            const blob = Mix.stemWavBlob(audio, stemSource.countIn);
            const suffix = inst === 'drums' ? '(드럼)' : '(' + stemLabel + ')';
            saveFile(blob, safeName(S.title) + suffix + (isDry?'_Dry':'') + '.wav', 'fb4');
            progDone('p4', stemLabel + ' WAV 저장 준비 완료 · ' + (blob.size / 1048576).toFixed(1) + ' MB');
            btn.textContent = label + ' WAV 다시 저장';
          } catch (e) {
            btn.textContent = old;
            showError('p4', e);
          } finally { btn.disabled = false; }
        };
        box.appendChild(btn);
      }
      progDone('p4', '출력할 악기를 선택하세요. 각 버튼을 누르면 해당 악기만 WAV로 렌더링합니다.');
    };
    $('b4guide').onclick = async () => {
      const S = state.t4, t0 = performance.now(); $('b4guide').disabled = true;
      try { lyrUpdate(); S.guide = await Synth.renderGuideVoice(S.sc, S.A, { transpose: S.opts.transpose, voiceType: $('o4vt').value, syllables: S.syllables }, (l, f) => prog('p4', l, f)); progDone('p4', `가이드 보컬 완료 — 모음 가이드(발음은 대략적) · ${S.guide.stats.syl}글자 · ${((performance.now() - t0) / 1000).toFixed(1)}초`); $('b4guideplay').disabled = false; $('b4mix').disabled = false; T.results.guide = { secs: (performance.now() - t0) / 1000, dur: S.guide.duration, stats: S.guide.stats, lyr: T.results.lyr4 }; }
      catch (e) { log('guide error', e.stack || e.message); T.results.error4 = e.message; }
      $('b4guide').disabled = false;
    };
    $('b4guideplay').onclick = () => playBuf(state.t4.guide, $('b4guideplay'), '▶ 가이드 보컬 듣기');
    document.querySelectorAll('input[name=vmode]').forEach(r => r.onchange = () => { const m = document.querySelector('input[name=vmode]:checked').value; $('v4guide').style.display = m === 'guide' ? '' : 'none'; $('v4mic').style.display = m === 'mic' ? '' : 'none'; if (m === 'mic') checkMic(); });
    $('o4lat').oninput = () => { const v = +$('o4lat').value; $('v4lat').textContent = v < 0 ? '자동' : v + ' ms'; };
    const stopSig = { stop: false };
    $('b4rec').onclick = async () => {
      const S = state.t4; stopSig.stop = false; $('b4rec').disabled = true; $('b4stop').disabled = false;
      try {
        const lat = +$('o4lat').value;
        const r = await Synth.record(S.acc, S.clicks, { latencyMs: lat < 0 ? null : lat, stopSignal: stopSig, onLevel: p => $('m4').style.width = Math.min(100, p * 140) + '%', onTime: t => $('b4rect').textContent = t < S.A.countIn ? `카운트인… ${Math.ceil(S.A.countIn - t)}` : `녹음 중 ${fmtT(t - S.A.countIn)}` });
        S.takes.push(r); S.take = r; renderTakes();
        $('b4rect').textContent = `녹음 완료 (지연 보정 ${(r.latency * 1000).toFixed(0)} ms)`; $('b4mix').disabled = false;
        T.results.rec = { captured: r.captured, latencyMs: r.latency * 1000, autoLatMs: r.autoLat * 1000, len: r.recBuf.duration, takes: S.takes.length };
      } catch (e) {
        log('rec error', e.message, e.detail || '');
        T.results.recError = e.message + ' ' + (e.detail || '');
        $('micNote').innerHTML = micMsg(e.message === 'MIC_BLOCKED');
      }
      $('b4rec').disabled = false; $('b4stop').disabled = true; $('b4rec').textContent = '● 다시 녹음';
    };
    $('b4stop').onclick = () => { stopSig.stop = true; };
    $('b4mix').onclick = async () => {
      const S = state.t4, mode = document.querySelector('input[name=vmode]:checked').value, t0 = performance.now();
      const vocal = mode === 'mic' ? S.take?.recBuf : S.guide; if (!vocal) return;
      $('b4mix').disabled = true;
      try {
        const r = await Mix.mixMaster({ vocal, mr: S.acc, vocalDb: +($('o4vd')?.value ?? 3), mrDb: +($('o4md')?.value ?? -2), target: -15, reverb: +($('o4rv')?.value ?? 12) / 100 }, (l, f) => prog('p4b', l, f));
        const secs = ((performance.now() - t0) / 1000).toFixed(1);
        S.final = r; showMixStats('s4b', r.stats, secs); $('r4b').style.display = ''; progDone('p4b', `완료 — ${secs}초`);
        const k = S.opts.transpose, keyTxt = k === 0 ? '원키' : `키${k > 0 ? '+' : ''}${k}`;
        S.outName = `${safeName(S.title)}(${mode === 'mic' ? '내목소리' : '가이드보컬'} ${keyTxt})`;
        T.results.mix4 = { ...r.stats, secs: +secs, name: S.outName };
      } catch (e) { log('mix4 error', e.stack || e.message); T.results.error4 = e.message; }
      $('b4mix').disabled = false;
    };
    $('b4play').onclick = () => playBuf(Mix.arrToBuffer(state.t4.final.master), $('b4play'), '▶ 완성곡 듣기');
    $('b4wav').onclick = () => saveFile(Mix.wavBlob(state.t4.final.master), state.t4.outName + '.wav', 'fb4');
    $('b4mp3').onclick = async () => { const b = await Mix.mp3Blob(state.t4.final.master, 44100, 192, f => prog('p4b', 'MP3 만드는 중', f)); progDone('p4b', 'MP3 완료'); saveFile(b, state.t4.outName + '.mp3', 'fb4'); };
  }
  function renderTakes() {
    const S = state.t4;
    $('takes').innerHTML = S.takes.map((t, i) => `<button class="${t === S.take ? 'big' : 'btn'}" data-take="${i}">${i + 1}번째 녹음 ${t === S.take ? '(선택됨)' : ''}</button>`).join('') + (S.takes.length ? '<button class="btn" id="takePlay">▶ 선택한 녹음 듣기</button>' : '');
    $('takes').querySelectorAll('[data-take]').forEach(b => b.onclick = () => { S.take = S.takes[+b.dataset.take]; renderTakes(); });
    const tp = $('takePlay'); if (tp) tp.onclick = () => playBuf(S.take.recBuf, tp, '▶ 선택한 녹음 듣기');
  }
  let micOK = true;
  const micMsg = blocked => blocked
    ? `<div class="note bad"><b>이 화면에서는 마이크를 쓸 수 없어요.</b> Hark 화면 안(보안 상자)에서는 브라우저가 마이크 사용을 막아요. 녹음하려면 <b>독립 실행판</b>(같은 파일을 일반 웹 주소에서 연 것)을 여세요. 가이드 보컬은 여기서도 쓸 수 있어요.</div>`
    : `<div class="note bad">마이크를 열지 못했어요. 브라우저 주소창 옆 🔒 표시에서 마이크를 "허용"으로 바꾸고 다시 눌러 주세요.</div>`;
  async function checkMic() {
    const s = Synth.micSupport();
    if (!s.ok || sandboxed) {
      // probe once: in an opaque-origin sandbox getUserMedia rejects immediately (no prompt)
      try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach(t => t.stop()); micOK = true; $('micNote').innerHTML = ''; }
      catch (e) { micOK = false; $('micNote').innerHTML = micMsg(e.name === 'SecurityError' || e.name === 'NotAllowedError' || !s.ok); T.results.micProbe = e.name + ': ' + e.message; }
    } else { micOK = true; $('micNote').innerHTML = ''; T.results.micProbe = 'not probed (standalone; asks on record)'; }
    $('micCtl').style.display = micOK ? '' : 'none'; // 마이크가 막히면 녹음 안내·지연 보정 칸은 숨김
    $('b4rec').disabled = !(micOK && state.t4.acc);
  }

  // ---------- tabs & init
  function showTab(id) { document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === id)); document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === id)); window.scrollTo(0, 0); }
  function init() {
    envInit(); browserCheck(); firstUseInit();
    document.querySelectorAll('nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
    t1Init(); t2Init(); t3Init(); t4Init();
    lyricAutoLabels().catch(e => log('plan fail', e.message));
    T.dbg = { buildSong, musicEnd, applySong, foldSong }; // 시험용 (헤드리스 시험에서 같은 분석 결과로 다시 그리기)
    T.ready = true; T.sandboxed = sandboxed; log('ready', { sandboxed, origin: location.origin });
  }
  return { init, loadScript, state, showTab, saveFile, sandboxed, friendly, showError, lyrClick, lyrUpdate, renderScore, setView3, applyEditedSong, createBlankSong };
})();
window.addEventListener('DOMContentLoaded', App.init);

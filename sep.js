/* 멜로디공방 — AI 음원 분리 (보컬 / 반주) 화면 쪽 연결부. 실제 계산은 sep-worker.js */
'use strict';
const Sep = (() => {
  const MODEL = {
    url: 'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx',
    mirror: 'https://huggingface.co/Anjok/model-repo/resolve/main/UVR-MDX-NET-Voc_FT.onnx',
    sha256: '534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111',
    mb: 67,
    name: 'UVR-MDX-NET-Voc_FT (Ultimate Vocal Remover, MIT)',
  };
  let worker = null, probeP = null, finishProbe = null, active = null;
  const fallbackProbe = () => ({ gpu: false, coi: !!self.crossOriginIsolated, cores: navigator.hardwareConcurrency || 0, timeout: true });
  function getWorker() {
    if (!worker) worker = new Worker('sep-worker.js?v=2027010120', { type: 'module' });
    return worker;
  }
  function closeWorker() {
    if (finishProbe) finishProbe(fallbackProbe());
    probeP = null;
    if (worker) { try { worker.terminate(); } catch { } worker = null; }
  }
  function probe() {
    if (probeP) return probeP;
    // Worker constructor failure must not leave the UI waiting for an unresolved promise.
    let w; try { w = getWorker(); } catch { return Promise.resolve(fallbackProbe()); }
    probeP = new Promise(res => {
      let timer;
      const h = e => { if (e.data.type === 'probe') done(e.data); };
      const fail = ev => { if (ev && ev.preventDefault) ev.preventDefault(); done(fallbackProbe()); closeWorker(); };
      const done = result => {
        clearTimeout(timer);
        w.removeEventListener('message', h);
        w.removeEventListener('error', fail);
        finishProbe = null; res(result);
      };
      finishProbe = done;
      w.addEventListener('message', h); w.addEventListener('error', fail);
      timer = setTimeout(() => done(fallbackProbe()), 8000);
      // Defer post until probeP has been assigned, even for immediate mock workers.
      Promise.resolve().then(() => { if (worker === w && finishProbe === done) { try { w.postMessage({ type: 'probe' }); } catch { fail(); } } });
    });
    return probeP;
  }
  async function isCached() { try { const c = await caches.open('melody-gongbang-models-v1'); return !!(await c.match(MODEL.url)); } catch { return false; } }
  async function installModel(file) {
    if(active)throw Error('음원 분리가 끝난 뒤 모델을 등록하세요.');
    if(!file||file.size<60000000||file.size>75000000)throw Error('약 67MB의 UVR-MDX-NET-Voc_FT.onnx 모델 파일을 선택하세요.');
    const bytes=await file.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==MODEL.sha256)throw Error('모델 무결성 확인 실패 · 지정된 모델 파일을 선택하세요.');
    const cache=await caches.open('melody-gongbang-models-v1');
    await cache.put(MODEL.url,new Response(bytes,{headers:{'content-type':'application/octet-stream'}}));
    return true;
  }
  // Also offer manual registration to users of the existing score/mix workflow.
  function offerModelFile(){
    if(typeof document==='undefined'||!document.body||document.getElementById('sep-model-help'))return;
    const dialog=document.createElement('dialog');dialog.id='sep-model-help';
    dialog.style.cssText='max-width:min(440px,85vw);padding:22px;border:1px solid #aaa;border-radius:14px';
    dialog.innerHTML='<strong>분리 모델을 자동으로 받지 못했어요</strong><p><a target="_blank" rel="noopener noreferrer">① 제작자 저장소에서 모델 받기 (약 67MB)</a></p><label>② 받은 UVR-MDX-NET-Voc_FT.onnx 선택 <input type="file" accept=".onnx"></label><p role="status">검증된 모델은 이 브라우저에 저장됩니다.</p><button type="button">닫기</button>';
    dialog.querySelector('a').href=MODEL.mirror;
    const input=dialog.querySelector('input'),status=dialog.querySelector('[role=status]');
    input.onchange=async()=>{const file=input.files[0];if(!file)return;input.disabled=true;
      try{await installModel(file);status.textContent='모델 등록 완료 · 닫고 다시 분리를 실행하세요.';}
      catch(e){status.textContent=e.message;}finally{input.disabled=false;}
    };
    dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);try{dialog.showModal();}catch{dialog.remove();}
  }
  /** buf: AudioBuffer 44.1k. onp(stage, fraction, text). returns {vocal:[L,R], acc:[L,R], ep, secs} */
  async function separate(buf, onp, opt = {}) {
    if (active) throw new Error('이미 AI 음원 분리 중이에요. 작업이 끝난 뒤 다시 시도해 주세요.');
    if (!buf || buf.sampleRate !== 44100 || !buf.length || !buf.numberOfChannels) throw new Error('AI 분리는 44.1kHz 오디오가 필요해요.');
    const task = { cancelled: false, reject: null }; active = task;
    try {
      const pr = await probe();
      if (task.cancelled) throw new Error('취소됨');
      const ep = opt.ep || (pr.gpu ? 'webgpu' : 'wasm');
      const overlap = opt.overlap ?? (ep === 'webgpu' ? 0.25 : 0.15);
      if (!['webgpu','wasm'].includes(ep) || !Number.isFinite(overlap) || overlap < 0 || overlap > 0.5) throw new Error('지원하지 않는 AI 분리 설정이에요.');
      const L0 = buf.getChannelData(0), R0 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L0;
      const L = new Float32Array(L0), R = new Float32Array(R0);
      const w = getWorker(), t0 = performance.now();
      return await new Promise((resolve, reject) => {
        const cleanup = () => {
          w.removeEventListener('message', h); w.removeEventListener('error', onErr);
          w.removeEventListener('messageerror', onErr); task.reject = null;
        };
        const failed = (error, terminate = false) => { cleanup(); if (terminate) closeWorker(); reject(error); };
        const onErr = ev => {
          try { ev.preventDefault && ev.preventDefault(); } catch { }
          failed(new Error('AI 분리 작업이 멈췄어요 (메모리 부족일 수 있어요)' + (ev && ev.message ? ': ' + ev.message : '')), true);
        };
        task.reject = () => failed(new Error('취소됨'), true);
        const h = e => {
          const m = e.data;
          try {
            if (m.type === 'download') onp && onp('AI 모델 내려받기 (처음 한 번만)', m.loaded / m.total, `${(m.loaded / 1e6).toFixed(0)} / ${(m.total / 1e6).toFixed(0)} MB`);
            else if (m.type === 'stage') onp && onp(m.stage === 'run' ? (m.ep === 'webgpu' ? '보컬·반주 나누는 중 (그래픽카드 사용)' : '보컬·반주 나누는 중 (CPU 사용 — 오래 걸려요)') : m.stage === 'cached' ? 'AI 모델 불러오는 중 (저장된 것 사용)' : 'AI 모델 준비 중', 0, '');
            else if (m.type === 'progress') { const left = Math.round(m.eta); onp && onp('보컬·반주 나누는 중', m.done / m.total, `${m.done}/${m.total} 조각 · 남은 시간 약 ${left >= 60 ? Math.floor(left / 60) + '분 ' : ''}${left % 60}초`); }
            else if (m.type === 'log') console.log('[cham] sep', m.msg);
            else if (m.type === 'done') {
              const n = L0.length;
              if (!(m.vL instanceof Float32Array) || !(m.vR instanceof Float32Array) || m.vL.length !== n || m.vR.length !== n) throw new Error('AI 모델 출력 길이가 잘못됐어요.');
              const aL = new Float32Array(n), aR = new Float32Array(n);
              for (let i = 0; i < n; i++) {
                if (!Number.isFinite(m.vL[i]) || !Number.isFinite(m.vR[i])) throw new Error('AI 모델 출력에 잘못된 음원 값이 있어요.');
                aL[i] = L0[i] - m.vL[i]; aR[i] = R0[i] - m.vR[i];
                if (!Number.isFinite(aL[i]) || !Number.isFinite(aR[i])) throw new Error('AI 반주 출력이 잘못됐어요.');
              }
              cleanup();
              resolve({ vocal: [m.vL, m.vR], acc: [aL, aR], ep: m.ep, secs: (performance.now() - t0) / 1000, runSecs: m.secs, chunks: m.chunks, sr: 44100 });
            } else if (m.type === 'error') failed(new Error(m.msg), true);
          } catch (err) { failed(err, true); }
        };
        w.addEventListener('message', h); w.addEventListener('error', onErr);
        w.addEventListener('messageerror', onErr);
        try { w.postMessage({ type: 'separate', L, R, url: MODEL.url, mb: MODEL.mb, ep, overlap }, [L.buffer, R.buffer]); }
        catch (err) { failed(err, true); }
      });
    } catch(err) {
      if(!task.cancelled&&/모델 내려받기 실패/.test(err.message))offerModelFile();
      throw err;
    } finally { if (active === task) { active = null; closeWorker(); } }
  }
  function cancel() {
    if (!active) return;
    active.cancelled = true;
    if (active.reject) active.reject();
    else closeWorker();
  }
  // Release model memory and settle pending separation instead of leaving dangling work.
  function release() { if (active) cancel(); else closeWorker(); }
  return { MODEL, probe, separate, cancel, isCached, installModel, release };
})();

/* 멜로디공방 — AI 음원 분리 (보컬 / 반주) 화면 쪽 연결부. 실제 계산은 sep-worker.js */
'use strict';
const Sep = (() => {
  const MODEL = {
    url: 'https://huggingface.co/HRSadeghi/demucs-onnx/resolve/main/htdemucs_ft_3.onnx',
    mb: 169,
    name: 'Demucs v4 htdemucs_ft (보컬 전문 모델)',
  };
  let worker = null, probeP = null;
  function getWorker() {
    if (!worker) worker = new Worker('sep-worker.js', { type: 'module' });
    return worker;
  }
  function probe() {
    if (probeP) return probeP;
    probeP = new Promise(res => {
      const w = getWorker(); const h = e => { if (e.data.type === 'probe') { w.removeEventListener('message', h); res(e.data); } };
      w.addEventListener('message', h); w.postMessage({ type: 'probe' });
      setTimeout(() => res({ gpu: false, coi: self.crossOriginIsolated, cores: navigator.hardwareConcurrency || 0, timeout: true }), 8000);
    });
    return probeP;
  }
  async function isCached() { try { const c = await caches.open('melody-gongbang-models-v1'); return !!(await c.match(MODEL.url)); } catch { return false; } }
  /** buf: AudioBuffer 44.1k. onp(stage, fraction, text). returns {vocal:[L,R], acc:[L,R], ep, secs} */
  function separate(buf, onp, opt = {}) {
    return new Promise(async (resolve, reject) => {
      const pr = await probe();
      const ep = opt.ep || (pr.gpu ? 'webgpu' : 'wasm');
      const overlap = opt.overlap ?? (ep === 'webgpu' ? 0.25 : 0.15);
      const L0 = buf.getChannelData(0), R0 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L0;
      const L = new Float32Array(L0), R = new Float32Array(R0);
      const w = getWorker(); const t0 = performance.now();
      const h = e => {
        const m = e.data;
        if (m.type === 'download') onp && onp('AI 모델 내려받기 (처음 한 번만)', m.loaded / m.total, `${(m.loaded / 1e6).toFixed(0)} / ${(m.total / 1e6).toFixed(0)} MB`);
        else if (m.type === 'stage') onp && onp(m.stage === 'run' ? (m.ep === 'webgpu' ? '보컬·반주 나누는 중 (그래픽카드 사용)' : '보컬·반주 나누는 중 (CPU 사용 — 오래 걸려요)') : m.stage === 'cached' ? 'AI 모델 불러오는 중 (저장된 것 사용)' : 'AI 모델 준비 중', 0, '');
        else if (m.type === 'progress') { const left = Math.round(m.eta); onp && onp('보컬·반주 나누는 중', m.done / m.total, `${m.done}/${m.total} 조각 · 남은 시간 약 ${left >= 60 ? Math.floor(left / 60) + '분 ' : ''}${left % 60}초`); }
        else if (m.type === 'log') console.log('[cham] sep', m.msg);
        else if (m.type === 'done') {
          w.removeEventListener('message', h); w.removeEventListener('error', onErr);
          const n = L0.length, aL = new Float32Array(n), aR = new Float32Array(n);
          for (let i = 0; i < n; i++) { aL[i] = L0[i] - m.vL[i]; aR[i] = R0[i] - m.vR[i]; }
          resolve({ vocal: [m.vL, m.vR], acc: [aL, aR], ep: m.ep, secs: (performance.now() - t0) / 1000, runSecs: m.secs, chunks: m.chunks, sr: 44100 });
        } else if (m.type === 'error') { w.removeEventListener('message', h); w.removeEventListener('error', onErr); reject(new Error(m.msg)); }
      };
      w.addEventListener('message', h);
      // 작업자가 메모리 부족 등으로 갑자기 죽으면 'error' 이벤트만 옴 → 기다리지 말고 바로 알림
      const onErr = ev => { w.removeEventListener('message', h); w.removeEventListener('error', onErr); try { ev.preventDefault && ev.preventDefault(); } catch { } release(); reject(new Error('AI 분리 작업이 멈췄어요 (메모리 부족일 수 있어요)' + (ev && ev.message ? ': ' + ev.message : ''))); };
      w.addEventListener('error', onErr);
      w.postMessage({ type: 'separate', L, R, url: MODEL.url, mb: MODEL.mb, ep, overlap }, [L.buffer, R.buffer]);
    });
  }
  function cancel() { if (worker) worker.postMessage({ type: 'cancel' }); }
  // 분리가 끝나면 작업자를 닫아 메모리(모델+계산 공간, 수백 MB~1GB 이상)를 돌려줌. 모델은 캐시에 있어 다음엔 금방 다시 불러옴
  function release() { if (worker) { try { worker.terminate(); } catch { } worker = null; } }
  return { MODEL, probe, separate, cancel, isCached, release };
})();

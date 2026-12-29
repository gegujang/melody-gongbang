"""PC-only replacement for the network-dependent SoundTouch playback path.

Keep the public classic application and the sandbox/CSP unchanged. Audio uses
local WAV blobs; a resampled WAV header sets pitch and native media playback
rate (with pitch preservation) independently sets tempo.
"""
def patch_player(doc):
    start=doc.index('    let ctx = null, node = null, gainNode = null, compNode = null, filter = null, st = null, playing = false, pos = 0, timer = null;',doc.index('  function openBanjugi(B)'))
    end=doc.index('    const fifthsFor',start)
    doc=doc[:start]+"""    const audio = document.createElement('audio');
    audio.hidden = true; audio.preload = 'auto'; audio.preservesPitch = true;
    $('r3').append(audio);
    let ctx = null, gainNode = null, playing = false, pos = 0, timer = null;
    let url = '', sourceKey = '', ratio = 1, generation = 0;
"""+doc[end:]
    start=doc.index('    const build = async () => {',doc.index('  function openBanjugi(B)'))
    end=doc.index("    if ($('k3instbar')", start)
    doc=doc[:start]+"""    const clampPos = t => Math.max(0, Math.min(dur, t));
    const current = () => clampPos(audio.currentTime * ratio);
    const rate = () => { audio.playbackRate = S.tempo / ratio; };
    const seek = t => {
      pos = clampPos(t);
      if (audio.src && audio.readyState) audio.currentTime = pos / ratio;
      show(pos);
    };
    const source = () => {
      const key = S.semi + ':' + S.vocalCut;
      if (key === sourceKey) return;
      const fs = Math.round(sr * 2 ** (S.semi / 12));
      let chs = [L, R];
      if (S.vocalCut && S.accStem) chs = S.accStem;
      else if (S.vocalCut) {
        const left = Float32Array.from(L, (l, i) => (l - R[i]) * .7);
        chs = [left, Float32Array.from(left, v => -v)];
      }
      const next = URL.createObjectURL(Mix.wavBlob(chs, fs));
      audio.src = next;
      if (url) URL.revokeObjectURL(url);
      url = next; sourceKey = key; ratio = fs / sr;
      rate();
    };
    const volume = () => {
      const v = +$('k3mvol').value;
      $('v3mvol').textContent = v;
      if (gainNode) gainNode.gain.value = v / 100;
      else audio.volume = Math.min(1, v / 100);
    };
    $('k3mvol').oninput = volume; volume();
    const stop = () => {
      ++generation;
      if (playing && audio.readyState) pos = current();
      audio.pause(); playing = false; clearInterval(timer);
      $('k3play').disabled = false; $('k3play').textContent = '▶ 재생';
    };
    const play = async () => {
      const job = ++generation;
      $('k3play').disabled = true; warn('w3', '');
      try {
        if (pos >= dur - .05) pos = 0;
        if (!ctx) {
          ctx = new AudioContext();
          const media = ctx.createMediaElementSource(audio);
          gainNode = ctx.createGain(); media.connect(gainNode);
          gainNode.connect(ctx.destination); audio.volume = 1; volume();
        }
        const resumed = ctx.resume();
        source(); rate();
        audio.currentTime = pos / ratio;
        await Promise.all([resumed, audio.play()]);
        if (job !== generation) return;
        playing = true; $('k3play').textContent = '❚❚ 멈춤';
        clearInterval(timer);
        timer = setInterval(() => {
          pos = current();
          if (S.A != null && S.Bp != null && pos >= S.Bp) seek(S.A);
          show(pos); T.results.banjugiNow = { t: pos, meas: $('k3m').textContent, chord: $('k3c').textContent };
        }, 80);
      } catch (e) {
        if (job === generation) { stop(); warn('w3', '재생하지 못했어요. ' + (e.message || e)); }
      } finally { if (job === generation) $('k3play').disabled = false; }
    };
    audio.onended = () => { stop(); seek(0); };
    audio.onerror = () => { stop(); warn('w3', '로컬 음원을 재생하지 못했어요. 다시 분석하거나 다른 음원 파일로 시도하세요.'); };
    S.stop = stop;
    S.dispose = () => { stop(); audio.removeAttribute('src'); audio.load(); audio.remove(); if (url) URL.revokeObjectURL(url); if (ctx) ctx.close().catch(()=>{}); };
    $('k3play').onclick = () => playing ? stop() : play();
    const live = (rebuild = false) => {
      const wasPlaying = playing;
      if (rebuild && wasPlaying) stop();
      G.chordsChanged(); scoreCtl.setKeyTempo(S.semi, S.tempo); setUI(); show(pos);
      if (rebuild && wasPlaying) play(); else if (!rebuild && audio.src) rate();
    };
    $('k3kd').onclick = () => { S.semi = Math.max(-6, S.semi - 1); live(true); };
    $('k3ku').onclick = () => { S.semi = Math.min(6, S.semi + 1); live(true); };
    $('k3td').onclick = () => { S.tempo = Math.max(0.7, +(S.tempo - 0.05).toFixed(2)); live(); };
    $('k3tu').onclick = () => { S.tempo = Math.min(1.3, +(S.tempo + 0.05).toFixed(2)); live(); };
    $('k3a').onclick = () => { S.A = pos; S.Bp = null; setUI(); };
    $('k3b').onclick = () => { if (S.A != null && pos > S.A) S.Bp = pos; setUI(); };
    $('k3ab0').onclick = () => { S.A = S.Bp = null; setUI(); };
    $('k3voc').checked = false; $('k3voc').onchange = () => { S.vocalCut = $('k3voc').checked; live(true); };
    $('k3seek').oninput = () => seek(dur * $('k3seek').value / 1000);
    S.seek = seek;
    S.getPos = () => pos;
"""+doc[end:]
    doc=doc.replace('    if (state.t3 && state.t3.stop) state.t3.stop();','    if (state.t3?.dispose) state.t3.dispose(); else if (state.t3?.stop) state.t3.stop();',1)
    # MR export still uses SoundTouch; surface errors rather than silent failures.
    doc=doc.replace("$('b3wav').onclick = () => exportMR('wav'); $('b3mp3').onclick = () => exportMR('mp3');","$('b3wav').onclick = () => exportMR('wav').catch(e => warn('w3', 'MR 저장 실패: ' + e.message)); $('b3mp3').onclick = () => exportMR('mp3').catch(e => warn('w3', 'MR 저장 실패: ' + e.message));",1)
    return doc

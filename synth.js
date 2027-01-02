/* 악보로 노래 만들기: 최강 스튜디오 가상악기(FluidR3 GM + 다중배음/물리모델링 하이브리드), 일렉기타·퍼커션·윈드악기, 솔로·애드립, 악기별 볼륨, 휴머나이즈 드럼, 고도화 가이드 보컬, 마이크 녹음 */
'use strict';
const Synth = (() => {
  const SF_BASE = 'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM/';
  const INSTR = {
    piano:      { file: 'acoustic_grand_piano',  label: '그랜드 피아노',   mb: 2.6 },
    epiano:     { file: 'electric_piano_1',      label: '전자피아노',      mb: 1.6 },
    guitar:     { file: 'acoustic_guitar_steel', label: '어쿠스틱 기타',   mb: 1.4 },
    eguitar:    { file: 'electric_guitar_clean', label: '일렉기타',        mb: 1.5 },
    strings:    { file: 'string_ensemble_1',     label: '웜 스트링(현악)', mb: 2.0 },
    bass:       { file: 'electric_bass_finger',  label: '일렉 베이스',          mb: 0.9 },
    wind:       { file: 'tenor_sax',             label: '윈드(색소폰)',    mb: 1.4 },
    flute:      { file: 'flute',                 label: '플루트(멜로디)',  mb: 0.9 },
    accordion:  { file: 'accordion',             label: '아코디언',        mb: 1.6 },
    percussion: { file: 'marimba',               label: '봉고·셰이커',    mb: 0.8 },
  };
  const cache = {};
  const builtinCache = new Map();
  let builtinBytes = 0;
  const BUILTIN_CACHE_LIMIT = 96 * 1024 * 1024;
  const NOTE_RE = /"([A-G]b?\d)":\s*"data:audio\/mp3;base64,([^"]+)"/g;
  const NAME_PC = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };

  let localBank={};
  async function installSamples(files){
    const next={};let bytes=0;
    for(const file of files){
      const match=/^([a-z]+)_(\d{1,3})\.(wav|mp3|flac)$/i.exec(file.name);
      const id=match?.[1].toLowerCase(),p=Number(match?.[2]);
      if(!Object.hasOwn(INSTR,id)||p>127||next[id]?.buf[p]||file.size>16000000)throw Error(file.name+' · 악기명_음번호 형식, 중복, 크기(16MB)를 확인하세요.');
      const buf=await DSP.decodeFile(file);
      bytes+=buf.length*buf.numberOfChannels*4;
      if(buf.duration>30||bytes>134217728)throw Error('샘플당 30초, 디코딩 후 총 128MB까지 가능합니다.');
      const bank=next[id]??={raw:{},buf:{},local:true,key:id};
      bank.raw[p]=true;bank.buf[p]=buf;
    }
    localBank=next;
    return Object.keys(next).map(k=>INSTR[k].label).join(' · ');
  }
  async function loadInstrument(key, onp, mode = 'auto') {
    if (!INSTR[key]) return { builtin: true, key: 'piano' };
    if(mode==='local'&&localBank[key])return cache[key]=localBank[key];
    if (mode === 'local' || mode === 'builtin' || key === 'percussion') {
      cache[key] = { builtin: true, key };
      return cache[key];
    }
    if (cache[key] && !cache[key].local && !cache[key].builtin) return cache[key];
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const r = await fetch(SF_BASE + INSTR[key].file + '-mp3.js', { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const txt = await r.text(); const raw = {};
      let m; NOTE_RE.lastIndex = 0;
      while ((m = NOTE_RE.exec(txt))) { const nm = m[1], oct = +nm.slice(-1), pc = NAME_PC[nm.slice(0, -1)]; raw[(oct + 1) * 12 + pc] = m[2]; }
      if (!Object.keys(raw).length) throw new Error('Empty soundfont');
      cache[key] = { raw, buf: {} };
      return cache[key];
    } catch (_) {
      cache[key] = { builtin: true, key };
      return cache[key];
    }
  }

  // 스튜디오급 최강 내장 리얼 가상악기 샘플 생성기 (피아노·일렉기타·윈드·퍼커션·스트링·베이스)
  const isGuitar=k=>k==='guitar'||k==='eguitar';
  // A displaced string has a triangular initial shape. Pick position changes
  // the harmonic balance, and zero mean keeps the feedback loop free of DC.
  function exciteString(buf,color,rand,electric){
    const pick=(electric ? .135:.19)+.029*(color%4);
    let mean=0,last=0;
    for(let j=0;j<buf.length;j++){
      const x=j/buf.length;
      last=.52*last+.48*(rand()*2-1);
      buf[j]=.84*(x<pick?x/pick:(1-x)/(1-pick))+(color>=4 ? .32:.19)*last;
      mean+=buf[j];
    }
    for(let j=0;j<buf.length;j++)buf[j]-=mean/buf.length;
  }
  function synthBuiltinSample(key, midi, sr = 44100, color=0) {
    const ck = `${key}_${midi}_${sr}_${color}`;
    const cached = builtinCache.get(ck);
    if (cached) { builtinCache.delete(ck); builtinCache.set(ck,cached); return cached; }
    // Seed the attack/noise for a pitch; re-rendering this sample is repeatable.
    let seed = (midi+1+color*137)*2654435761 >>> 0;
    for(const c of key)seed=Math.imul(seed^c.charCodeAt(0),16777619)>>>0;
    const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);
    const dur = key === 'strings' || key === 'accordion' || key === 'wind' ? 3.5 : key === 'percussion' ? 0.6 : 3.0;
    const N = Math.round(dur * sr);
    const L = new Float32Array(N), R = new Float32Array(N);

    if (key === 'piano') {
      const harms = [1.0, 0.58, 0.36, 0.22, 0.13, 0.08, 0.045, 0.025, 0.012];
      const decBase = Math.max(0.85, 3.0 - (midi - 48) * 0.032);
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        let v = 0, v2 = 0;
        for (let h = 0; h < harms.length; h++) {
          const fh = f0 * (h + 1) * (1 + 0.00022 * h * h);
          if (fh > sr * 0.45) break;
          const env = Math.exp(-t / (decBase / (1 + h * 0.48)));
          v += harms[h] * env * Math.sin(2 * Math.PI * fh * t);
          if (h < 4) v2 += harms[h] * 0.35 * env * Math.sin(2 * Math.PI * fh * 1.0009 * t);
        }
        const hammer = t < 0.018 ? (rand() * 2 - 1) * 0.22 * (1 - t / 0.018) : 0;
        const atk = Math.min(1, t / 0.003);
        const s = (v * 0.55 + v2 * 0.25 + hammer) * atk;
        L[i] = s; R[i] = s * 0.94 + (i > 6 ? L[i - 6] * 0.08 : 0);
      }
    } else if (key === 'epiano') {
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        const tine = Math.exp(-t / 0.22) * 0.42 * Math.sin(2 * Math.PI * f0 * 7 * t);
        const body = Math.exp(-t / 2.3) * (Math.sin(2 * Math.PI * f0 * t) + 0.38 * Math.sin(2 * Math.PI * f0 * 2 * t) + 0.14 * Math.sin(2 * Math.PI * f0 * 3 * t));
        const trem = 0.88 + 0.12 * Math.sin(2 * Math.PI * 3.8 * t);
        const s = (body + tine) * trem * Math.min(1, t / 0.004) * 0.72;
        L[i] = s; R[i] = s * (0.88 + 0.12 * Math.cos(2 * Math.PI * 3.8 * t));
      }
    } else if (key === 'eguitar') {
      // 클린/크런치 일렉기타: 픽 어택 + 앰프 캐비닛 배음 + 미세 코러스
      const period = Math.max(2, Math.round(sr / f0));
      const buf = new Float32Array(period);
      exciteString(buf,color,rand,key==='eguitar');
      let idx = 0, prev = 0, lp = 0, cabinet=0;
      const damp = Math.exp(-1/(Math.max(30,f0)*2.1));
      for (let i = 0; i < N; i++) {
        const cur = buf[idx];
        const nxt = damp * 0.5 * (cur + prev);
        buf[idx] = nxt; prev = cur;
        idx = (idx + 1) % period;
        lp = lp * 0.7 + cur * 0.3;
        // Gentle amp drive and cabinet roll-off.
        const drive=Math.tanh((cur*.56+lp*.82)*1.78);
        cabinet+=.38*(drive-cabinet);
        const env = Math.exp(-(i / sr) / 2.2);
        const s = cabinet * env * .85 * Math.min(1,i/(sr*.0015));
        L[i] = s; R[i] = s * 0.9 + (i > 14 ? L[i - 14] * 0.12 : 0);
      }
    } else if (key === 'guitar') {
      const period = Math.max(2, Math.round(sr / f0));
      const buf = new Float32Array(period);
      exciteString(buf,color,rand,key==='eguitar');
      let idx = 0, prev = 0, lp = 0;
      const damp = Math.exp(-1/(Math.max(30,f0)*1.35));
      for (let i = 0; i < N; i++) {
        const cur = buf[idx];
        const nxt = damp * 0.5 * (cur + prev);
        buf[idx] = nxt; prev = cur;
        idx = (idx + 1) % period;
        lp = lp * 0.78 + cur * 0.22;
        const t=i/sr;
        const bodyRes=(.042*Math.sin(2*Math.PI*101*t)+.035*Math.sin(2*Math.PI*197*t))*Math.exp(-t/.048)
          +.09*(rand()*2-1)*Math.exp(-t/.007);
        const env = Math.exp(-(i / sr) / 1.8);
        const s = (cur * .77 + lp * .42 + bodyRes) * env * Math.min(1,i/(sr*.001));
        L[i] = s; R[i] = s * 0.95 + (i > 9 ? L[i - 9] * 0.06 : 0);
      }
    } else if (key === 'strings') {
      const detune = [-0.006, -0.0018, 0.002, 0.0065], phase=[0,0,0,0];
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        const atk = Math.min(1, t / 0.22);
        const rel = t > dur - 0.45 ? Math.max(0, (dur - t) / 0.45) : 1;
        let l = 0, r = 0;
        detune.forEach((d, q) => {
          const f = f0 * (1 + d + 0.0025 * Math.sin(2 * Math.PI * 5.1 * t + q * 1.4));
          // Integrate instantaneous frequency. f(t)*t caused growing pitch
          // wobble late in a sustained note.
          phase[q] += 2 * Math.PI * f / sr;
          const ph=phase[q], bow = 0.58*Math.sin(ph)
            +(f*2<sr*.45 ? .28*Math.sin(2*ph):0)+(f*3<sr*.45 ? .14*Math.sin(3*ph):0)+(f*4<sr*.45 ? .07*Math.sin(4*ph):0);
          if (q < 2) l += bow; else r += bow;
        });
        L[i] = (l * 0.7 + r * 0.3) * atk * rel * 0.36;
        R[i] = (r * 0.7 + l * 0.3) * atk * rel * 0.36;
      }
    } else if (key === 'bass') {
      // Fingerstyle string, short fret noise and a rounded pickup response.
      let ph=0, finger=0;
      for(let i=0;i<N;i++){
        const t=i/sr;
        ph+=2*Math.PI*f0*(1+.017*Math.exp(-t/.026))/sr;
        finger+=.26*(rand()*2-1-finger);
        const string=Math.sin(ph)+.52*Math.sin(ph*2)*Math.exp(-t/.64)
          +.29*Math.sin(ph*3.001)*Math.exp(-t/.38)+.17*Math.sin(ph*4.003)*Math.exp(-t/.16)
          +.1*Math.sin(ph*6.01)*Math.exp(-t/.056);
        const amp=string*Math.exp(-t/1.52)+.41*finger*Math.exp(-t/.013);
        L[i]=R[i]=.78*Math.tanh(amp*1.08)*Math.min(1,t/.003);
      }
    } else if (key === 'wind') {
      let ph=0;
      // 윈드(색소폰/리드) 모델링: 리드 배음 + 숨소리 + 0.14초 지연 비브라토
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        const atk = Math.min(1, t / 0.065);
        const vib = t > 0.14 ? 0.008 * Math.sin(2 * Math.PI * 5.4 * t) : 0;
        const f = f0 * (1 + vib);
        const breath = (rand() * 2 - 1) * 0.08 * Math.exp(-t / 0.3);
        ph += 2*Math.PI*f/sr;
        const reed=0.58*Math.sin(ph)+(f*2<sr*.45 ? .34*Math.sin(2*ph):0)
          +(f*3<sr*.45 ? .22*Math.sin(3*ph):0)+(f*4<sr*.45 ? .12*Math.sin(4*ph):0);
        const s = Math.tanh((reed + breath) * 1.15) * atk * 0.58;
        L[i] = s; R[i] = s * 0.96;
      }
    } else if (key === 'flute') {
      let ph=0;
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        const atk = Math.min(1, t / 0.08);
        const vib = t > 0.16 ? 0.006 * Math.sin(2 * Math.PI * 5.2 * t) : 0;
        const f = f0 * (1 + vib);
        const air = (rand() * 2 - 1) * 0.06 * Math.exp(-t / 0.22);
        ph+=2*Math.PI*f/sr;
        const s=(Math.sin(ph)+(f*2<sr*.45 ? .25*Math.sin(2*ph):0)+(f*3<sr*.45 ? .08*Math.sin(3*ph):0)+air)*atk*.68;
        L[i] = s; R[i] = s;
      }
    } else if (key === 'percussion') {
      // Coupled drumhead modes, finger contact and shell. Alternate hands.
      const high=midi>=59, muted=midi===57, slap=color>=4;
      const hz=(high?342:218)*(1+((color%4)-1.5)*.006);
      const decay=muted ? .029:high ? .078:.108;
      let phase=0,skin=0,last=0;
      for(let i=0;i<N;i++){
        const t=i/sr, noise=rand()*2-1;
        skin+=.45*(noise-skin);
        const edge=noise-last;last=noise;
        let y;
        if(midi>=70){
          y=.23*edge*Math.min(1,t/.006)*Math.exp(-t/.036);
        }else{
          phase+=2*Math.PI*hz*(1+.115*Math.exp(-t/.009))/sr;
          const body=.39*Math.sin(phase)*Math.exp(-t/decay)
            +.245*Math.sin(phase*1.594)*Math.exp(-t/(decay*.63))
            +.15*Math.sin(phase*2.147)*Math.exp(-t/(decay*.35))
            +.085*Math.sin(phase*2.71)*Math.exp(-t/.018);
          const hand=(skin*.72+edge*(slap ? .19:.072))*Math.exp(-t/(muted ? .009:.016));
          y=(body+hand)*Math.min(1,t/.0008);
        }
        L[i]=y;R[i]=y*(high ? .94:1);
      }
    } else {
      for (let i = 0; i < N; i++) {
        const t = i / sr;
        const atk = Math.min(1, t / 0.035);
        const s = (0.5 * Math.sin(2 * Math.PI * f0 * t) + 0.35 * Math.sin(2 * Math.PI * f0 * 1.0035 * t) + 0.26 * Math.sin(4 * Math.PI * f0 * t) + 0.15 * Math.sin(6 * Math.PI * f0 * t)) * atk * 0.58;
        L[i] = s; R[i] = s;
      }
    }

    const b = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: sr });
    b.copyToChannel(L, 0); b.copyToChannel(R, 1);
    const bytes=N*2*4;
    while(builtinCache.size&&builtinBytes+bytes>BUILTIN_CACHE_LIMIT) {
      const first=builtinCache.keys().next().value, old=builtinCache.get(first);
      builtinBytes-=old.length*old.numberOfChannels*4;builtinCache.delete(first);
    }
    builtinCache.set(ck,b);builtinBytes+=bytes;
    return b;
  }

  async function sample(inst, midi, ctx, event) {
    if (inst.builtin) {
      const sr=ctx.sampleRate||44100;
      // Karplus–Strong loop length is integer plus a half-sample from its
      // averaging filter. Compensate pitch through the playback rate.
      const f=440*2**((midi-69)/12);
      const rate=['guitar','eguitar'].includes(inst.key)?f*(Math.max(2,Math.round(sr/f))+.5)/sr:1;
      const color=(inst.key==='percussion'||isGuitar(inst.key))&&event ? (Math.round(event.t*997)%4)+(event.v>=72?4:0) : 0;
      return { buf: synthBuiltinSample(inst.key,midi,sr,color), rate };
    }
    const keys = Object.keys(inst.raw).map(Number);
    let k = keys.reduce((a, b) => Math.abs(b - midi) < Math.abs(a - midi) ? b : a, keys[0]);
    if (!inst.buf[k]) {
      const bin = Uint8Array.from(atob(inst.raw[k]), c => c.charCodeAt(0));
      inst.buf[k] = await ctx.decodeAudioData(bin.buffer);
    }
    return { buf: inst.buf[k], rate: Math.pow(2, (midi - k) / 12) };
  }

  const STYLES = {
    ballad:  { label: '발라드',       inst: ['piano', 'strings', 'bass', 'percussion'], drums: 'soft' },
    folkrock: { label: '포크 록', inst: ['guitar', 'piano', 'bass', 'percussion'], drums: 'soft' },
    rockballad: { label: '록 발라드', inst: ['piano', 'eguitar', 'strings', 'bass'], drums: 'rock' },
    trot:    { label: '트로트',       inst: ['accordion', 'guitar', 'bass', 'percussion'], drums: 'trot' },
    waltz:   { label: '왈츠 (3/4)',   inst: ['piano', 'strings', 'bass'], drums: 'waltz' },
    poprock: { label: '팝 록',        inst: ['epiano', 'eguitar', 'guitar', 'bass', 'percussion'], drums: 'rock' },
    ccm:     { label: '찬양(CCM)',    inst: ['piano', 'strings', 'eguitar', 'bass'], drums: 'none' },
    jazz:    { label: '재즈 / 스윙',  inst: ['piano', 'bass', 'wind', 'percussion'], drums: 'soft' },
    bossa:   { label: '보사노바',     inst: ['guitar', 'epiano', 'bass', 'percussion'], drums: 'soft' },
  };
  // Four beat cells per bar. Triplet cells keep shuffle timing independent of tempo.
  // Bass R/F/O = root/fifth/octave. Keys and guitars use X accents, x taps, a picked tone.
  const grooves = {
    kballad: ['K-발라드', 'piano strings bass', 'R... .... F... ..O.', 'a.a. a.a. a.a. a..a', '.... ..x. .... ..x.', 'X... .... x... ....', '.... .... X... ....', 'x... ..x. x... ..x.'],
    slowrock: ['슬로 록 · 12/8 느낌', 'piano eguitar strings bass', 'R.. ..F R.. ..O', 'X.. ..x X.. ..x', 'a.a a.a a.a a.a', 'X.. ..x X.. ...', '... X.. ... X..', 'Xxx Xxx Xxx Xxx'],
    acoustic: ['어쿠스틱 포크 · 핑거피킹', 'guitar bass', 'R... F... R... F...', 'X... .... x... ....', 'a.a. aa.a a.a. a.aa', 'X... .... .... ....', '.... .... x... ....', '.... ..x. .... ..x.'],
    citypop: ['시티팝', 'epiano eguitar bass strings', 'R..O ..F. R.O. .F..', 'X..x ..x. .x.. ..X.', '..x. .x.x ..x. .x..', 'X... ..x. X..x ....', '.... X... .... X...', 'x.X. x.X. x.X. xxx.'],
    jazzpop: ['재즈 팝', 'epiano guitar bass', 'R.. F.. O.. ..F', 'X.. ..x .x. ..X', '..x x.. ..x x..', 'X.. ... x.. ..x', '... x.. ... X..', 'X.. X.x X.. X.x'],
    shuffle: ['셔플 댄스', 'epiano eguitar bass', 'R.O R.F R.O F.O', '..X ..x ..X ..x', 'x.. ..x x.. ..x', 'X.. X.. X.. X..', '... X.. ... X..', 'x.X x.X x.X x.X'],
    funk: ['펑키 그루브', 'epiano eguitar bass', 'R..O .F.. R.O. ..FO', 'X... .x.. ..X. ...x', '.x.X ..x. .xx. x..x', 'X..x .... X.x. ...x', '.... X..x .... X...', 'Xxxx XxXx Xxxx XxXx'],
    gogo: ['70·80 고고', 'guitar eguitar bass', 'R.F. O.F. R.F. O.F.', 'X... ..x. X... ..x.', '..X. x.x. ..X. x.x.', 'X... ..x. X... ..x.', '.... X... .... X...', 'X.x. X.x. X.x. X.xx'],
    disco: ['80년대 디스코', 'epiano eguitar strings bass', 'R.O. R.O. F.O. R.O.', '..X. ..x. ..X. ..x.', '.xx. .xx. .xx. .xxx', 'X... X... X... X...', '.... X... .... X...', 'x.X. x.X. x.X. x.X.'],
    rockdance: ['레트로 록 댄스', 'epiano eguitar bass', 'R.R. R.O. F.F. O.F.', 'X... .... ..x. ..X.', 'X.x. X..x X.x. X.X.', 'X.x. X... X.x. X...', '.... X... .... X...', 'X.x. X.x. X.x. xxxx']
  };
  for(const [id,[label,parts,...patterns]] of Object.entries(grooves)){
    STYLES[id]={label,inst:parts.split(' '),drums:'pattern',cells:patterns.map(p=>p.split(' '))};
  }
  function chordTones(c) { return Score.chordIntervals(c.q).map(x => (c.root + x) % 12); }
  function voice(c, lo) { return chordTones(c).map(pc => lo + ((pc - lo) % 12 + 12) % 12).sort((a, b) => a - b); }

  // Standard tuning, root on a bass string. Prefer open positions and keep
  // the fretted notes within a four-fret window.
  const acousticShapes=new Map();
  function acousticShape(c){
    const tones=chordTones(c),key=tones.join(',');
    if(acousticShapes.has(key))return acousticShapes.get(key);
    const tuning=[40,45,50,55,59,64];
    let best=[],score=-Infinity;
    for(let lo=1;lo<=9;lo++){
      const choices=tuning.map(p=>[0,lo,lo+1,lo+2,lo+3].map(f=>p+f).filter(n=>tones.includes(n%12)));
      function visit(i,notes){
        if(i===6){
          if(notes.length<3)return;
          const covered=new Set(notes.map(p=>p%12));
          const merit=covered.size*30+notes.length*3-lo*1.8+
            (covered.has(tones[1])?6:0)+(covered.has(tones.at(-1))?5:0);
          if(merit>score){best=notes;score=merit;}
          return;
        }
        if(!notes.length&&i<2)visit(i+1,notes);
        const options=choices[i].filter(p=>notes.length?p>notes.at(-1):p%12===c.root);
        for(const p of options)visit(i+1,[...notes,p]);
        if(notes.length&&!options.length)visit(i+1,notes);
      }
      visit(0,[]);
    }
    if(!best.length)best=voice(c,48);
    acousticShapes.set(key,best);
    return best;
  }
  function noteVelocity(v){
    return Number.isFinite(v)?Math.max(1,Math.min(127,v)):85;
  }
  function drumLevel(v){
    return Number.isFinite(v)?Math.max(0,Math.min(1.27,v)):1;
  }
  function arrange(sc, opts = {}, reference = null) {
    const style = Object.hasOwn(STYLES, opts.style) ? opts.style : 'ballad';
    const st = STYLES[style], meter = Number(sc.meter ?? 4), beatQ = 4 / Number(sc.beatType ?? 4);
    const bpm = Number(sc.bpm) * Number(opts.tempoPct ?? 100) / 100, spq = 60 / bpm;
    const tr = Number(opts.transpose ?? 0), ev = [], drum = [], countBars = Number(opts.countInBars ?? 1);
    const len = Number(sc.lengthQ);
    if (!Number.isInteger(meter) || meter <= 0 || ![4, 2, 1, 0.5, 0.25, 0.125].includes(beatQ) || !Number.isFinite(bpm) || bpm <= 0 || !Number.isInteger(countBars) || countBars < 0 || !Number.isInteger(tr) || !Number.isFinite(len) || len <= 0) throw new Error('악보의 박자, 템포, 길이 또는 조옮김 설정을 확인해 주세요.');
    const starts = Score.arrangementBarStarts(sc);
    if (!starts.length) throw new Error('악보에 연주할 마디가 없어요.');
    if ((opts.melodyGuide || (opts.soloInst && opts.soloInst !== 'none')) && sc.notes.some(n => !Number.isInteger(n.pitch + tr) || n.pitch + tr < 0 || n.pitch + tr > 127)) throw new Error('조옮김한 멜로디가 MIDI 음역을 벗어나요.');
    const countIn = countBars * meter * beatQ * spq;
    const chords = (sc.chords && sc.chords.length ? sc.chords : Score.chordsFromMelody(sc)).slice().sort((a, b) => a.q4 - b.q4);
    const chordAt = q => { let c = chords[0]; for (const x of chords) { if (x.q4 <= q + 1e-6) c = x; else break; } return c ? { root: ((c.root + tr) % 12 + 12) % 12, q: c.q } : null; };
    const time = q => countIn + q * spq;
    const on = k => opts.inst ? !!opts.inst[k] : st.inst.includes(k);
    const sections = (sc.sections || []).filter(x => Number.isFinite(x.q4)).slice().sort((a, b) => a.q4 - b.q4);
    const sectionAt = q => {
      let label = ''; for (const x of sections) { if (x.q4 > q + 1e-6) break; label = String(x.label || '').toLowerCase(); }
      if (/pre.?chorus|프리.?코러스/.test(label)) return 'build';
      if (/chorus|후렴|サビ/.test(label)) return 'chorus';
      if (/intro|전주/.test(label)) return 'intro';
      if (/outro|ending|후주|엔딩/.test(label)) return 'outro';
      if (/interlude|solo|간주/.test(label)) return 'interlude';
      if (/verse|절|벌스/.test(label)) return 'verse';
      if (/bridge|브리지|브릿지/.test(label)) return 'build';
      return 'normal';
    };
    const intensity = { intro: 0.72, verse: 0.86, build: 1.0, chorus: 1.14, interlude: 1.02, outro: 0.74, normal: 1 };
    // Merge melody intervals once, so every phrase fill can check vocal space
    // without scanning the whole score or altering any melody events.
    const occupied = [];
    for (const n of sc.notes.slice().sort((a,b)=>a.q0-b.q0)) {
      const last = occupied[occupied.length-1];
      if(last && n.q0<=last[1]) last[1]=Math.max(last[1],n.q1);
      else if(n.q1>n.q0) occupied.push([n.q0,n.q1]);
    }
    const free = (a,b) => {
      let lo=0,hi=occupied.length;
      while(lo<hi){const mid=(lo+hi)>>1;if(occupied[mid][1]<=a+1e-7)lo=mid+1;else hi=mid;}
      return lo===occupied.length || occupied[lo][0]>=b-1e-7;
    };
    const emit = (inst, q0, dq, p, vel, hum = true, limit = len, lead=false) => {
      if (!INSTR[inst] || !Number.isFinite(q0) || !Number.isFinite(dq) || q0 < 0 || q0 >= limit || dq <= 0 || !Number.isInteger(p) || p < 0 || p > 127) return;
      const dt = hum ? Math.sin(q0 * 13.7 + p) * 0.005 : 0;
      const dv = hum ? Math.round(Math.cos(q0 * 7.3 + p) * 4) : 0;
      const t = Math.max(countIn, time(q0) + dt), d = Math.min(dq * spq, time(limit) - t);
      if (d > 0) ev.push({ inst, t, d, p, ...(lead&&isGuitar(inst)?{lead:true}:{}), v: Math.max(1, Math.min(127, Math.round(vel + dv))) });
    };
    const holdLead=/벤딩|비브라토|bend|vibrato/i.test(opts.sessionPrompt||'');
    const writtenLead=new Set();
    if(opts.instrumentalSolo){
      for(const n of sc.notes){
        if(!['intro','interlude'].includes(sectionAt(n.q0)))continue;
        let lo=0,hi=starts.length;
        while(lo<hi){const m=(lo+hi)>>1;if(starts[m]<=n.q0)lo=m+1;else hi=m;}
        for(let b=Math.max(0,lo-1);b<starts.length&&starts[b]<n.q1;b++)writtenLead.add(b);
        if(isGuitar(opts.soloInst)||(opts.melodyGuide&&isGuitar(opts.melodyInst)))continue;
        emit('eguitar',n.q0,n.q1-n.q0,n.pitch+tr,90,true,len,true);
      }
    }
    for (let b = 0; b < starts.length; b++) {
      const q = starts[b], end = starts[b + 1] ?? len, section = sectionAt(q), gain = intensity[section];
      const barBeats = (end - q) / beatQ;
      // Tagged ending: resolve on the actual chord boundaries, including
      // syncopated changes and short measures, without adding any bars.
      if(section==='outro' && b===starts.length-1) {
        const boundaries=[q,...new Set(chords.filter(c=>c.q4>q+1e-7&&c.q4<end).map(c=>c.q4)),end];
        for(let i=0;i+1<boundaries.length;i++) {
          const at=boundaries[i], stop=boundaries[i+1], c=chordAt(at); if(!c)continue;
          const hold=stop-at;
          for(const inst of ['piano','epiano','guitar','eguitar','strings','accordion','wind'])
            if(on(inst)) voice(c,inst==='strings'?60:52).forEach((p,k)=>{
              const offset=Math.min(k*.012*beatQ,hold*.2);
              emit(inst,at+offset,hold-offset,p,(inst==='strings'?55:68)*gain,false,stop);
            });
          if(on('bass'))emit('bass',at,hold,36+c.root,80*gain,false,stop);
        }
        if(opts.drums!==false && st.drums!=='none')drum.push({t:time(q),k:'kick',v:.68*gain});
        if(on('percussion'))emit('percussion',q,.22*beatQ,55,60*gain,false,end);
        continue;
      }
      for (let beat = 0; beat < barBeats - 1e-7; beat++) {
        const qq = q + beat * beatQ, c = chordAt(qq); if (!c) continue;
        const v = voice(c, 55), vl = voice(c, 48), bassP = 36 + ((c.root - 36) % 12 + 12) % 12;
        const intervals=Score.chordIntervals(c.q), third=intervals[1], fifth=bassP+intervals[2];
        const isBarStart = beat === 0, half = meter === 4 && beat === 2;
        const prev = chordAt(qq - beatQ);
        const changed = isBarStart || (prev && (prev.root !== c.root || prev.q !== c.q));
        // Existing patterns are expressed in beats; convert offsets and note lengths to quarter notes.
        const add = (inst, pos, d, p, vel, hum = true, lead=false) => emit(inst, qq + (pos - qq) * beatQ, d * beatQ, p, vel * gain, hum, end, lead);
        const T = pos => time(qq + (pos - qq) * beatQ);
        const hit = (pos, k, v = 1) => { const t = T(pos); if (t < time(end) - 1e-7) drum.push({ t, k, v: Math.min(1.25, v * gain) }); };
        if(st.cells){
          const cells=st.cells.map(row=>row[beat%4]), steps=cells[0].length;
          const soft=style==='kballad'||style==='acoustic'||style==='slowrock';
          const lift=section==='chorus'||section==='interlude';
          if(on('strings')&&(changed||half)){
            const stop=Math.min(end, chords.find(x=>x.q4>qq+1e-7)?.q4??end);
            v.forEach(p=>add('strings',qq,Math.min((stop-qq)/beatQ,beat===0&&meter===4?2:barBeats-beat),p+12,lift?63:47,false));
          }
          for(let i=0;i<steps;i++){
            const pos=qq+i/steps, at=qq+i*beatQ/steps;
            if(at>=end-1e-7)break;
            const chord=chordAt(at), tones=voice(chord,55), root=36+chord.root;
            const limit=(Math.min(end,chords.find(x=>x.q4>at+1e-7)?.q4??end)-at)/beatQ;
            const bass=cells[0][i];
            if(on('bass')&&bass!=='.'){
              const pitch=bass==='O'?root+12:bass==='F'?root+(Score.chordIntervals(chord.q)[2]??7):root;
              const next=cells[0].slice(i+1).search(/[^.]/);
              const hold=next<0?1-i/steps:(next+1)/steps;
              add('bass',pos,Math.min(limit,hold*(soft ? 0.96:.78)),pitch,i?82:99,false);
            }
            for(const inst of ['piano','epiano','accordion','wind','guitar','eguitar']){
              if(!on(inst))continue;
              const guitar=inst==='guitar'||inst==='eguitar';
              const mark=cells[guitar?2:1][i];
              if(mark==='.')continue;
              const pick=mark==='a'||inst==='wind';
              const notes=pick?[tones[(beat*2+i+(guitar?1:0))%tones.length]]:tones;
              const duration=soft?(pick ? 0.52:.77):style==='funk' ? 0.14:.29;
              notes.forEach((p,j)=>{
                const offset=guitar?j*.012:0;
                if(offset<limit)add(inst,pos+offset,Math.min(limit-offset,duration),
                  p+(inst==='guitar'||inst==='wind'?12:0),mark==='X'?86:mark==='a'?70:61,false);
              });
            }
            if(opts.drums!==false){
              ['kick','snare','hat'].forEach((kind,j)=>{
                const mark=cells[j+3][i];
                if(mark!=='.')hit(pos,kind,(mark==='X'?1:.64)*(soft ? 0.69:1)*(kind==='hat' ? 0.75:1));
              });
              if(lift&&beat===0&&i===0&&sectionAt(q-.001)!==section)hit(pos,'crash',.72);
            }
          }
        } else switch (style) {
          case 'folkrock':
            if (on('guitar')) {
              const order = beat % 2 ? v.slice().reverse() : v;
              order.forEach((p, i) => add('guitar', qq + i * 0.025, 0.55, p + 12, 76));
              if (beat % 2 || section === 'chorus') v.forEach((p, i) => add('guitar', qq + 0.5 + i * 0.02, 0.36, p + 12, 63));
            }
            if (on('bass')) add('bass', qq, 0.87, beat % 2 === 0 ? bassP : fifth, 89);
            if (on('piano') && (isBarStart || half || changed)) v.forEach(p => add('piano', qq, 1.8, p, 58));
            if (on('strings') && (isBarStart || changed)) v.forEach(p => add('strings', qq, barBeats - beat, p + 12, 48));
            if (on('eguitar') && half) add('eguitar', qq, 1.2, v[v.length - 1] + 12, 64);
            break;
          case 'rockballad': {
            const full = section === 'chorus' || section === 'interlude' || section === 'normal';
            if (on('piano')) {
              const next = voice(chordAt(qq + 0.5 * beatQ),55);
              const accent = isBarStart || half || changed;
              add('piano', qq, 0.47, v[beat % v.length] + 12, accent ? 78 : 65);
              if (full || accent || section==='build')
                add('piano', qq + 0.5, 0.45, next[(beat + 1) % next.length] + 12, full ? 62 : 54);
            }
            if (on('bass')) { add('bass', qq, full ? 0.45 : 0.92, bassP, 98); if (full) add('bass', qq + 0.5, 0.43, beat % 2 ? fifth : bassP, 83); }
            if (on('eguitar')) {
              if (full) { add('eguitar', qq, 0.48, bassP + 24, 91); add('eguitar', qq + 0.02, 0.45, fifth + 24, 85); }
              else if (isBarStart || half || changed) v.forEach((p, i) => add('eguitar', qq + i * 0.02, 1.5, p + 12, 57));
            }
            if (on('strings') && isBarStart) {
              // Rearticulate at the actual change, even between two beats.
              const cuts=[qq,...new Set(chords.filter(x=>x.q4>qq && x.q4<end).map(x=>x.q4)),end];
              for(let i=0;i+1<cuts.length;i++){
                const at=cuts[i],limit=cuts[i+1];
                voice(chordAt(at),55).forEach(p=>emit('strings',at,limit-at,p+12,(full?62:49)*gain,false,limit));
              }
            }
            if (on('guitar')) {
              // Leave room for the verse. Answer the backbeat with a light upstroke.
              const accent = isBarStart || half || changed;
              const answer = full && beat % 2 === 1 && qq + beatQ * 0.5 < end;
              if (accent || full) v.forEach((p, i) =>
                add('guitar', qq + i * 0.022, answer ? 0.36 : 0.84, p + 12, accent ? 69 : 54));
              if (answer) voice(chordAt(qq + beatQ * 0.5),55).slice(-3).reverse().forEach((p,i) =>
                add('guitar', qq + 0.5 + i * 0.018, 0.32, p + 12, 45, false));
            }
            break;
          }
          case 'trot':
            if (on('bass')) add('bass', qq, 0.9, beat % 2 === 0 ? bassP : (beat === 1 || beat === 3 ? fifth - 12 : bassP), 106);
            if (on('guitar')) v.forEach((p, idx) => add('guitar', qq + 0.5 + idx * 0.015, 0.4, p + 12, 78));
            if (on('eguitar') && (beat === 1 || beat === 3)) add('eguitar', qq + 0.5, 0.35, v[0] + 12, 66);
            if (on('accordion') && (isBarStart || changed)) v.forEach(p => add('accordion', qq, meter === 4 && beat < 2 ? 2 : 1, p, 64));
            if (on('piano')) v.forEach(p => add('piano', qq + 0.5, 0.4, p + 12, 68));
            break;
          case 'waltz':
            if (on('bass') && beat === 0) add('bass', qq, 0.95, bassP, 106);
            if (on('piano') && beat > 0) v.forEach(p => add('piano', qq, 0.8, p + 12, 70));
            if (on('strings') && beat === 0) v.forEach(p => add('strings', qq, meter, p, 54));
            if (on('guitar') && beat > 0) v.forEach((p, idx) => add('guitar', qq + idx * 0.02, 0.6, p, 68));
            if (on('wind') && beat === 0) add('wind', qq, meter * 0.8, v[v.length - 1] + 12, 56);
            break;
          case 'poprock':
            if (on('bass')) { add('bass', qq, 0.45, bassP, 106); add('bass', qq + 0.5, 0.45, bassP, 90); }
            if (on('eguitar')) v.forEach((p, i) => { add('eguitar', qq + i * 0.015, 0.45, p + 12, 82); add('eguitar', qq + 0.5 + i * 0.015, 0.4, p + 12, 70); });
            if (on('guitar')) v.forEach((p, i) => add('guitar', qq + i * 0.02, 0.45, p + 12, 70));
            if (on('epiano') && (isBarStart || half || changed)) v.forEach(p => add('epiano', qq, 2, p, 64));
            if (on('piano') && (isBarStart || half || changed)) v.forEach(p => add('piano', qq, 2, p, 64));
            if (on('strings') && isBarStart) v.forEach(p => add('strings', qq, meter, p, 48));
            break;
          case 'ccm':
            if (on('piano')) { if (isBarStart || half || changed) { vl.forEach(p => add('piano', qq, 1.9, p, 74)); add('piano', qq, 1.9, bassP + 12, 78); } else v.forEach(p => add('piano', qq + 0.5, 0.45, p + 12, 56)); }
            if (on('strings') && isBarStart) v.forEach(p => add('strings', qq, meter, p + 12, 52));
            if (on('eguitar') && !isBarStart) add('eguitar', qq + 0.5, 0.6, v[beat % v.length] + 12, 62);
            if (on('bass') && (isBarStart || half || changed)) add('bass', qq, 1.9, bassP, 98);
            if (on('guitar')) v.forEach((p, i) => add('guitar', qq + i * 0.02, 0.9, p, 58));
            break;
          case 'jazz':
            if (on('bass')) add('bass', qq, 0.9, beat === 0 ? bassP : beat === 1 ? bassP + third : beat === 2 ? fifth : bassP + intervals[intervals.length-1], 98);
            if (on('piano') && (beat === 0 || beat === 2)) v.forEach(p => add('piano', qq + (beat === 2 ? 0.66 : 0), 0.7, p + 12, 68));
            if (on('eguitar') && (beat === 1 || beat === 3)) v.forEach(p => add('eguitar', qq, 0.45, p + 12, 64));
            if (on('wind') && isBarStart) add('wind', qq, 1.8, v[v.length - 1] + 12, 62);
            break;
          case 'bossa':
            if (on('bass')) { add('bass', qq, 0.7, beat % 2 === 0 ? bassP : fifth, 100); }
            if (on('guitar')) v.forEach((p, i) => add('guitar', qq + (beat % 2 ? 0.5 : 0) + i * 0.015, 0.45, p + 12, 72));
            if (on('epiano') && isBarStart) v.forEach(p => add('epiano', qq, meter, p, 54));
            if (on('wind') && half) add('wind', qq, 1.6, v[0] + 12, 58);
            break;
          default:
            if (on('piano')) { const arp = [bassP + 12, v[0] + 12, v[1] + 12, v[2 % v.length] + 12]; add('piano', qq, 0.5, arp[(beat * 2) % 4], 72); add('piano', qq + 0.5, 0.5, arp[(beat * 2 + 1) % 4], 64); }
            if (on('epiano')) { add('epiano', qq, 0.9, v[beat % v.length] + 12, 64); }
            if (on('eguitar') && half) v.forEach((p, i) => add('eguitar', qq + i * 0.02, 1.2, p + 12, 58));
            if (on('strings') && isBarStart) v.forEach(p => add('strings', qq, meter, p + 12, 50));
            if (on('bass') && (isBarStart || half || changed)) add('bass', qq, meter === 4 ? 1.9 : 2.9, bassP, 98);
            if (on('guitar')) v.forEach((p, i) => add('guitar', qq + i * 0.03, 0.9, p, 58));
            if (on('wind') && isBarStart) add('wind', qq, 1.9, v[v.length - 1] + 12, 52);
        }
        // An optional melodic electric guitar lead is limited to tagged instrumental sections.
        if (opts.instrumentalSolo && !writtenLead.has(b) && (section === 'intro' || section === 'interlude')) {
          const tones = voice(c, 67), phrase = [0, 1, 2, 1];
          const index = phrase[beat % phrase.length] % tones.length;
          const hold=holdLead&&beat===Math.ceil(barBeats)-1&&barBeats-beat>=.95;
          add('eguitar',qq,hold?.97:beat%4===3?.9:.43,tones[index],94,false,true);
          if(!hold&&beat%4!==3)add('eguitar',qq+.5,.42,tones[(index+1)%tones.length],84,false,true);
        }
        // 퍼커션 (봉고 + 셰이커)
        if (on('percussion')) {
          if(beat===0)add('percussion',qq,.48,55,74);
          else if(beat%2)add('percussion',qq+.5,.34,60,beat===meter-1?76:64);
          else add('percussion',qq+.25,.16,57,49);
          if(beat%2===0)add('percussion',qq+.5,.18,76,51);
        }
        // Fill only when the melody leaves room, at a phrase ending or section
        // boundary. Respect the active chord at each hit and the bar end.
        const sectionChange = b+1<starts.length && sectionAt(starts[b+1])!==section;
        if (opts.adlib && (b%2===1 || sectionChange) && beat===Math.ceil(barBeats-1e-7)-1 &&
            section!=='outro' && !(opts.instrumentalSolo && ['intro','interlude'].includes(section)) &&
            free(Math.max(q,qq-.08*beatQ),Math.min(end,qq+beatQ*1.06))) {
          const adInst = INSTR[opts.soloInst] ? opts.soloInst : ['eguitar','wind','piano','guitar','epiano'].find(on);
          if (adInst) for (const [offset,d,i,vel] of [[0,.38,0,76],[.5,.2,1,82],[.75,.2,2,86]]) {
            const at=qq+offset*beatQ;
            if(at>=end)continue;
            const tones=voice(chordAt(at),60);
            const next=chords.find(x=>x.q4>at+1e-7);
            add(adInst,qq+offset,Math.min(d,next?(next.q4-at)/beatQ:d),tones[i%tones.length],vel,false,true);
          }
        }
        let dk = st.cells || opts.drums === false ? 'none' : st.drums;
        if (style === 'rockballad' && ['intro', 'verse', 'outro'].includes(section) && dk !== 'none') dk = 'soft';
        if (dk === 'rock') { hit(qq, 'hat'); hit(qq + 0.5, 'hat'); if (beat % 2 === 0) hit(qq, 'kick'); else hit(qq, 'snare'); if (beat === 2) hit(qq + 0.5, 'kick'); }
        else if (dk === 'trot') { hit(qq, beat % 2 === 0 ? 'kick' : 'snare'); hit(qq + 0.5, 'hat'); }
        else if (dk === 'waltz') { hit(qq, beat === 0 ? 'kick' : 'hat'); }
        else if (dk !== 'none') { if (beat === 0) hit(qq, 'kick', 0.65); if (beat === 2) hit(qq, 'rim', 0.55); hit(qq, 'hat', 0.38); }
      }
    }
    // Direct accompaniment only. Written melody is emitted separately below.
    if(!reference&&opts.session?.sections?.length){
      const rows=opts.session.sections;
      const planned=new Set(rows.flatMap(r=>r.ids));
      const active=(r,k)=>!planned.has(k)||r.ids.includes(k);
      function at(t){
        const q=(t-countIn+.006)/spq;
        let i=0;while(i+1<rows.length&&rows[i+1].q4<=q)i++;
        return rows[i];
      }
      if(on('guitar')&&rows.some(r=>r.acoustic)&&chords.length){
        let keep=0;
        for(const e of ev)if(e.inst!=='guitar'||e.lead||!at(e.t).acoustic)ev[keep++]=e;
        ev.length=keep;
        const lastPick=new Map();
        for(const [b,q] of starts.entries()){
          const end=starts[b+1]??len,r=at(time(q));
          if(!r.acoustic||!active(r,'guitar'))continue;
          const change=chords.filter(c=>c.q4>q+1e-6&&c.q4<end-1e-6).map(c=>c.q4);
          const grid=new Set([q,...change]);
          for(let n=1;q+n*beatQ/2<end-1e-6;n++)grid.add(q+n*beatQ/2);
          const ticks=[...grid].sort((a,b)=>a-b);
          const gain=intensity[sectionAt(q)];
          for(const [j,pos] of ticks.entries()){
            const c=chordAt(pos),shape=acousticShape(c),n=shape.length;
            const next=ticks[j+1]??end,limit=change.find(x=>x>pos+1e-6)??end;
            const step=Math.round((pos-q)*2/beatQ),anchor=j===0||change.includes(pos);
            const down=anchor||step%2===0,accent=anchor||step===4;
            const variation=3*Math.sin(11.4*pos+b);
            const play=(index,delay,stop,v)=>{
              const pitch=shape[index],start=pos+delay;
              if(stop-start<.001)return;
              const prev=lastPick.get(pitch);
              if(prev&&prev.t+prev.d>time(start))prev.d=Math.max(.0001,time(start)-prev.t);
              const before=ev.length;
              emit('guitar',start,stop-start,pitch,(v+variation)*gain,false,limit);
              if(ev.length>before)lastPick.set(pitch,ev[before]);
            };
            if(r.acoustic==='pick'){
              const order=b%2?[0,n-2,n-1,n-2,1,n-3,n-1,n-2]:[0,n-3,n-2,n-1,1,n-2,n-1,n-3];
              const index=anchor?0:order[step%8];
              play(index,0,Math.min(limit,pos+beatQ*(index<2?1.76:1.34)),index===0?83:index===n-1?74:62);
            }else{
              const ending=sectionAt(q)==='outro'&&b===starts.length-1;
              if(!anchor&&(ending||step%8===1||step%8===4&&b%2))continue;
              const count=down?(accent?n:Math.min(4,n)):Math.min(3,n);
              const spread=Math.min((accent?.049:down?.032:.022)/spq,(next-pos)*.34);
              for(let k=0;k<count;k++){
                const index=down?n-count+k:n-1-k;
                const stop=ending?limit:next-(next-pos)*(down?.07:.18);
                play(index,spread*k/(count-1),stop,(accent?85:down?72:59)-k*2);
              }
            }
          }
        }
        ev.sort((a,b)=>a.t-b.t);
      }
      if(on('piano')&&rows.some(r=>r.keys)&&chords.length){
        let keep=0;
        for(const e of ev)if(e.inst!=='piano'||!at(e.t).keys)ev[keep++]=e;
        ev.length=keep;
        const bounds=[...new Set([...starts,...chords.map(x=>x.q4)].filter(x=>x>=0&&x<len)),len].sort((a,b)=>a-b);
        let previous=[];
        for(let i=0;i<bounds.length-1;i++){
          const q=bounds[i],stop=bounds[i+1],r=at(time(q)),c=chordAt(q);
          if(!r.keys||!active(r,'piano')||!c){previous=[];continue;}
          const span=stop-q,arp=r.keys==='arp',withBass=on('bass')&&active(r,'bass');
          const low=withBass?43:34,root=low+(c.root-low%12+12)%12;
          // Choose an inversion with short right-hand movements, above the left hand.
          const candidates=[];
          for(let floor=Math.max(root+4,54);floor<=65;floor++){
            const pitches=voice(c,floor);
            if(pitches.at(-1)>76)continue;
            const movement=pitches.reduce((sum,p,j)=>sum+Math.abs(p-(previous[j]??(58+4*j))),0);
            candidates.push({pitches,cost:movement+Math.abs(pitches.at(-1)-69)*.38});
          }
          const right=candidates.sort((a,b)=>a.cost-b.cost)[0]?.pitches||voice(c,57);
          previous=right;
          const gain=intensity[sectionAt(q)],held=new Map(),first=ev.length;
          const play=(p,start,d,v)=>{
            if(start>=stop-1e-6)return;
            const prev=held.get(p);
            if(prev)prev.d=Math.min(prev.d,time(start)-prev.t);
            const index=ev.length;
            emit('piano',start,Math.min(d,stop-start),p,(v+2*Math.sin(start*3.1))*gain,false,stop);
            if(ev.length>index)held.set(p,ev[index]);
          };
          const ring=r.pedal?span:beatQ*.78;
          play(root,q,Math.min(span*.95,ring),withBass?52:71);
          if(!withBass&&span>=3*beatQ){
            const fifth=root+(Score.chordIntervals(c.q)[2]??7);
            if(fifth<right[0])play(fifth,q+2*beatQ,Math.min(ring,span*.43),56);
          }
          if(arp){
            const order=[0,1,right.length-1,1,0,right.length-1,1,0];
            for(let j=0;j*beatQ/2<span-1e-6;j++){
              const k=order[j%8],start=q+j*beatQ/2;
              play(right[k],start,r.pedal?beatQ*1.38:beatQ*.46,k===right.length-1?79:j%4?60:69);
            }
          }else{
            const pulse=span>=3.5*beatQ&&sectionAt(q)!=='outro'?2*beatQ:span;
            for(let start=q;start<stop-1e-6;start+=pulse){
              const width=Math.min(pulse,stop-start);
              right.forEach((p,j)=>play(p,start+j*Math.min(.006/spq,width*.04),width*(r.pedal?.91:.66),
                (start===q?72:63)+(j===right.length-1?9:0)));
            }
          }
          if(r.pedal&&ev.length>first&&span*spq>.13)ev[first].pedalEnd=time(stop);
        }
        ev.sort((a,b)=>a.t-b.t);
      }
      const heard=new Map(rows.map(r=>[r,new Set()]));
      let w=0;
      for(const e of ev){
        const r=at(e.t);
        if(!active(r,e.inst))continue;
        heard.get(r).add(e.inst);
        e.v=Math.max(1,Math.min(127,Math.round(e.v*r.gain)));
        ev[w++]=e;
      }
      ev.length=w;w=0;
      for(const d of drum){
        const r=at(d.t);
        if(!active(r,'drums'))continue;
        d.v=Math.min(1.25,d.v*r.gain);drum[w++]=d;
      }
      drum.length=w;
      // Supply chord support when a style lacks a requested instrument.
      for(const [i,r] of rows.entries()){
        const stop=rows[i+1]?.q4??len;
        const missing=r.ids.filter(k=>k!=='drums'&&on(k)&&!heard.get(r).has(k));
        if(!missing.length)continue;
        const bounds=[...new Set([...starts,...chords.map(c=>c.q4)].filter(q=>q>=r.q4&&q<stop)),stop].sort((a,b)=>a-b);
        for(let j=0;j<bounds.length-1;j++){
          const q=bounds[j],c=chordAt(q);if(!c)continue;
          const dur=bounds[j+1]-q;
          for(const id of missing){
            const tones=id==='bass'?[36+c.root]:voice(c,id==='strings'?60:53);
            if(id==='wind')tones.splice(1);
            tones.forEach((p,m)=>emit(id,q+m*.016,dur*.89,p,68*r.gain,true,bounds[j+1]));
          }
        }
      }
      if(opts.session.rhythm && opts.session.rhythm!=='off'){
        // Limit changes to the last beat before a lift. Work in score time so
        // the count-in, tempo and irregular measure lengths stay aligned.
        const weight=opts.session.rhythm;
        const bass=ev.filter(e=>e.inst==='bass').sort((a,b)=>a.t-b.t);
        const hits=drum.slice().sort((a,b)=>a.t-b.t);
        let bi=0,di=0;
        for(let i=1;i<rows.length;i++){
          const r=rows[i],prev=rows[i-1],q=r.q4;
          if(!/chorus|interlude/i.test(r.label)||/pre[- ]?chorus/i.test(r.label))continue;
          const bar=starts[r.bar-1],span=q-bar;
          if(!Number.isFinite(span)||span<2*beatQ||q-prev.q4<2*beatQ)continue;
          const big=weight==='bold'||(weight==='natural'&&/final/i.test(r.label));
          const unit=beatQ*spq,down=time(q),from=down-unit;
          while(di<hits.length&&hits[di].t<time(bar)-1e-6)di++;
          const drumIn=opts.drums!==false&&r.ids.includes('drums');
          const prevDrums=prev.ids.includes('drums')&&hits[di]?.t<down;
          const step=unit*(/shuffle|slowrock|jazzpop/.test(style)?1/3:0.5);
          const pickup=down-step;
          if(drumIn){
            const barHits=[];
            for(let j=di;j<hits.length&&hits[j].t<=down+.02;j++)barHits.push(hits[j]);
            const accent=(t,k,v)=>{
              if(!barHits.some(x=>Math.abs(x.t-t)<.025&&(x.k===k||(['tom','snare','rim'].includes(k)&&['tom','snare','rim'].includes(x.k)))))
                drum.push({t,k,v});
            };
            if(prevDrums&&weight!=='light'){
              if(big&&unit>.31)accent(from+(unit-step)*.5,'snare',.49);
              accent(pickup,'tom',big?.91:.68);
            }
            if(weight!=='light')accent(down,'crash',big?.89:.62);
            accent(down,'kick',weight==='light'?.67:.96);
          }
          if(!on('bass')||!prev.ids.includes('bass')||!r.ids.includes('bass'))continue;
          while(bi<bass.length&&bass[bi].t<down-.018)bi++;
          const last=bass[bi-1],first=bass[bi];
          if(!last||last.t<time(bar)-.01||!first||first.t>down+.025)continue;
          first.v=Math.min(122,first.v+(big?9:4));
          if(weight==='light'||last.t>=pickup-.08||step<.09||last.t+last.d<from-.05)continue;
          const chord=chordAt(q-step/spq);
          if(!chord)continue;
          // Select a nearby chord tone moving into the next bass attack.
          const candidates=Score.chordIntervals(chord.q).flatMap(n=>[24,36,48].map(o=>o+chord.root+n))
            .filter(p=>p>=28&&p<=54&&p!==first.p&&Math.abs(first.p-p)<=7)
            .sort((a,b)=>Math.abs(a-first.p)-Math.abs(b-first.p));
          if(!candidates.length)continue;
          last.d=Math.min(last.d,pickup-last.t-.012);
          ev.push({inst:'bass',p:candidates[0],t:pickup,d:step*.78,v:big?88:74});
        }
        ev.sort((a,b)=>a.t-b.t);drum.sort((a,b)=>a.t-b.t);
      }
    }
    // Replace only detected accompaniment parts, before adding score leads.
    if(reference){
      const {tracks,duration}=reference, scale=len/duration;
      const routes=reference.routes;
      const source=routes && Object.keys(routes).length
        ? Object.fromEntries(Object.entries(routes).filter(([k])=>k!=='drums').map(([k,id])=>[id,k]))
        : {piano:'piano',guitar:'guitar',bass:'bass',strings:'other'};
      const parts=Object.keys(source).filter(k=>on(k)&&tracks[source[k]]?.length);
      let write=0;
      for(const e of ev)if(!parts.includes(e.inst))ev[write++]=e;
      ev.length=write;
      for(const inst of parts){
        const last=new Map();
        for(const n of tracks[source[inst]]){
          const q=n.on*scale, stop=Math.min(len,n.off*scale);
          if(!(q>=0&&q<stop))continue;
          let p=n.pitch+tr;
          const c=chordAt(q);
          if(c&&reference.followChords){
            const tones=voice(c,p-6);
            p=tones.reduce((a,b)=>Math.abs(b-p)<Math.abs(a-p)?b:a,p+12);
          }
          if(p<0||p>127)continue;
          const prev=last.get(p);
          if(prev&&prev.t+prev.d>time(q)){
            if(time(q)-prev.t<.035){
              prev.d=Math.max(prev.d,time(stop)-prev.t);
              prev.v=Math.max(prev.v,noteVelocity(n.velocity));
              continue;
            }
            prev.d=time(q)-prev.t;
          }
          const before=ev.length;
          emit(inst,q,stop-q,p,noteVelocity(n.velocity),false);
          if(ev.length>before)last.set(p,ev[before]);
        }
      }
      if(opts.drums!==false&&tracks.drums?.length){
        drum.length=0;
        for(const n of tracks.drums){
          if(n.on<0||n.on>=duration)continue;
          const k=GM_KIT[n.pitch]||'hat';
          drum.push({t:time(n.on*scale),k,v:Math.min(1.25,noteVelocity(n.velocity)/100)});
        }
      }
    }
    // 멜로디 악기 연주
    if (opts.melodyGuide) {
      const mInst = opts.melodyInst && INSTR[opts.melodyInst] ? opts.melodyInst : 'flute';
      for (const n of sc.notes) {
        const before=ev.length;
        emit(mInst,n.q0,n.q1-n.q0,n.pitch+tr,84,false,len,true);
        if(ev.length>before)ev[before].guide=true;
      }
    }
    // 악보 반주 솔로 악기 (멜로디를 한 옥타브 위/하모니 솔로 또는 전주/간주 솔로로 강조)
    if (opts.soloInst && opts.soloInst !== 'none' && INSTR[opts.soloInst]) {
      for (let idx = 0; idx < sc.notes.length; idx++) {
        const n = sc.notes[idx];
        if(isGuitar(opts.soloInst)){
          if(opts.melodyGuide && opts.melodyInst===opts.soloInst)continue;
          const prev=sc.notes[idx-1],next=sc.notes[idx+1];
          const entry=!prev||n.q0-prev.q1>.22, held=n.q1-n.q0>=.9;
          const connected=!entry&&Math.abs(prev.pitch-n.pitch)<=3&&n.pitch!==prev.pitch;
          const strength=entry?95:connected?76:held?89:83;
          const lift=next&&next.q0-n.q1>.15 ? .026:0;
          emit(opts.soloInst,n.q0,Math.max((n.q1-n.q0)*.85,n.q1-n.q0-lift),n.pitch+tr,strength,true,len,true);
        }else if (idx % 2 === 0 || (n.q1 - n.q0) >= 1) {
          emit(opts.soloInst, n.q0, n.q1 - n.q0, n.pitch + tr, 88, true);
        }
      }
    }
    const clicks = []; for (let i = 0; i < countBars * meter; i++) clicks.push({ t: i * beatQ * spq, k: i % meter === 0 ? 'clickHi' : 'click' });
    const dur = time(len) + 2.5;
    return { ev, drum, clicks, dur, countIn, bpm, spq };
  }

  // Loop only the generated, sustained instruments; real FluidR3 recordings
  // are not altered. The fast renderer crossfades the seam.
  function sustainLoop(key,inst,buf,rate,seconds) {
    if(!inst?.builtin||!['strings','accordion','wind','flute'].includes(key)||seconds*rate<=buf.duration-.42)return null;
    const start=Math.round(buf.sampleRate*.55),end=Math.round((buf.duration-.5)*buf.sampleRate),fade=Math.round(buf.sampleRate*.06);
    return end-start>fade*2?{start,end,fade}:null;
  }
  const TOM_HZ={floorLow:79,floorHigh:94,tom:110,tomMid:126,tomHigh:146,tomTop:168};
  const GM_KIT={
    35:'kick',36:'kick',37:'rim',38:'snare',40:'snare',
    41:'floorLow',43:'floorHigh',45:'tom',47:'tomMid',48:'tomHigh',50:'tomTop',
    49:'crash',57:'crash'
  };
  function drumHit(ctx,out,t,k,vel=1){
    if(!(vel>0))return;
    const sr=ctx.sampleRate, seconds=k==='crash'?1.2:k==='hat' ? .12:k==='kick'||TOM_HZ[k] ? .5:.31;
    const b=ctx.createBuffer(1,Math.ceil(sr*seconds),sr), mono=b.getChannelData(0);
    drumFast(mono,new Float32Array(mono.length),sr,0,k,vel,1,t);
    const src=ctx.createBufferSource();src.buffer=b;src.connect(out);src.start(t);
  }
  function guitarTouches(events,opts={}){
    const cue=(opts.sessionPrompt||'').toLowerCase().replace(/\s+/g,'');
    const bendOff=/벤딩(?:은|을)?(?:없이|제외|금지|빼)|(?:no|without)bend/.test(cue);
    const bendOn=!bendOff&&/벤딩|bend/.test(cue);
    const vibratoOff=/비브라토(?:는|를)?(?:없이|제외|금지|빼)|(?:no|without)vibrato/.test(cue);
    const wide=/깊은비브라토|넓은비브라토|widevibrato/.test(cue);
    const touches=new Map(),last={};
    for(const e of events.filter(n=>isGuitar(n.inst)).sort((a,b)=>a.t-b.t)){
      const prev=last[e.inst],gap=prev?e.t-prev.t-prev.d:Infinity;
      const distance=prev?prev.p-e.p:0;
      const linked=!!e.lead&&!!prev?.guide===!!e.guide&&gap>=-.03&&gap<.065&&Math.abs(distance)<=4&&distance!==0;
      const electric=e.inst==='eguitar', strength=noteVelocity(e.v)/127;
      const cycle=Math.sin(e.p*1.53+e.t*16.17);
      const expressive=electric&&e.lead&&!e.guide;
      const sustained=expressive&&e.d>=.48;
      // Approach the written pitch from below. Never bend rhythm chords or the score guide.
      const bend=sustained&&!bendOff&&(!linked||bendOn&&distance<0)&&(bendOn||(!prev||gap>.18)&&e.v>=85);
      const rise=Math.min(.21,e.d*.31);
      touches.set(e,{
        bend:bend?(bendOn?100:35):0,rise,
        delay:sustained?Math.min(.44,e.d*.42):.19,
        attack:linked ? .014:e.lead ? .002:.001,
        cutoff:(electric?2200:3200)+(linked?1400:7800)*strength*strength+340*cycle,
        slide:bend?0:linked?distance*(electric?13:6):strength*4,
        depth:e.lead&&e.d>.34&&!(electric&&vibratoOff)?(electric?(expressive&&wide?29:14):5)*(1+.22*cycle):0,
        speed:5.1+.42*cycle,
        gain:linked ? .93:1+.035*cycle
      });
      if(e.lead)last[e.inst]=e;
    }
    return touches;
  }
  // Render each attack independently; the shared decoded sample stays untouched.
  async function performanceSample(inst,e,ctx,touch){
    const original=await sample(inst,e.p,ctx,e);
    if(!touch)return original;
    const {buf,rate}=original,sr=ctx.sampleRate,channels=buf.numberOfChannels;
    const len=Math.ceil(Math.min(e.d+.32,buf.length/(rate*sr))*sr);
    if(len<3)return original;
    const out=new AudioBuffer({length:len,sampleRate:sr,numberOfChannels:channels});
    const alpha=1-Math.exp(-2*Math.PI*touch.cutoff/sr);
    for(let c=0;c<channels;c++){
      const src=buf.getChannelData(c),dst=out.getChannelData(c);
      let pos=0,smooth=0,step=rate;
      for(let i=0;i<len&&pos<buf.length-1;i++){
        if((i&31)===0){
          const t=i/sr,age=Math.max(0,t-touch.delay);
          const vib=touch.depth*Math.min(1,age/.17)*Math.sin(2*Math.PI*touch.speed*age+.15*Math.sin(13*age));
          const u=touch.bend?Math.min(1,t/touch.rise):1;
          const bend=touch.bend*(1-u)*(1-u)*(1+2*u);
          step=rate*2**((touch.slide*Math.exp(-t/.015)+vib-bend)/1200);
        }
        const j=Math.floor(pos),v=src[j]+(src[j+1]-src[j])*(pos-j);
        smooth+=alpha*(v-smooth);
        dst[i]=smooth*touch.gain*Math.min(1,i/(sr*touch.attack),(len-i)/96,(buf.length-pos)/(96*rate));
        pos+=step;
      }
    }
    return {buf:out,rate:1};
  }
  async function renderAccomp(A, opts, onp) {
    const SR = 44100, ctx = new OfflineAudioContext(2, Math.ceil(A.dur * SR), SR);
    const insts = [...new Set(A.ev.map(e => e.inst))];
    const mode = opts.synthMode || 'auto';
    for (let i = 0; i < insts.length; i++) { onp && onp(`악기 준비: ${INSTR[insts[i]].label}`, i / insts.length); await loadInstrument(insts[i], null, mode); }
    const master = ctx.createGain(); master.gain.value = 0.85; master.connect(ctx.destination);
    const rv = ctx.createConvolver(); { const n = SR * 1.8, b = ctx.createBuffer(2, n, SR); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.5); } rv.buffer = b; }
    const rvg = ctx.createGain(); rvg.gain.value = 0.20; rv.connect(rvg); rvg.connect(master);
    const PAN = { piano: -0.15, epiano: -0.2, guitar: 0.32, eguitar: -0.35, strings: 0.0, bass: 0, wind: 0.18, flute: 0.1, accordion: -0.3, percussion: 0.28 };
    const GAIN = { piano: 1.05, epiano: 0.95, guitar: 0.9, eguitar: 0.95, strings: 0.65, bass: 1.25, wind: 0.9, flute: 0.9, accordion: 0.7, percussion: 0.85 };
    const busses = {};
    for (const k of insts) { const g = ctx.createGain(); g.gain.value = (GAIN[k] || 0.9) * (opts.vol?.[k] ?? 1); const p = ctx.createStereoPanner(); p.pan.value = PAN[k] ?? 0; g.connect(p); p.connect(master); p.connect(rv); busses[k] = g; }
    const touches=guitarTouches(A.ev,opts);
    let i = 0;
    for (const e of A.ev) {
      const { buf, rate } = await performanceSample(cache[e.inst],e,ctx,touches.get(e));
      const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
      const loop=sustainLoop(e.inst,cache[e.inst],buf,rate,e.d);
      if(loop){s.loop=true;s.loopStart=loop.start/buf.sampleRate;s.loopEnd=loop.end/buf.sampleRate;}
      const g = ctx.createGain(); const vel = (noteVelocity(e.v) / 127) ** 1.4, rel = e.inst === 'strings' || e.inst === 'accordion' || e.inst === 'wind' ? 0.5 : 0.25;
      g.gain.setValueAtTime(vel, e.t); g.gain.setValueAtTime(vel, e.t + e.d); g.gain.exponentialRampToValueAtTime(0.0005, e.t + e.d + rel);
      s.connect(g); g.connect(busses[e.inst]); s.start(e.t); s.stop(e.t + e.d + rel + 0.05);
      if ((++i & 255) === 0) { onp && onp('반주 만드는 중', 0.5 + 0.3 * i / A.ev.length); await DSP.sleep0(); }
    }
    const dg = ctx.createGain(); dg.gain.value = 0.78 * (opts.vol?.drums ?? 1); dg.connect(master);
    for (const d of A.drum) drumHit(ctx, dg, d.t, d.k, drumLevel(d.v));
    if (opts.clicksInMix) for (const c of A.clicks) drumHit(ctx, dg, c.t, c.k);
    onp && onp('반주 녹음(렌더링) 중', 0.85);
    return await ctx.startRendering();
  }

  function biquad(type, f0, Q, sr) {
    const w = 2 * Math.PI * f0 / sr, c = Math.cos(w), s = Math.sin(w), a = s / (2 * Q); let b0, b1, b2;
    if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; } else { b0 = a; b1 = 0; b2 = -a; }
    const a0 = 1 + a; return [b0 / a0, b1 / a0, b2 / a0, (-2 * c) / a0, (1 - a) / a0];
  }
  const expEnv = (v0, v1, t, T) => t >= T ? v1 : v0 * Math.pow(v1 / v0, t / T);
  function drumFast(L, R, sr, t, k, vel, gain, stamp=t) {
    if(!(vel>0)||!gain)return;
    const i0 = Math.round(t * sr); if (i0 >= L.length) return;
    const put = (i, v) => { const j = i0 + i; if (j >= 0 && j < L.length) { L[j] += v * gain; R[j] += v * gain; } };
    let seed=(Math.round(stamp*sr)^0x357fa31^k.charCodeAt(0))>>>0;
    const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1);
    if(k==='kick'||k==='snare'||k==='hat'){
      const kick=k==='kick',snare=k==='snare';
      const n=Math.round((kick ? .48:snare ? .30:.115)*sr);
      let phase=0,lp=0,body=0;
      const detune=1+.012*noise(), hard=Math.min(1,vel);
      for(let i=0;i<n;i++){
        const sec=i/sr,x=noise();
        lp+=.54*(x-lp);body+=.105*(x-body);
        let y;
        if(kick){
          phase+=2*Math.PI*(49+102*Math.exp(-sec/.016)+35*Math.exp(-sec/.003))/sr;
          y=.77*Math.sin(phase)*Math.exp(-sec/.084)+.14*Math.sin(2*phase)*Math.exp(-sec/.04)
            +(.25+.36*hard)*(lp-body)*Math.exp(-sec/.007);
        }else if(snare){
          phase+=2*Math.PI*detune*(181+46*Math.exp(-sec/.014))/sr;
          y=(.32*Math.sin(phase)+.14*Math.sin(phase*1.72))*Math.exp(-sec/.041)
            +(.67*lp-.67*body+.17*(x-lp))*Math.exp(-sec/.055)
            +.22*hard*x*Math.exp(-sec/.005);
        }else{
          phase+=2*Math.PI*detune*6150/sr;
          y=(.137*(x-lp)+.033*(Math.sin(phase)+Math.sin(phase*1.382)+Math.sin(phase*1.89)))
            *Math.exp(-sec/(.013+.008*hard));
        }
        put(i,y*vel*Math.min(1,sec/.00065,(n-i)/64));
      }
      return;
    }
    if (k === 'click' || k === 'clickHi') { const f = k === 'clickHi' ? 1760 : 1320, n = Math.round(0.08 * sr); for (let i = 0; i < n; i++) { const tt = i / sr; put(i, Math.sin(2 * Math.PI * f * tt) * expEnv(0.5, 0.001, tt, 0.06)); } return; }
    const tomHz=TOM_HZ[k];
    if (tomHz) {
      const hard=Math.min(1,vel), base=tomHz*(1+.009*noise());
      const n=Math.round(.5*sr);
      let phase=0, skin=0;
      for(let i=0;i<n;i++){
        const sec=i/sr, x=noise();
        skin+=.46*(x-skin);
        phase+=2*Math.PI*base*(1+(.23+.28*hard)*Math.exp(-sec/.023))/sr;
        const body=.56*Math.sin(phase)*Math.exp(-sec/.104)
          +.18*Math.sin(phase*1.59)*Math.exp(-sec/.055)
          +.09*hard*Math.sin(phase*2.14)*Math.exp(-sec/.032);
        const stick=(.12+.32*hard)*(x-skin)*Math.exp(-sec/.006);
        put(i,(body+stick)*vel*Math.min(1,sec/.0008,(n-i)/64));
      }
      return;
    }
    let co, g0, T;
    if (k === 'crash') { co = biquad('highpass', Math.min(4600, sr * .4), .8, sr); g0 = .24 * vel; T = 1.05; }
    else if (k === 'rim') { co = biquad('bandpass', 1800, 3, sr); g0 = 0.4 * vel; T = 0.08; }
    else { co = biquad('bandpass', 1500, 0.7, sr); g0 = 0.5 * vel; T = 0.18; }
    const n = Math.round(Math.min(k === 'crash' ? 1.2 : 0.3, T * 1.6) * sr); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const x = noise(), y = co[0] * x + co[1] * x1 + co[2] * x2 - co[3] * y1 - co[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; put(i, y * expEnv(g0, 0.001, i / sr, T)); }
  }
  // Check actual attacks, not rests, count-in or the reverb tail.
  function checkPlayback(buf,A,opts){
    const sr=buf.sampleRate,L=buf.getChannelData(0),R=buf.numberOfChannels>1?buf.getChannelData(1):L;
    const audible=new Uint8Array(Math.ceil(L.length/sr));
    for(let i=0;i<L.length;i++){
      if(!Number.isFinite(L[i])||!Number.isFinite(R[i]))throw Error('편곡 소리 데이터 오류');
      if(Math.abs(L[i])>1e-7||Math.abs(R[i])>1e-7)audible[Math.floor(i/sr)]=1;
    }
    const missing=t=>!audible[Math.floor(t)]&&!audible[Math.floor(t+.25)];
    if(A.ev.some(e=>!A.stemAudio?.[e.inst]&&(opts.vol?.[e.inst]??1)>0&&missing(e.t))||
       (!A.stemAudio?.drums&&(opts.vol?.drums??1)>0&&A.drum.some(e=>drumLevel(e.v)>0&&missing(e.t))))
      throw Error('연주 구간에 소리가 없습니다.');
    return buf;
  }
  async function renderAccompFast(A,opts,onp){
    if(!A.stemAudio)return renderVirtual(A,opts,onp);
    // Stem exports also carry the arrangement metadata. Mix only requested parts.
    const active=new Set(A.ev.map(e=>e.inst));
    if(A.drum.length)active.add('drums');
    const live=Object.keys(A.stemAudio).filter(id=>active.has(id));
    if(!live.length)return renderVirtual(A,opts,onp);
    const virtual={...A,ev:A.ev.filter(e=>!live.includes(e.inst)),drum:live.includes('drums')?[]:A.drum};
    const sr=44100,offset=Math.round(A.countIn*sr);
    const out=virtual.ev.length||virtual.drum.length||opts.clicksInMix
      ?await renderVirtual(virtual,opts,onp)
      :new AudioBuffer({length:Math.ceil(A.dur*sr),numberOfChannels:2,sampleRate:sr});
    for(const [i,id] of live.entries()){
      onp?.('원곡 연주 불러오는 중 · '+(INSTR[id]?.label||'드럼'),i/live.length);
      const files=A.stemAudio[id];
      for(const file of Array.isArray(files)?files:[files]){
      const buf=await DSP.decodeFile(file,sr);
      const gain=opts.vol?.[id]??1;
      for(let c=0;c<2;c++){
        const src=buf.getChannelData(Math.min(c,buf.numberOfChannels-1)),dst=out.getChannelData(c);
        const n=Math.min(src.length,dst.length-offset);
        for(let j=0;j<n;j++)dst[offset+j]+=src[j]*gain;
      }
      }
    }
    if(opts.dry){
      for(let c=0;c<2;c++)for(const v of out.getChannelData(c))
        if(!Number.isFinite(v)||Math.abs(v)>1)throw Error('원곡 트랙 음량을 낮춰 주세요.');
    }
    return out;
  }
  async function renderVirtual(A,opts,onp){
    if(opts.dry)return renderSamples(A,opts,onp);
    try{
      return checkPlayback(await renderSamples(A,opts,onp),A,opts);
    }catch(error){
      if(error instanceof RangeError)throw error;
      onp?.('내장 악기로 소리 복구 중',0);
      return checkPlayback(await renderSamples(A,{...opts,synthMode:'builtin'},onp,true),A,opts);
    }
  }
  async function renderSamples(A, opts, onp, direct=false) {
    const SR = 44100, N = Math.ceil(A.dur * SR);
    const insts = [...new Set(A.ev.map(e => e.inst))];
    const mode = opts.synthMode || 'auto';
    for (let i = 0; i < insts.length; i++) {
      onp && onp(`악기 준비: ${INSTR[insts[i]].label}`, i / insts.length * 0.3);
      await loadInstrument(insts[i], null, mode);
    }
    const dctx = new OfflineAudioContext(2, 1, SR);
    const PAN = { piano: -0.15, epiano: -0.2, guitar: 0.32, eguitar: -0.35, strings: 0.0, bass: 0, wind: 0.18, flute: 0.1, accordion: -0.3, percussion: 0.28 };
    const GAIN = { piano: 1.05, epiano: 0.95, guitar: 0.9, eguitar: 0.95, strings: 0.65, bass: 1.25, wind: 0.9, flute: 0.9, accordion: 0.7, percussion: 0.85 };
    const L = new Float32Array(N), R = new Float32Array(N);
    const touches=guitarTouches(A.ev,opts);
    let i = 0;
    for (const e of A.ev) {
      const { buf, rate } = await performanceSample(cache[e.inst],e,dctx,touches.get(e));
      const ch0 = buf.getChannelData(0), ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
      const bus = (GAIN[e.inst] || 0.9) * (opts.vol?.[e.inst] ?? 1), th = ((opts.dry ? 0 : (PAN[e.inst] ?? 0)) + 1) * Math.PI / 4;
      const vel = (noteVelocity(e.v) / 127) ** 1.4, rel = e.inst === 'strings' || e.inst === 'accordion' || e.inst === 'wind' ? 0.5 : 0.25;
      const pan = opts.dry ? 0 : (PAN[e.inst] ?? 0), x = (pan <= 0 ? pan + 1 : pan) * Math.PI / 2, gl = Math.cos(x), gr = Math.sin(x);
      const loop=sustainLoop(e.inst,cache[e.inst],buf,rate,e.d+rel);
      const i0 = Math.round(e.t * SR), requested=Math.round((e.d + rel + 0.05) * SR);
      const len=loop?requested:Math.min(requested,Math.floor((ch0.length-1)/rate));
      const sus = e.d * SR, decay = rel * SR, k = Math.log(0.0005 / vel);
      const tone=cache[e.inst]?.builtin&&['piano','epiano','guitar','eguitar','bass'].includes(e.inst);
      const alpha=tone?1-Math.exp(-2*Math.PI*(1800+11500*(noteVelocity(e.v)/127)**2)/SR):1;
      let p=0,la=0,lb=0;
      const at=(ch,q)=>{const x=q|0,f=q-x;return ch[x]+(ch[x+1]-ch[x])*f;};
      for (let n = 0; n < len; n++) {
        const j = i0 + n; if (j >= N) break; if (j < 0) continue;
        if(loop&&p>=loop.end)p=loop.start+loop.fade+(p-loop.end);
        let a=at(ch0,p),b=at(ch1,p);
        if(loop&&p>=loop.end-loop.fade){
          const x=(p-(loop.end-loop.fade))/loop.fade,q=loop.start+x*loop.fade;
          a=a*(1-x)+at(ch0,q)*x;b=b*(1-x)+at(ch1,q)*x;
        }
        p+=rate;
        la+=alpha*(a-la);lb+=alpha*(b-lb);a=la;b=lb;
        const env = n <= sus ? vel : (n - sus >= decay ? 0.0005 : vel * Math.exp(k * (n - sus) / decay));
        a *= env * bus; b *= env * bus;
        if (buf.numberOfChannels === 1) { L[j] += a * Math.cos(th); R[j] += a * Math.sin(th); }
        else if (pan <= 0) { L[j] += a + b * gl; R[j] += b * gr; } else { L[j] += a * gl; R[j] += b + a * gr; }
      }
      if ((++i & 127) === 0) { onp && onp('반주 만드는 중', 0.3 + 0.5 * i / A.ev.length); await DSP.sleep0(); }
    }
    // Dry stem: no generated hall reverb, limiter, saturation or mixer effects.
    // Apply identical fixed headroom to all tracks instead of normalizing separately.
    if (opts.dry) {
      const out = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: SR });
      const OL = out.getChannelData(0), OR = out.getChannelData(1);
      OL.set(L); OR.set(R);
      const gain = 0.78 * (opts.vol?.drums ?? 1);
      for (const d of A.drum) drumFast(OL, OR, SR, d.t, d.k, drumLevel(d.v), gain);
      for (let n=0; n<N; n++) {
        OL[n] *= 0.25; OR[n] *= 0.25;
        if (!Number.isFinite(OL[n]) || !Number.isFinite(OR[n]) || Math.abs(OL[n]) > 1 || Math.abs(OR[n]) > 1)
          throw new Error('Dry 스템 레벨이 너무 높아요. 악기 음량을 낮추고 다시 만들어 주세요.');
      }
      return out;
    }
    if(direct){
      const out=new AudioBuffer({length:N,numberOfChannels:2,sampleRate:SR});
      const gain=.78*(opts.vol?.drums??1);
      for(const d of A.drum)drumFast(L,R,SR,d.t,d.k,drumLevel(d.v),gain);
      if(opts.clicksInMix)for(const c of A.clicks)drumFast(L,R,SR,c.t,c.k,1,gain);
      for(let j=0;j<N;j++){L[j]=Math.tanh(L[j]*.85);R[j]=Math.tanh(R[j]*.85);}
      out.copyToChannel(L,0);out.copyToChannel(R,1);
      return out;
    }
    onp && onp('스튜디오 홀 잔향 넣는 중', 0.82); await DSP.sleep0();
    const rctx = new OfflineAudioContext(2, N, SR);
    const src = rctx.createBuffer(2, N, SR); src.copyToChannel(L, 0); src.copyToChannel(R, 1);
    const s = rctx.createBufferSource(); s.buffer = src;
    const rv = rctx.createConvolver(); { const n = SR * 2.0, b = rctx.createBuffer(2, n, SR); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let q = 0; q < n; q++) d[q] = (Math.random() * 2 - 1) * Math.pow(1 - q / n, 3.2); } rv.buffer = b; }
    const rvg = rctx.createGain(); rvg.gain.value = 0.20; s.connect(rv); rv.connect(rvg); rvg.connect(rctx.destination); s.start(0);
    const wet = await rctx.startRendering();
    const WL = wet.getChannelData(0), WR = wet.getChannelData(1);
    const out = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: SR }), OL = out.getChannelData(0), OR = out.getChannelData(1);
    for (let n = 0; n < N; n++) { OL[n] = L[n] + WL[n]; OR[n] = R[n] + WR[n]; }
    onp && onp('드럼·퍼커션 믹싱 중', 0.92);
    const dGain = 0.78 * (opts.vol?.drums ?? 1);
    for (const d of A.drum) drumFast(OL, OR, SR, d.t, d.k, drumLevel(d.v), dGain);
    if (opts.clicksInMix) for (const c of A.clicks) drumFast(OL, OR, SR, c.t, c.k, 1, dGain);
    for (let n = 0; n < N; n++) { OL[n] = Math.tanh(OL[n] * 0.85); OR[n] = Math.tanh(OR[n] * 0.85); }
    return out;
  }

  function clickBuffer(A) {
    const SR = 44100, ctx = new OfflineAudioContext(2, Math.ceil((A.countIn + 0.2) * SR), SR);
    for (const c of A.clicks) drumHit(ctx, ctx.destination, c.t, c.k);
    return ctx.startRendering();
  }

  // ---------- guide voice: 고도화된 포먼트 + 지연 비브라토 + 숨소리 레이어
  const V = { a: [800, 1250, 2600], eo: [600, 1000, 2500], o: [450, 800, 2500], u: [350, 750, 2400], eu: [380, 1500, 2400], i: [300, 2300, 3000], e: [500, 1900, 2600], ae: [650, 1750, 2550], l: [350, 1300, 2800], n: [280, 1500, 2600] };
  const MED = [['a', 'a'], ['ae', 'ae'], ['i', 'a'], ['i', 'ae'], ['eo', 'eo'], ['e', 'e'], ['i', 'eo'], ['i', 'e'], ['o', 'o'], ['u', 'a'], ['u', 'ae'], ['o', 'e'], ['i', 'o'], ['u', 'u'], ['u', 'eo'], ['u', 'e'], ['u', 'i'], ['i', 'u'], ['eu', 'eu'], ['eu', 'i'], ['i', 'i']];
  function jamo(s) { const c = s ? s.codePointAt(0) - 0xAC00 : -1; if (c < 0 || c > 11171) return null; return { ini: Math.floor(c / 588), med: Math.floor((c % 588) / 28), fin: c % 28 }; }
  const INI = [
    { k: 'stop', f: 1800, d: 0.025 }, { k: 'stop', f: 1800, d: 0.015, tense: 1 }, { k: 'nasal', d: 0.06 }, { k: 'stop', f: 4000, d: 0.025 }, { k: 'stop', f: 4000, d: 0.015, tense: 1 },
    { k: 'liquid', d: 0.045 }, { k: 'nasal', d: 0.06, m: 1 }, { k: 'stop', f: 900, d: 0.02 }, { k: 'stop', f: 900, d: 0.012, tense: 1 }, { k: 'fric', f: 5000, d: 0.09 },
    { k: 'fric', f: 5000, d: 0.12, tense: 1 }, { k: 'none' }, { k: 'affr', f: 3200, d: 0.06 }, { k: 'affr', f: 3200, d: 0.045, tense: 1 }, { k: 'affr', f: 3200, d: 0.09, asp: 1 },
    { k: 'stop', f: 1800, d: 0.07, asp: 1 }, { k: 'stop', f: 4000, d: 0.07, asp: 1 }, { k: 'stop', f: 900, d: 0.07, asp: 1 }, { k: 'h', d: 0.07 }];
  const FIN_NASAL = new Set([4, 5, 6, 10, 16, 21]), FIN_LIQ = new Set([8, 9, 11, 12, 13, 15]), FIN_STOP = new Set([1, 2, 3, 7, 14, 17, 18, 19, 20, 22, 23, 24, 25, 26, 27]);

  async function renderGuideVoice(sc, A, opts, onp) {
    const SR = 44100, ctx = new OfflineAudioContext(1, Math.ceil(A.dur * SR), SR), tr = opts.transpose || 0;
    const out = ctx.createGain(); out.gain.value = 0.65; out.connect(ctx.destination);
    const med = sc.notes.length ? DSP.median(sc.notes.map(n => n.pitch)) : 60;
    const target = opts.voiceType === 'female' ? 67 : 57;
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
      const src = ctx.createOscillator(); src.type = 'sawtooth';
      if (cont && lastPitch) { src.frequency.setValueAtTime(lastPitch, t0); src.frequency.exponentialRampToValueAtTime(f0, t0 + 0.07); }
      else { src.frequency.setValueAtTime(f0 * 0.985, t0); src.frequency.linearRampToValueAtTime(f0, t0 + 0.06); }
      const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
      const vg = ctx.createGain();
      vg.gain.setValueAtTime(0, t0);
      vg.gain.setValueAtTime(0, t0 + Math.min(0.16, d * 0.35));
      vg.gain.linearRampToValueAtTime(f0 * 0.014, t0 + Math.min(0.55, d));
      vib.connect(vg); vg.connect(src.frequency);
      const env = ctx.createGain(); const atk = cont ? 0.015 : 0.035;
      const endV = FIN_STOP.has(fin) ? d * 0.8 : d;
      env.gain.setValueAtTime(0.0001, t0); env.gain.exponentialRampToValueAtTime(1, t0 + atk); env.gain.setValueAtTime(1, t0 + endV * 0.82); env.gain.exponentialRampToValueAtTime(0.0001, t0 + endV);
      const pre = ctx.createBiquadFilter(); pre.type = 'lowpass'; pre.frequency.value = 3900; src.connect(pre);
      noise(t0, Math.min(d, endV), 'bandpass', 2400, 0.8, 0.045, env);
      const sum = ctx.createGain(), vowelG = ctx.createGain(); sum.connect(vowelG); vowelG.connect(env);
      const startF = ini.k === 'liquid' ? V.l : V[v0], endF = V[v1], glideAt = t0 + (ini.k === 'liquid' ? 0.05 : 0) + (v0 !== v1 ? 0.09 : 0.001);
      const finF = FIN_LIQ.has(fin) ? V.l : null;
      startF.forEach((F, q) => {
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = F / [80, 100, 140][q];
        bp.frequency.setValueAtTime(F, t0); bp.frequency.linearRampToValueAtTime(endF[q], glideAt);
        if (finF) { bp.frequency.setValueAtTime(endF[q], t0 + d * 0.75); bp.frequency.linearRampToValueAtTime(finF[q], t0 + d * 0.88); }
        const g = ctx.createGain(); g.gain.value = [1.0, 0.55, 0.25][q] * 3; pre.connect(bp); bp.connect(g); g.connect(sum);
      });
      if (ini.k === 'nasal') { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = ini.m ? 300 : 380; const ng = ctx.createGain(); ng.gain.setValueAtTime(0.9, t0); ng.gain.setValueAtTime(0.9, t0 + ini.d); ng.gain.linearRampToValueAtTime(0, t0 + ini.d + 0.03); pre.connect(lp); lp.connect(ng); ng.connect(env); vowelG.gain.setValueAtTime(0.1, t0); vowelG.gain.setValueAtTime(0.1, t0 + ini.d); vowelG.gain.linearRampToValueAtTime(1, t0 + ini.d + 0.03); }
      if (FIN_NASAL.has(fin)) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; const ng = ctx.createGain(); ng.gain.setValueAtTime(0, t0); ng.gain.setValueAtTime(0, t0 + d * 0.65); ng.gain.linearRampToValueAtTime(0.8, t0 + d * 0.75); pre.connect(lp); lp.connect(ng); ng.connect(env); vowelG.gain.setValueAtTime(1, t0 + d * 0.65); vowelG.gain.linearRampToValueAtTime(0.15, t0 + d * 0.75); }
      env.connect(out);
      src.start(t0); src.stop(t0 + d + 0.02); vib.start(t0); vib.stop(t0 + d + 0.02);
      if (!cont) {
        if (ini.k === 'fric') noise(Math.max(0, t0 - ini.d), ini.d + 0.01, 'highpass', ini.f, 0.7, ini.tense ? 0.3 : 0.22);
        else if (ini.k === 'affr') { noise(Math.max(0, t0 - ini.d), 0.012, 'bandpass', ini.f, 1, 0.35); noise(Math.max(0, t0 - ini.d + 0.01), ini.d, 'bandpass', ini.f, 1.2, ini.asp ? 0.22 : 0.15); }
        else if (ini.k === 'stop') { noise(Math.max(0, t0 - ini.d), 0.012, 'bandpass', ini.f, 1.5, ini.tense ? 0.45 : 0.3); if (ini.asp) noise(Math.max(0, t0 - ini.d + 0.012), ini.d, 'bandpass', V[v1][1], 1.5, 0.18); }
        else if (ini.k === 'h') noise(Math.max(0, t0 - ini.d), ini.d + 0.01, 'bandpass', V[v1][1], 1.2, 0.2);
      }
      lastVowel = v1; lastPitch = f0; sung++;
      if ((++i & 63) === 0) { onp && onp('가이드 보컬 합성 중 (포먼트+비브라토)', k / notes.length); await DSP.sleep0(); }
    }
    const b = await ctx.startRendering();
    b.stats = { ...stats, sung };
    return b;
  }

  const REC_WORKLET = `class R extends AudioWorkletProcessor{constructor(){super();this.on=false;this.port.onmessage=e=>{this.on=e.data==='start'?true:e.data==='stop'?false:this.on}}process(i){if(this.on&&i[0]&&i[0][0]){this.port.postMessage({t:currentTime,d:i[0][0].slice(0)})}return true}}registerProcessor('cham-rec',R)`;
  function micSupport() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { ok: false, why: '이 브라우저(또는 이 화면)에서는 마이크를 쓸 수 없어요.' };
    return { ok: true };
  }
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
    const offset = (t0 - (firstT ?? t0)) + lat;
    const skip = Math.max(0, Math.round(offset * 44100));
    const trimmed = rec.subarray(skip);
    const out = new AudioBuffer({ length: Math.max(1, trimmed.length), sampleRate: 44100, numberOfChannels: 1 }); if (trimmed.length) out.copyToChannel(trimmed, 0);
    await ctx.close();
    return { recBuf: out, latency: lat, autoLat, captured: n / 44100 };
  }
  return { installSamples, INSTR, STYLES, arrange, checkPlayback, sustainLoop, renderAccomp, renderAccompFast, clickBuffer, renderGuideVoice, record, micSupport, loadInstrument };
})();



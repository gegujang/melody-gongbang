const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs=require('node:fs');
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
  try {
    await require('../ace-studio/tests/applio-auth-browser.cjs')(browser);
    await require('../ace-studio/tests/voice-progress-browser.cjs')(browser);
    await require('./beta-browser.cjs')(browser);
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:8765/#workshop', {waitUntil:'load'});
    await page.waitForFunction(() => typeof App !== 'undefined' && typeof AnnieEditor !== 'undefined' && window.__cham?.ready === true);
    assert.match(await page.title(), /멜로디공방/);
    // Manual stems: real audio decoding and MIDI/ZIP through the score UI.
    const diagnosticWav=freq=>{
      const rate=22050,n=rate*2,b=Buffer.alloc(44+n*2);
      b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
      for(let i=0;i<n;i++)if(i>rate*.3&&i<rate*1.4)b.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*freq*i/rate)),44+2*i);
      return b;
    };
    const batch=page.locator('#stem-midi-web');
    await batch.locator(':scope > summary').click();
    await batch.locator('[data-web-model]').selectOption('two');
    await batch.locator('details summary').click();
    await batch.locator('[data-model-file]').setInputFiles({name:'wrong.onnx',mimeType:'application/octet-stream',buffer:Buffer.from('wrong model')});
    await batch.locator('[data-install]').click();
    await page.waitForFunction(()=>document.querySelector('#stem-midi-web [data-status]').textContent.includes('67MB'));
    await batch.locator('details summary').click();
    await batch.locator('[data-show=midi]').click();
    await batch.locator('[data-stems]').setInputFiles([{name:'Bass.wav',mimeType:'audio/wav',buffer:diagnosticWav(55)},{name:'Piano.wav',mimeType:'audio/wav',buffer:diagnosticWav(261.6256)}]);
    await batch.locator('[data-manual]').click();
    assert.match(await batch.locator('[data-status]').textContent(),/사용 권한/);
    await batch.locator('[data-consent]').check();
    await batch.locator('[data-bpm]').fill('120');
    await batch.locator('[data-manual]').click();
    await page.waitForFunction(()=>document.querySelector('#stem-midi-web [data-status]').textContent.includes('변환 완료'));
    const batchFiles=await batch.evaluate(async el=>{
      const read=async name=>new Uint8Array(await (await fetch(el.querySelector('a[download="'+name+'"]').href)).arrayBuffer());
      const midi=await read('All_Tracks.mid'),zip=await read('Stem_MIDI.zip');
      return {tracks:midi[11],header:String.fromCharCode(...midi.slice(0,4)),zip:[...zip.slice(0,4)],count:el.querySelectorAll('a[download]').length};
    });
    assert.deepEqual(batchFiles,{tracks:3,header:'MThd',zip:[80,75,3,4],count:6});
    // Six-stem worker contract: exercise the real UI, WAV export and MIDI
    // reuse without a costly live model download. This mock is not a quality test.
    await page.route('**/stem-six-worker.js*',route=>route.fulfill({contentType:'application/javascript',body:`self.onmessage=e=>{const {L,R}=e.data;const rows=['Drums','Bass','Other','Vocals','Guitar','Piano'].map((label,i)=>({label,L:new Float32Array(L),R:new Float32Array(R)}));self.postMessage({type:'done',rows},rows.flatMap(r=>[r.L.buffer,r.R.buffer]));};`}));
    await batch.locator('[data-show=split]').click();
    await batch.locator('[data-web-model]').selectOption('six');
    await batch.locator('[data-source]').setInputFiles({name:'six-diagnostic.wav',mimeType:'audio/wav',buffer:diagnosticWav(261.6256)});
    await batch.locator('[data-split]').click();
    await page.waitForFunction(()=>document.querySelector('#stem-midi-web [data-status]').textContent.includes('분리 완료'));
    assert.equal(await batch.locator('a[download$=".wav"]').count(),6);
    await batch.locator('[data-show=midi]').click();
    await batch.locator('[data-resume]').click();
    await page.waitForFunction(()=>document.querySelector('#stem-midi-web [data-status]').textContent.includes('변환 완료'),null,{timeout:60000});
    assert.equal(await batch.locator('a[download$=".mid"]').count(),6);
    assert.equal(await batch.evaluate(async e=>new Uint8Array(await (await fetch(e.querySelector('a[download="All_Tracks.mid"]').href)).arrayBuffer())[11]),6);
    await batch.locator('[data-show=drum]').click();
    await batch.locator('[data-drum-inputs] input').first().setInputFiles({name:'Kick.wav',mimeType:'audio/wav',buffer:diagnosticWav(90)});
    await batch.locator('[data-drum-midi]').click();
    await page.waitForFunction(()=>document.querySelector('#stem-midi-web [data-status]').textContent.includes('드럼 파트 MIDI 완료'));
    assert.equal(await batch.locator('a[download="Kick.mid"]').count(),1);
    assert.equal(await batch.locator('a[download="Drum_Kit.mid"]').count(),1);
    await page.unroute('**/stem-six-worker.js*');
    await batch.locator(':scope > summary').click();
    // Korean word normalization, instrumental gaps, and exported lyric text.
    const lyricTiming = await page.evaluate(() => {
      const notes=[{on:0,off:.5,pitch:60},{on:2,off:2.4,pitch:62},{on:2.5,off:3,pitch:64},{on:12,off:13,pitch:65}];
      const syl=Score.toSyllables([{text:'가나',t0:2,t1:3},{text:'오류',t0:7,t1:8}]);
      const placed=Score.alignSyllables(notes,syl);
      const xml=Score.toMusicXML({title:'가사 시험',notes:notes.map(n=>({...n,u0:Math.round(n.on*4),u1:Math.round(n.off*4)})),chords:[],meter:4,bpm:120,fifths:0,mode:'major'});
      const doc=new DOMParser().parseFromString(xml,'application/xml');
      return {placed,lyric:notes.map(n=>n.lyric||'-').join(''),xmlLyrics:[...doc.querySelectorAll('lyric text')].map(n=>n.textContent).join(''),xmlError:!!doc.querySelector('parsererror')};
    });
    assert.deepEqual(lyricTiming,{placed:2,lyric:'-가나-',xmlLyrics:'가나',xmlError:false});
    const lyricSeam=await page.evaluate(()=>{
      const windows=Lyrics.recognitionWindows(new Float32Array(60*16000),16000,true);
      const a=Lyrics.timedCandidates([{text:'경계',timestamp:[27.8,28.15]}],windows[0],0);
      const b=Lyrics.timedCandidates([{text:'경계',timestamp:[.82,1.16]},{text:'[음악]',timestamp:[1.2,1.3]},{text:'(가)',timestamp:[1.4,1.5]},{text:'가',timestamp:[1.6,1.7]}],windows[1],1);
      return {windows:windows.map(w=>[w.start,w.end,w.readStart,w.readEnd]),words:Lyrics.mergeTimedCandidates([...a,...b]).map(w=>w.text)};
    });
    assert.deepEqual(lyricSeam,{windows:[[0,28,0,29],[28,56,27,57],[56,60,55,60]],words:['경계','가','가']});
    const typedTiming = await page.evaluate(() => {
      const parsed=Form.parseLyrics('[전주]\n[Verse1]\n가나 다 라마');
      const asr=[{s:'가',t0:1,t1:1.03},{s:'나',t0:1.04,t1:1.06},{s:'라',t0:1.1,t1:1.13},{s:'마',t0:1.15,t1:1.2}];
      const timed=Form.timeUnits(parsed.units,asr,[[1,1.2]],{dur:2});
      return {intro:parsed.sections[0].kind,text:timed.units.map(u=>u.s).join(''),anchored:timed.anchored,anchor:timed.units[3].t0,valid:timed.units.every((u,i)=>u.t1>=u.t0&&(!i||u.t0>=timed.units[i-1].t0))};
    });
    assert.deepEqual(typedTiming,{intro:'intro',text:'가나다라마',anchored:4,anchor:1.1,valid:true});
    // Preserve mode: vibrato is not a series of new pitches; short gaps
    // between notes of the same pitch are still separate attacks.
    const contourQuality=await page.evaluate(async()=>{
      const sr=11025,hop=128;
      const fixtures=[[[.1,.75,57,.55],[.9,1.65,62,.65]],[[.1,.45,57,0],[.47,.8,57,0],[.83,1.15,57,0],[1.2,1.6,57,0]],[[.15,1.7,57,1.1]],Array.from({length:14},(_,i)=>[.15+i*.105,.15+(i+1)*.105,57+(i%2)*2,0])];
      const result=[];
      for(const seq of fixtures){
        const x=new Float32Array(2*sr);
        for(const [a,b,p,vib] of seq){
          let phase=0;
          for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
            const t=i/sr-a,f=440*2**((p-69+vib*Math.sin(2*Math.PI*5.3*t))/12);
            const env=Math.max(0,Math.min(1,t/.008,(b-i/sr)/.008));phase+=2*Math.PI*f/sr;
            x[i]=.5*env*(Math.sin(phase)+.17*Math.sin(phase*2)+.05*Math.sin(phase*3));
          }
        }
        const P=await DSP.yinPitch(x,sr,hop,null,{centered:true,fmin:55});
        const notes=DSP.segmentNotes(P,{preserve:true,gate:.045}).notes;
        result.push({pitches:notes.map(n=>n.pitch),timing:notes.length===seq.length&&notes.every((n,i)=>Math.abs(n.on-seq[i][0])<=.06&&Math.abs(n.off-seq[i][1])<=.06)});
      }
      return result;
    });
    assert.deepEqual(contourQuality,[{pitches:[57,62],timing:true},{pitches:[57,57,57,57],timing:true},{pitches:[57],timing:true},{pitches:Array.from({length:14},(_,i)=>57+(i%2)*2),timing:true}]);
    const quietVoice=await page.evaluate(async()=>{
      const sr=11025,seq=[[.1,.5,57,.6],[.55,.9,60,.015],[1,1.5,62,.6]],x=new Float32Array(sr*2);
      for(const [a,b,p,amp] of seq){let phase=0;for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
        phase+=2*Math.PI*440*2**((p-69)/12)/sr;
        const t=i/sr-a; x[i]=amp*Math.min(1,t/.008,(b-i/sr)/.008)*(Math.sin(phase)+.2*Math.sin(2*phase)+.04*Math.sin(3*phase));
      }}
      const P=await DSP.yinPitch(x,sr,128,null,{centered:true,fmin:55});
      const detect=opts=>DSP.segmentNotes(P,{preserve:true,gate:.045,...opts}).notes.map(n=>n.pitch);
      return {normal:detect({}),clean:detect({recoverQuiet:true}),mixed:detect({recoverQuiet:true,vad:.2})};
    });
    assert.deepEqual(quietVoice,{normal:[57,62],clean:[57,60,62],mixed:[57,62]});
    const octaveVoice=await page.evaluate(async()=>{
      const sr=11025, result=[];
      for(const real of [false,true]){
        const seq=real?[[.15,.8,57],[.8,.9,69],[.9,1.7,57]]:[[.15,1.7,57]];
        const x=new Float32Array(sr*2);
        for(const [a,b,p]of seq){let phase=0;for(let i=Math.ceil(a*sr);i<Math.round(b*sr);i++){
          const t=i/sr-a;phase+=2*Math.PI*440*2**((p-69)/12)/sr;
          const fund=!real&&t>.65&&t<.75?.015:1;
          x[i]=.4*Math.max(0,Math.min(1,t/.008,(b-i/sr)/.008))*(fund*Math.sin(phase)+.2*Math.sin(2*phase)+.04*Math.sin(3*phase));
        }}
        const P=await DSP.yinPitch(x,sr,128,null,{centered:true,fmin:55,octaveEvidence:true});
        result.push(DSP.segmentNotes(P,{preserve:true,gate:.045,octaveEvidence:true}).notes.map(n=>n.pitch));
      }
      return result;
    });
    assert.deepEqual(octaveVoice,[[57],[57,69,57]]);
    const rhythmEdges=await page.evaluate(()=>{
      const g=DSP.makeGrid([.4,.8,1.2,2,2.8]);
      const quiet=DSP.tempoFine(new Float32Array(10),43.066);
      return {start:g.pos(0),end:g.pos(3.6),tail:g.time(5),empty:DSP.makeGrid([]).time(2),bpm:quiet.bpm,fallback:quiet.info.fallback};
    });
    assert.ok(Math.abs(rhythmEdges.start+1)<1e-9&&Math.abs(rhythmEdges.end-5)<1e-9&&Math.abs(rhythmEdges.tail-3.6)<1e-9);
    assert.equal(rhythmEdges.empty,1);assert.equal(rhythmEdges.bpm,100);assert.equal(rhythmEdges.fallback,true);
    const extendedHarmony=await page.evaluate(()=>{
      const chroma=Array(12).fill(.02),bass=Array(12).fill(.01);
      chroma[0]=1.2;chroma[4]=1;chroma[7]=1;chroma[11]=1;bass[0]=1;
      const c=DSP.detectChords([chroma],[bass],{tonic:0,mode:'major'})[0];
      const xml=Score.toMusicXML({title:'Harmony fixture',meter:4,bpm:120,fifths:0,mode:'major',notes:[],chords:[{u:0,root:c.root,q:c.q}]});
      return {name:c.name,quality:new DOMParser().parseFromString(xml,'application/xml').querySelector('harmony kind')?.textContent,intervals:Score.chordIntervals(c.q)};
    });
    assert.deepEqual(extendedHarmony,{name:'Cmaj7',quality:'major-seventh',intervals:[0,4,7,11]});
    const fullLength=await page.evaluate(()=>{
      const {buildSong,musicEnd}=window.__cham.dbg;
      const make=(end,phase=0)=>({beats:Array.from({length:17},(_,i)=>i*.5),phase,meter:4,musicEnd:end,fifths:0,key:{mode:'major'},chordsBeat:Array.from({length:17},()=>({root:0,q:'',name:'C'}))});
      const notes=[{on:2.5,off:3,pitch:60,lyric:'가'}];
      const tail=buildSong(make(8.03),notes,'tail',1,true,true);
      const pickup=buildSong(make(8,2),notes,'pickup',1,true,true);
      const partial=new Float32Array(101);partial[100]=.5;
      const xml=Score.toMusicXML(tail.song);
      return {measures:new DOMParser().parseFromString(xml,'application/xml').querySelectorAll('measure').length,exact:buildSong(make(8),notes,'exact',1,true,true).song.nBars,pickup:pickup.b0,lastSample:musicEnd(partial,1000)};
    });
    assert.deepEqual(fullLength,{measures:5,exact:4,pickup:-2,lastSample:.101});
    for (const id of ['t2','t3','t4','t1']) {
      await page.locator('nav button[data-tab="'+id+'"]').click();
      assert.equal(await page.locator('section#'+id).evaluate(e=>e.classList.contains('on')),true);
    }
    await page.locator('nav button[data-tab="t4"]').click();
    const styles = await page.locator('#o4style option').evaluateAll(options => options.map(o => o.value));
    assert.ok(styles.includes('folkrock') && styles.includes('rockballad'));
    const rendered = await page.evaluate(async () => {
      const sc = { bpm:120, meter:4, beatType:4, lengthQ:1, fifths:0, mode:'major', notes:[{q0:0,q1:1,pitch:60}], chords:[{q4:0,root:0,q:''}] };
      const opts = {style:'folkrock',inst:{guitar:true},countInBars:1,drums:false,synthMode:'builtin'};
      const A = Synth.arrange(sc,opts);
      const audio = await Synth.renderAccompFast(A,opts);
      const data = audio.getChannelData(0);
      const wav = new DataView(await Mix.stemWavBlob(audio,A.countIn).arrayBuffer());
      return {channels:audio.numberOfChannels,duration:audio.duration,finite:data.every(Number.isFinite),nonzero:data.some(x=>Math.abs(x)>0.0001),stemSeconds:wav.getUint32(40,true)/4/audio.sampleRate};
    });
    assert.equal(rendered.channels,2);
    assert.ok(Math.abs(rendered.duration-5)<0.001);
    assert.ok(rendered.finite && rendered.nonzero);
    assert.ok(Math.abs(rendered.stemSeconds-3)<0.001);
    // Built-in instruments: a held string remains audible past its original
    // sample duration, and high guitar note pitch is near the intended MIDI.
    const quality=await page.evaluate(async()=>{
      const mk=(inst,p,d)=>({ev:[{inst,t:0,d,p,v:90}],drum:[],clicks:[],dur:d+2.5,countIn:0,bpm:100,spq:.6});
      const opts={synthMode:'builtin',dry:true};
      const str=await Synth.renderAccompFast(mk('strings',64,5.5),opts),sr=str.sampleRate;
      const a=str.getChannelData(0),rms=(x,start,end)=>Math.sqrt(x.subarray(Math.round(start*sr),Math.round(end*sr)).reduce((s,v)=>s+v*v,0)/Math.round((end-start)*sr));
      const gA=mk('guitar',84,1.2),g=await Synth.renderAccompFast(gA,opts),g2=await Synth.renderAccompFast(gA,opts);
      const x=g.getChannelData(0),y2=g2.getChannelData(0),expected=sr/(440*2**((84-69)/12)),c=[];
      for(let lag=Math.floor(expected)-4;lag<=Math.ceil(expected)+4;lag++){
        let sum=0,aa=0,bb=0;for(let k=Math.round(sr*.08);k<Math.round(sr*.25);k++){sum+=x[k]*x[k+lag];aa+=x[k]*x[k];bb+=x[k+lag]*x[k+lag];}
        c.push({lag,val:sum/Math.sqrt(aa*bb)});
      }
      const m=c.reduce((i,y,j)=>y.val>c[i].val?j:i,0),l=c[m-1],r=c[m+1],v=c[m];
      const lag=v.lag+(l&&r ? .5*(l.val-r.val)/(l.val-2*v.val+r.val) : 0);
      return {late:rms(a,4.2,5.3),tail:rms(a,6.3,7.2),pitchErr:Math.abs(expected/lag-1),repeat:x.every((n,i)=>n===y2[i]),finite:a.every(Number.isFinite)&&x.every(Number.isFinite)};
    });
    assert.ok(quality.late>.005&&quality.tail<1e-7&&quality.finite,JSON.stringify(quality));
    assert.ok(quality.pitchErr<.018&&quality.repeat,JSON.stringify(quality));
    console.log('Built-in sound: sustained strings, release silence, guitar pitch and repeatability passed');
    // Real audio input: preserve the low notes, semitone passage and
    // repeated pitch; then export original detected timestamps in MIDI.
    await page.locator('nav button[data-tab="t1"]').click();
    const sr=22050, length=sr*3, wave=Buffer.alloc(44+length*2);
    wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);
    wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(sr,24);wave.writeUInt32LE(sr*2,28);
    wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(length*2,40);
    const expectedNotes=[[.23,.65,48],[.75,1.1,49],[1.21,1.36,51],[1.49,1.75,51],[1.95,2.4,63]];
    for(const [a,b,p] of expectedNotes)for(let i=Math.ceil(a*sr);i<Math.floor(b*sr);i++){
      const t=i/sr-a,f=440*2**((p-69)/12),env=Math.min(1,t/.01,(b-i/sr)/.01);
      wave.writeInt16LE(Math.round(12000*env*(Math.sin(2*Math.PI*f*t)+.15*Math.sin(4*Math.PI*f*t))),44+2*i);
    }
    await page.locator('#f1').setInputFiles({name:'preserve-test.wav',mimeType:'audio/wav',buffer:wave});
    await page.locator('#o1kind').selectOption('vocal');
    await page.locator('#o1lyr').selectOption('none');
    await page.locator('#o1pitchMode').selectOption('preserve');
    await page.locator('#b1go').click();
    await page.waitForFunction(()=>!!window.__cham.results.score,{},{timeout:60000});
    const detected=await page.evaluate(()=>App.state.t1.performanceNotes.map(n=>[n.on,n.off,n.pitch]));
    assert.deepEqual(detected.map(n=>n[2]),expectedNotes.map(n=>n[2]));
    assert.ok(detected.every((n,i)=>Math.abs(n[0]-expectedNotes[i][0])<.06&&Math.abs(n[1]-expectedNotes[i][1])<.06));
    assert.equal(await page.locator('#o1rstyle').inputValue(),'none');
    assert.equal(await page.locator('#o1unify').isDisabled(),true);
    const [rawDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#b1rawmid').click()]);
    const raw=fs.readFileSync(await rawDownload.path());
    const rawNotes=await page.evaluate(data=>{const p=Score.parseMIDI(Uint8Array.from(data));return p.notes.map(n=>[n.q0*60/p.bpm,n.q1*60/p.bpm,n.pitch]);},Array.from(raw));
    assert.deepEqual(rawNotes.map(n=>n[2]),detected.map(n=>n[2]));
    assert.ok(rawNotes.every((n,i)=>Math.abs(n[0]-detected[i][0])<.001&&Math.abs(n[1]-detected[i][1])<.001));
    await page.locator('#b1new').click();
    assert.equal(await page.locator('#b1rawmid').isVisible(),false);
    assert.equal(await page.locator('#o1rstyle').isDisabled(),false);
    await page.locator('#aeNotes .ae-npitch').nth(1).click();
    await page.locator('#aeNoteStart').fill('4');
    await page.locator('#aeNoteDuration').fill('.5');
    await page.locator('#aeNotePitch').fill('67');
    await page.locator('#aeNoteApply').click();
    await page.waitForFunction(()=>App.state.t1.shown.notes.some(n=>n.u0===16&&n.u1===18&&n.pitch===67&&n.lyric==='레'));
    await page.locator('#aeUndo').click();
    await page.waitForFunction(()=>App.state.t1.shown.notes[1].pitch===62&&App.state.t1.shown.notes[1].u0===4);
    await page.locator('#aeRedo').click();
    await page.waitForFunction(()=>App.state.t1.shown.notes.some(n=>n.u0===16&&n.pitch===67));
    await page.locator('#aeUndo').click();
    await page.waitForFunction(()=>App.state.t1.shown.notes[1].pitch===62);
    assert.deepEqual(await page.evaluate(()=>App.state.t1.shown.notes.map(n=>[n.u0,n.u1,n.pitch,n.lyric])),[[0,4,60,'도'],[4,8,62,'레'],[8,12,64,'미'],[12,16,65,'파']]);
    console.log('Annie score UI: exact note position, duration, pitch, undo/redo and original lyrics preserved');

    console.log('Audio transcription UI: notes, original timing MIDI and reset verified');
    await page.locator('nav button[data-tab="t4"]').click();
    const qualityRoundTrip=await page.evaluate(()=>{
      const qualities=['sus2','m6','9','m7b5','dim7','add9'];
      const s={title:'Harmony',bpm:100,meter:4,fifths:0,mode:'major',nBars:2,
        notes:[{u0:0,u1:4,pitch:60}],chords:qualities.map((q,i)=>({u:i*4,root:0,q}))};
      return Score.parseMusicXML(Score.toMusicXML(s)).chords.map(c=>c.q);
    });
    assert.deepEqual(qualityRoundTrip,['sus2','m6','9','m7b5','dim7','add9']);

    // Exercise actual browser XML parsing, including structural add9
    // without display text and an orphan stop following a real tie chain.
    const tieRoundTrip=await page.evaluate(()=>{
      const s={title:'Tie and degree test',bpm:100,meter:4,fifths:0,mode:'major',
        notes:[{u0:0,u1:4,pitch:60,lyric:'가',tieNext:true},{u0:4,u1:8,pitch:60,tiePrev:true},
          {u0:8,u1:12,pitch:60,tiePrev:true},{u0:12,u1:16,pitch:62}],
        chords:[{u:2,root:0,q:'add9'}]};
      const xml=Score.toMusicXML(s,{engrave:false}).replace('<kind text="add9">','<kind>');
      const parsed=Score.parseMusicXML(xml);
      return {notes:parsed.notes.map(n=>[n.q0,n.q1,n.pitch,n.lyric]),chords:parsed.chords};
    });
    assert.deepEqual(tieRoundTrip,{notes:[[0,2,60,'가'],[2,3,60,''],[3,4,62,'']],chords:[{q4:.5,root:0,q:'add9'}]});
    console.log('MusicXML structural add9 and explicit tie playback passed');


    // Real MIDI file input: the generated staff must use the same measure
    // boundaries as playback, preserve cross-bar notes, and retain chords.
    const staffMidi=await page.evaluate(()=>Array.from(Score.toMIDI({title:'MIDI staff',bpm:120,meter:4,fifths:0,mode:'major',nBars:3,
      notes:[{u0:14,u1:18,pitch:60,lyric:'가'},{u0:32,u1:36,pitch:64,lyric:'나'}],chords:[{u:16,root:0,q:'add9'}]})));
    await page.locator('#f4').setInputFiles({name:'staff-preview.mid',mimeType:'audio/midi',buffer:Buffer.from(staffMidi)});
    await page.waitForFunction(()=>App.state.t4?.sc?.title==='MIDI staff'&&!!App.state.t4.xml4);
    const staff=await page.evaluate(()=>{
      const S=App.state.t4,parsed=Score.parseMusicXML(S.xml4);
      return {starts:parsed.measureStarts,length:parsed.lengthQ,notes:parsed.notes.map(n=>[n.q0,n.q1,n.pitch,n.lyric]),chords:parsed.chords};
    });
    assert.deepEqual(staff,{starts:[0,4,8],length:12,notes:[[3.5,4.5,60,'가'],[8,9,64,'나']],chords:[{q4:4,root:0,q:'add9'}]});
    const compound=await page.evaluate(()=>Score.parseMusicXML(Score.toPreviewXML({title:'Compound',meter:6,beatType:8,bpm:100,fifths:0,mode:'major',lengthQ:7,
      notes:[{q0:2.5,q1:3.5,pitch:62}],chords:[]})));
    assert.equal(compound.meter,6);assert.equal(compound.beatType,8);assert.equal(compound.lengthQ,7);assert.deepEqual(compound.measureStarts,[0,3,6]);
    assert.equal(compound.notes.length,1);assert.equal(compound.notes[0].q1,3.5);
    console.log('Real MIDI import staff: complete bars, boundary tie, chord and compound meter passed');

    // Real UI workflow: MusicXML import, section guitar, edit, undo/redo, MIDI and Dry WAV, project save/load.
    const xml = `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Studio test</work-title></work><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction><direction-type><rehearsal>Intro</rehearsal></direction-type><sound tempo="120"/></direction><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><lyric><text>가</text></lyric></note></measure><measure number="2"><direction><direction-type><rehearsal>Verse</rehearsal></direction-type></direction><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><lyric><text>나</text></lyric></note></measure></part></score-partwise>`;
    await page.locator('#f4').setInputFiles({name:'studio-test.musicxml',mimeType:'application/xml',buffer:Buffer.from(xml)});
    await page.waitForFunction(()=>App.state.t4.sc?.notes.length===2);
    await page.locator('#o4style').selectOption('folkrock');
    await page.locator('#o4synth').selectOption('builtin');
    await page.locator('#o4adlib').uncheck();
    await page.locator('#o4introSolo').check();
    await page.locator('#o4inst [data-inst]').evaluateAll(inputs=>inputs.forEach(i=>{i.checked=i.dataset.inst==='guitar'}));
    await page.locator('#o4drum').uncheck();
    await page.locator('#b4acc').click();
    await page.waitForFunction(()=>!!App.state.t4.acc&&!document.querySelector('#b4accplay').disabled,{},{timeout:60000});
    const baseline = await page.evaluate(()=>({score:JSON.stringify(App.state.t4.sc),events:App.state.t4.A.ev.length,solo:App.state.t4.A.ev.filter(e=>e.inst==='eguitar').length}));
    assert.ok(baseline.solo>0);
    await page.locator('#teTrack').selectOption('guitar');
    // Actual instrument waveform lanes aligned to the score start; M/S controls
    // share the existing mixer rather than maintaining a second mixer state.
    await page.locator('#tlRender').click();
    await page.waitForFunction(()=>document.querySelectorAll('#tlRows canvas[data-ready="true"]').length===2,{},{timeout:60000});
    const waveStats=await page.locator('#tlRows canvas').evaluateAll(cs=>cs.map(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0)));
    assert.deepEqual(waveStats,[true,true]);
    await page.locator('#tlRows [data-id="guitar"] [data-tl="mute"]').click();
    assert.ok(await page.locator('#t4ChannelsGrid [data-trk="guitar"] [data-act="mute"]').evaluate(e=>e.classList.contains('on')));
    await page.locator('#tlRows [data-id="guitar"] [data-tl="mute"]').click();
    await page.locator('#tlSeek').fill('0.5');
    assert.ok(await page.locator('#tlRows .tl-marker').first().evaluate(e=>parseFloat(e.style.left)>0));
    await page.locator('#tlPlay').click();
    await page.waitForFunction(()=>document.querySelector('#tlPlay').textContent.includes('멈춤'),{},{timeout:60000});
    await page.locator('#tlPlay').click();
    assert.match(await page.locator('#tlPlay').textContent(),/믹스 재생/);
    console.log('Multitrack actual waveforms, shared mute, seek and playback passed');
    const rollNote=page.locator('#teRollBoard .studio-roll-note').first();
    await rollNote.scrollIntoViewIfNeeded();
    const rollIdx=Number(await rollNote.getAttribute('data-index'));
    const rollBefore=await page.evaluate(i=>App.state.t4.A.ev[i],rollIdx);
    const rollExpected=await page.evaluate(i=>{const {A,sc}=App.state.t4;return StudioTracks.rollValues(A,sc.lengthQ,A.ev[i],1,2,false,.25);},rollIdx);
    const box=await rollNote.boundingBox();assert.ok(box);
    await page.mouse.move(box.x+4,box.y+7);await page.mouse.down();
    await page.mouse.move(box.x+68,box.y-29,{steps:8});await page.mouse.up();
    const dragged=await page.evaluate(i=>{const A=App.state.t4.A,e=A.ev[i];return {p:e.p,q:(e.t-A.countIn)/A.spq,d:e.d/A.spq};},rollIdx);
    assert.equal(dragged.p,rollExpected.p);assert.ok(Math.abs(dragged.q-rollExpected.q)<1e-6);
    await page.locator('#teUndo').click();
    assert.deepEqual(await page.evaluate(i=>App.state.t4.A.ev[i],rollIdx),rollBefore);
    const handle=page.locator('#teRollBoard .studio-roll-note[data-index="'+rollIdx+'"] .studio-roll-handle');
    await handle.scrollIntoViewIfNeeded();const hbox=await handle.boundingBox();assert.ok(hbox);
    await page.mouse.move(hbox.x+3,hbox.y+7);await page.mouse.down();await page.mouse.move(hbox.x+35,hbox.y+7,{steps:5});await page.mouse.up();
    const resized=await page.evaluate(i=>App.state.t4.A.ev[i].d/App.state.t4.A.spq,rollIdx);
    assert.ok(Math.abs(resized-rollBefore.d/(await page.evaluate(()=>App.state.t4.A.spq)))>.25);
    await page.locator('#teUndo').click();
    assert.deepEqual(await page.evaluate(i=>App.state.t4.A.ev[i],rollIdx),rollBefore);
    console.log('Piano roll GUI pointer drag, resize and undo passed');
    await page.locator('#teList .te-event').first().click();
    const originalPitch=Number(await page.locator('#teP').inputValue());
    await page.locator('#teP').fill(String(originalPitch===80?81:80));
    await page.locator('#teUpdate').click();
    assert.equal(await page.evaluate(()=>App.state.t4.A.ev.some(e=>e.inst==='guitar'&&e.p===80)),originalPitch!==80);
    assert.equal(await page.evaluate(()=>JSON.stringify(App.state.t4.sc)),baseline.score);
    await page.locator('#teUndo').click();
    assert.equal(await page.evaluate(()=>App.state.t4.A.ev.some(e=>e.inst==='guitar'&&e.p===80)),originalPitch===80);
    await page.locator('#teRedo').click();
    await page.locator('#teTrack').selectOption('piano');
    await page.locator('#teQ').fill('0');await page.locator('#teD').fill('0.25');await page.locator('#teP').fill('65');await page.locator('#teV').fill('90');await page.locator('#teAdd').click();
    assert.equal(await page.evaluate(()=>App.state.t4.A.ev.length),baseline.events+1);
    await page.locator('#t4DryMode').check();
    await page.locator('#t4ChannelsGrid [data-trk="piano"] [data-p="pan"]').fill('25');
    // Download and read a real MIDI.
    const [midiDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#b4midi').click()]);
    const midi=fs.readFileSync(await midiDownload.path());assert.equal(midi.subarray(0,4).toString(),'MThd');
    const parsed=await page.evaluate(data=>Score.parseMIDI(Uint8Array.from(data)).notes.map(n=>[n.pitch,n.lyric]),Array.from(midi));
    assert.deepEqual(parsed,[[60,'가'],[62,'나']]);
    await page.locator('#b4stems').click();
    const [wavDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#b4stemFiles button').filter({hasText:'그랜드 피아노'}).click()]);
    const wavFile=fs.readFileSync(await wavDownload.path());assert.match(wavDownload.suggestedFilename(),/_Dry\.wav$/);
    assert.equal(wavFile.subarray(0,4).toString(),'RIFF');assert.equal(wavFile.readUInt32LE(24),44100);
    assert.ok(Math.abs(wavFile.readUInt32LE(40)/4/44100-3.5)<.001);
    // Raw dry track should have silence beyond the note-release envelope (no generated hall tail).
    const tail=await page.evaluate(async()=>{const S=App.state.t4,A=StudioTracks.stem(S.A,'piano');const b=await Synth.renderAccompFast(A,{...S.opts,dry:true});const x=b.getChannelData(0);return {nonzero:x.some(v=>Math.abs(v)>.0001),silent:x.subarray(Math.round((A.countIn+1.5)*b.sampleRate)).every(v=>v===0)};});
    assert.ok(tail.nonzero&&tail.silent);
    const [cubaseZip]=await Promise.all([page.waitForEvent('download'),page.locator('#b4cubaseZip').click()]);
    assert.match(cubaseZip.suggestedFilename(),/_Cubase\.zip$/);
    const zipPath=await cubaseZip.path();
    const manifest=JSON.parse(require('node:child_process').execFileSync('python3',['-c',"import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; m=json.loads(z.read('track-map.json')); assert all(z.read(t['file'])[:4]==b'RIFF' for t in m['tracks']); assert z.read('arrangement.mid')[:4]==b'MThd'; print(json.dumps(m))",zipPath],{encoding:'utf8'}));
    assert.ok(manifest.tracks.some(t=>t.id==='piano'));
    assert.ok(manifest.tracks.every(t=>t.startSample===0&&t.lengthSamples===manifest.lengthSamples));
    assert.equal(manifest.sampleRate,44100);
    console.log('Cubase ZIP UI: download, independent ZIP CRC, all tracks aligned');
    const [projectDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#b4projectSave').click()]);
    const project=fs.readFileSync(await projectDownload.path());const saved=JSON.parse(project);
    assert.equal(saved.version,1);assert.equal(saved.arrangement.ev.length,baseline.events+1);assert.equal(saved.mixer.dryMode,true);
    const expected=await page.evaluate(()=>JSON.stringify(App.state.t4.A.ev));
    await page.locator('#f4project').setInputFiles({name:'studio-test.mgproject.json',mimeType:'application/json',buffer:project});
    await page.waitForFunction(()=>App.state.t4.edited&&!!App.state.t4.acc&&!document.querySelector('#b4accplay').disabled,{},{timeout:60000});
    assert.equal(await page.evaluate(()=>JSON.stringify(App.state.t4.A.ev)),expected);
    assert.equal(await page.locator('#t4DryMode').isChecked(),true);
    assert.equal(await page.locator('#t4ChannelsGrid [data-trk="piano"] [data-p="pan"]').inputValue(),'25');
    // Actual IndexedDB autosave across a page reload: project, edited events,
    // mixer settings and lyric text must all be recovered together.
    await page.locator('#o4lyr').fill('자동 저장 복구');
    await page.locator('#t4ChannelsGrid [data-trk="piano"] [data-p="pan"]').fill('35');
    await page.waitForFunction(()=>Boolean(App.state.t4.draftId)&&document.querySelector('#auto4status').textContent.startsWith('자동저장 완료'),{},{timeout:30000});
    const recoveryId=await page.evaluate(()=>App.state.t4.draftId);
    assert.equal(typeof recoveryId,'string');assert.ok(recoveryId.length);
    const snapshot=await page.evaluate(async id=>StudioTracks.parse(await StudioRecovery.read(id)),recoveryId);
    assert.equal(snapshot.lyrics,'자동 저장 복구');assert.equal(snapshot.mixer.tracks.find(t=>t.id==='piano').pan,.35);
    await page.reload({waitUntil:'load'});
    await page.waitForFunction(()=>window.__cham?.ready===true);
    await page.locator('nav button[data-tab="t4"]').click();
    await page.waitForFunction(id=>[...document.querySelector('#auto4list').options].some(o=>o.value===id),recoveryId);
    await page.locator('#auto4list').selectOption(recoveryId);
    await page.locator('#b4recover').click();
    await page.waitForFunction(()=>App.state.t4.edited&&!!App.state.t4.acc&&!document.querySelector('#b4accplay').disabled,{},{timeout:60000});
    assert.equal(await page.evaluate(()=>JSON.stringify(App.state.t4.A.ev)),expected);
    assert.equal(await page.locator('#o4lyr').inputValue(),'자동 저장 복구');
    assert.equal(await page.locator('#t4ChannelsGrid [data-trk="piano"] [data-p="pan"]').inputValue(),'35');
    assert.equal(await page.evaluate(async id=>!!(await StudioRecovery.read(id)),recoveryId),true);
    console.log('IndexedDB autosave: reload, recovery, edited events, lyrics, mixer and original backup passed');

    // An independently loaded page with a deliberately stalled inference worker.
    // Skipping must cancel the worker and continue with a clearly identified fallback.
    const cancelPage=await browser.newPage({serviceWorkers:'block'});
    await cancelPage.route('**/*', route => {
      const u=new URL(route.request().url());
      if (u.hostname!=='127.0.0.1') return route.abort();
      if (u.pathname.endsWith('/sep-worker.js')) return route.fulfill({contentType:'application/javascript',body:"self.onmessage=e=>{if(e.data.type==='probe')self.postMessage({type:'probe',gpu:false,cores:2});else if(e.data.type==='separate')self.postMessage({type:'stage',stage:'run',ep:'wasm'});};"});
      return route.continue();
    });
    await cancelPage.goto('http://127.0.0.1:8765/#workshop',{waitUntil:'load'});
    await cancelPage.waitForFunction(()=>window.__cham?.ready===true);
    await cancelPage.locator('#f1').setInputFiles({name:'skip-test.wav',mimeType:'audio/wav',buffer:wave});
    await cancelPage.locator('#o1kind').selectOption('full');
    await cancelPage.locator('#o1sep').selectOption('ai');
    await cancelPage.locator('#o1lyr').selectOption('none');
    await cancelPage.locator('#o1pitchMode').selectOption('preserve');
    await cancelPage.locator('#b1go').click();
    await cancelPage.locator('#b1skipSep').waitFor({state:'visible'});
    await cancelPage.locator('#b1skipSep').click();
    await cancelPage.locator('#b1skipSep').waitFor({state:'hidden'});
    await cancelPage.waitForFunction(()=>window.__cham.results.sepFail==='취소됨');
    assert.match(await cancelPage.locator('#w1').innerText(),/AI 보컬\/MR 파일은 생성되지 않아요/);
    await cancelPage.waitForFunction(()=>!!window.__cham.results.score,{},{timeout:60000});
    assert.equal(await cancelPage.locator('#stems1').isVisible(),false);
    await cancelPage.close();
    console.log('Separation skip UI cancels stalled worker and labels non-AI fallback');
    // Real fflate browser module, served from the same pinned npm package as
    // the production CDN import, while all other external requests stay blocked.
    const safetyPage=await browser.newPage({serviceWorkers:'block'});
    const fflate=require('fflate'),fflateModule=fs.readFileSync('node_modules/fflate/esm/browser.js');
    await safetyPage.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.hostname==='127.0.0.1')return route.continue();
      if(u.href==='https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm')return route.fulfill({body:fflateModule,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'}});
      return route.abort();
    });
    await safetyPage.goto('http://127.0.0.1:8765/#workshop',{waitUntil:'load'});
    await safetyPage.waitForFunction(()=>window.__cham?.ready===true);
    await safetyPage.locator('nav button[data-tab="t4"]').click();
    const container=fflate.strToU8('<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>');
    const mxl=fflate.zipSync({'META-INF/container.xml':container,'score.musicxml':fflate.strToU8(xml),'unneeded.bin':new Uint8Array(1024)});
    await safetyPage.locator('#f4').setInputFiles({name:'valid.mxl',mimeType:'application/zip',buffer:Buffer.from(mxl)});
    await safetyPage.waitForFunction(()=>App.state.t4.sc?.notes.length===2);
    const huge=fflate.zipSync({'META-INF/container.xml':container,'score.musicxml':new Uint8Array(20000001)});
    await safetyPage.locator('#f4').setInputFiles({name:'oversized.mxl',mimeType:'application/zip',buffer:Buffer.from(huge)});
    await safetyPage.waitForFunction(()=>document.querySelector('#s4').textContent.includes('20MB'));
    assert.equal(await safetyPage.evaluate(()=>App.state.t4.sc.notes.length),2);
    const escaped=await safetyPage.evaluate(()=>{
      const val='A &amp; <tag> & 문자';
      App.saveFile(new Blob([val],{type:'text/plain'}),'literal <b data-probe>title</b>.txt','fb1',{text:val,forceFallback:true});
      return {text:document.querySelector('#fb1 textarea').value,markup:!!document.querySelector('#fb1 [data-probe]')};
    });
    assert.deepEqual(escaped,{text:'A &amp; <tag> & 문자',markup:false});
    await safetyPage.close();
    console.log('Safety UI: real compressed MusicXML import, bounded decompression, literal download fallback');
    assert.deepEqual(errors,[]);
    console.log('Studio UI: score upload, solo, track edit/undo/redo, MIDI, Dry WAV and project restoration passed');
    console.log('Chromium startup, four workspace tabs, genre choices and built-in audio render passed (offline smoke)');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});




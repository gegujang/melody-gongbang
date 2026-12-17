const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs=require('node:fs');
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:8765/', {waitUntil:'load'});
    await page.waitForFunction(() => typeof App !== 'undefined' && typeof AnnieEditor !== 'undefined' && window.__cham?.ready === true);
    assert.match(await page.title(), /멜로디공방/);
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
    const [projectDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#b4projectSave').click()]);
    const project=fs.readFileSync(await projectDownload.path());const saved=JSON.parse(project);
    assert.equal(saved.version,1);assert.equal(saved.arrangement.ev.length,baseline.events+1);assert.equal(saved.mixer.dryMode,true);
    const expected=await page.evaluate(()=>JSON.stringify(App.state.t4.A.ev));
    await page.locator('#f4project').setInputFiles({name:'studio-test.mgproject.json',mimeType:'application/json',buffer:project});
    await page.waitForFunction(()=>App.state.t4.edited&&!!App.state.t4.acc&&!document.querySelector('#b4accplay').disabled,{},{timeout:60000});
    assert.equal(await page.evaluate(()=>JSON.stringify(App.state.t4.A.ev)),expected);
    assert.equal(await page.locator('#t4DryMode').isChecked(),true);
    assert.equal(await page.locator('#t4ChannelsGrid [data-trk="piano"] [data-p="pan"]').inputValue(),'25');
    assert.deepEqual(errors,[]);
    console.log('Studio UI: score upload, solo, track edit/undo/redo, MIDI, Dry WAV and project restoration passed');
    console.log('Chromium startup, four workspace tabs, genre choices and built-in audio render passed (offline smoke)');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});


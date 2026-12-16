const assert = require('node:assert/strict');
const { chromium } = require('playwright');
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
    assert.deepEqual(errors,[]);
    console.log('Chromium startup, four workspace tabs, genre choices and built-in audio render passed (offline smoke)');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});


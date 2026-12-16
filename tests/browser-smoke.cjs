const assert = require('node:assert/strict');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:8765/', {waitUntil:'load'});
    await page.waitForFunction(() => typeof App !== 'undefined' && typeof AnnieEditor !== 'undefined');
    assert.match(await page.title(), /멜로디공방/);
    for (const id of ['t2','t3','t4','t1']) {
      await page.locator('nav button[data-tab="'+id+'"]').click();
      assert.equal(await page.locator('section#'+id).evaluate(e=>e.classList.contains('on')),true);
    }
    assert.deepEqual(errors,[]);
    console.log('Chromium startup and four workspace tabs passed (offline smoke only)');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});

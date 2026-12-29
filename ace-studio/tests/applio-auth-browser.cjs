'use strict';
const assert=require('node:assert/strict');
module.exports=async function(browser){
  const page=await browser.newPage({serviceWorkers:'block'});
  let sent=[],status=401,saved=false,usedSaved=false,storedKey=null;
  try{
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=> 'Bearer replacement-fixture-key'}}));
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!=='http://127.0.0.1:8765')return route.abort();
      if(u.pathname==='/voice-api/key-status')return route.fulfill({json:{supported:true,saved}});
      if(u.pathname==='/voice-api/key-forget'){saved=false;return route.fulfill({json:{saved:false}});}
      if(u.pathname==='/voice-api/models'){
        const headers=route.request().headers();
        sent.push(headers.authorization);
        if(status===200&&headers['x-melody-remember']==='1'){saved=true;storedKey=headers.authorization;}
        if(headers['x-melody-use-saved']==='1')usedSaved=true;
        return route.fulfill({status,contentType:'application/json',body:JSON.stringify(status===200?{models:['logs/fixture/fixture.pth'],indexes:[], ...(saved&&headers.authorization?{mgKeySaved:true}:{})}:{error:'private upstream message'})});
      }
      return route.continue();
    });
    await page.goto('http://127.0.0.1:8765/ace-studio/voice.html');
    await page.locator('#mg-simple-connect').click();
    await page.waitForFunction(()=>document.querySelector('#va-status').textContent.includes('API 키를 입력'));
    assert.equal(sent.length,0);
    assert.equal(await page.locator('#va-key').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('#va-key').getAttribute('type'),'text');
    assert.equal(await page.locator('#va-key').evaluate(el=>getComputedStyle(el).webkitTextSecurity),'disc');
    assert.equal(await page.locator('#va-port').getAttribute('autocomplete'),'off');
    assert.equal(await page.locator('#va-key-help').getAttribute('href'),'http://127.0.0.1:3000/api-access');
    await page.locator('#va-port').fill('3001');
    assert.equal(await page.locator('#va-key-help').getAttribute('href'),'http://127.0.0.1:3001/api-access');
    await page.locator('#va-port').fill('8765');
    assert.equal(await page.locator('#va-key-help').getAttribute('href'),null);
    await page.locator('#va-port').fill('3000');
    await page.locator('#va-key').fill('Bearer fixture-only-key');
    await page.locator('#va-connect').click();
    await page.waitForFunction(()=>document.querySelector('#va-status').textContent.includes('HTTP 401'));
    assert.deepEqual(sent,['Bearer fixture-only-key']);
    assert.match(await page.locator('#va-status').textContent(),/해시는 키가 아닙니다/);
    assert.doesNotMatch(await page.locator('#va-status').textContent(),/fixture-only-key|private upstream/);
    assert.equal(await page.locator('#va-run').isDisabled(),true);
    status=200;
    await page.locator('#va-key').fill('fixture-only-key');
    await page.locator('#va-connect').click();
    await page.waitForFunction(()=>document.querySelector('#va-status').textContent.includes('1개 모델'));
    assert.deepEqual(sent,['Bearer fixture-only-key','Bearer fixture-only-key']);
    assert.equal(await page.locator('#va-model option').count(),2);
    assert.equal(await page.locator('#va-model').inputValue(),'');
    assert.equal(await page.evaluate(()=>Object.values(localStorage).some(v=>v.includes('fixture-only-key'))||Object.values(sessionStorage).some(v=>v.includes('fixture-only-key'))),false);
    assert(saved);
    assert.equal(storedKey,'Bearer fixture-only-key');
    assert.equal(await page.locator('#va-key').inputValue(),'');
    // Paste the newly issued key explicitly; the old one is replaced only after successful authentication.
    const update=page.waitForResponse(r=>r.url().endsWith('/voice-api/models')&&r.request().headers().authorization==='Bearer replacement-fixture-key');
    await page.locator('#va-paste-key').click();
    await update;
    await page.waitForFunction(()=>document.querySelector('#va-status').textContent.includes('API 키 암호화 저장 완료'));
    assert.equal(storedKey,'Bearer replacement-fixture-key');
    assert.equal(sent.at(-1),'Bearer replacement-fixture-key');
    assert.equal(await page.locator('#va-key').inputValue(),'');
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#va-key-state').textContent.includes('암호화 저장된 키'));
    assert.equal(await page.locator('#va-key').inputValue(),'');
    await page.locator('#mg-simple-connect').click();
    await page.waitForFunction(()=>document.querySelector('#va-status').textContent.includes('1개 모델'));
    assert(usedSaved);assert.equal(sent.at(-1),undefined);
    assert.equal(storedKey,'Bearer replacement-fixture-key');
    await page.locator('#va-forget').click();
    await page.waitForFunction(()=>document.querySelector('#va-status').textContent.includes('삭제했습니다'));
    assert(!saved);
    console.log('Applio auth browser: missing key, local link, 401, normalized Bearer, save, explicit clipboard replacement, reuse without browser plaintext, forget PASS');
  }finally{await page.close();}
};
if(require.main===module)(async()=>{
  const {chromium}=require('playwright');
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try{await module.exports(browser);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

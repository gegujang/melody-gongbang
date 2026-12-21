const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const base='https://studio.test/';
const {version,files}=require('../ace-studio/pc-release.json');
function checkRelease(){
  for(const [file,digest] of Object.entries(files)){
    const bytes=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n').replace(/\n*$/,'\n');
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),digest,file);
  }
  const sha=crypto.createHash('sha256').update(fs.readFileSync('preview/MelodyGongbang_Setup_x64.exe')).digest('hex');
  const preview=fs.readFileSync('preview/index.html','utf8');
  assert(preview.includes('SHA-256<br>'+sha));
  assert(preview.includes('MelodyGongbang_Setup_x64.exe?v='+version+'"'));
  for(const f of ['index.html','deployment/home.html','ace-studio/index.html']){
    assert(fs.readFileSync(f,'utf8').includes('preview/?v='+version+'#install'),f);
  }
  console.log('Verified installer, PC files and home links',version);
}
if(require.main===module)checkRelease();
module.exports=async browser=>{
  checkRelease();
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1200,height:850}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.stack||e.message));
  p.setDefaultTimeout(10000);
  await p.route('**/*',async r=>{
    const url=r.request().url();
    if(!url.startsWith(base))return r.abort();
    const response=await r.fetch({url:url.replace(base,'http://127.0.0.1:8765/')});
    return r.fulfill({response});
  });
  try{
    for(const path of ['deployment/home.html','']){
      await p.goto(base+path);
      assert.equal(await p.locator('.mg-grid a').count(),8);
      for(const width of [360,390,768,1200]){
        await p.setViewportSize({width,height:850});
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+width);
      }
    }
    await p.locator('.mg-grid a[href="#compose"]').click();
    await p.locator('#mg-retry:enabled').click();
    await p.locator('#mg-retry:enabled').waitFor();
    assert.match(await p.innerText('#mg-check'),/연결되지/);
    await p.goto(base+'preview/');
    await p.click('#wave-demo');
    const lane=p.locator('.tl-lane');
    await lane.waitFor();
    await p.click('#pro-play');
    await p.locator('#pro-seek').evaluate(e=>{e.value=20;e.dispatchEvent(new Event('input'));});
    await p.waitForFunction(()=>document.querySelector('#tl-scroll').scrollLeft>0);
    await p.locator('#tl-level').press('ArrowLeft');
    assert.equal(await p.textContent('#tl-db'),'-7 dB');
    await p.waitForFunction(()=>Number(document.querySelector('#pro-seek').value)>20.2);
    for(const zoom of ['1','2','4','8']){
      await p.selectOption('#tl-zoom',zoom);
      await p.waitForFunction(()=>{
        const r=id=>document.getElementById(id).getBoundingClientRect(),c=r('tl-cursor'),v=r('tl-scroll');
        return c.left>=v.left-1&&c.right<=v.right+1;
      });
    }
    await p.click('#pro-stop');
    await p.check('#tl-move');
    await p.locator('#tl-scroll').scrollIntoViewIfNeeded();
    const {x,y}=await lane.boundingBox();
    await p.mouse.move(x+35,y+27);await p.mouse.down();
    await p.mouse.move(x+170,y+27,{steps:8});await p.mouse.up();
    const lead=await p.textContent('#tl-position');
    assert.match(lead,/시작 0\.[1-9]\d*초/);
    const [file]=await Promise.all([p.waitForEvent('download'),p.click('#pro-project-save')]);
    const saved=await file.path();
    await p.reload();
    await p.setInputFiles('#pro-project-file',{name:'mix.mgp',mimeType:'application/octet-stream',buffer:fs.readFileSync(saved)});
    await lane.waitFor();
    assert.equal(await p.textContent('#tl-position'),lead);
    assert.equal(await p.textContent('#tl-db'),'-7 dB');
    await p.fill('#project-name','테스트');await p.click('#keep');
    await p.waitForSelector('#shelf article');
    await p.reload();
    assert.equal(await p.textContent('#recent-name'),'테스트');
    await p.locator('#shelf button').filter({hasText:'휴지통으로'}).click();
    await p.locator('#recent-mix').waitFor({state:'hidden'});
    await p.selectOption('#mix-view','trash');
    await p.locator('#shelf button').filter({hasText:'복원'}).click();
    await p.click('#resume-mix');
    await lane.waitFor();
    assert.equal(await p.textContent('#tl-position'),lead);
    assert.equal(await p.textContent('#tl-db'),'-7 dB');
    await p.locator('#tl-level').press('ArrowLeft');
    const cancel=p.waitForEvent('dialog').then(async d=>{assert.equal(d.type(),'confirm');await d.dismiss();});
    await Promise.all([cancel,p.click('#resume-mix')]);
    assert.equal(await p.textContent('#tl-db'),'-8 dB');
    assert.deepEqual(errors,[]);
    console.log('PASS mobile home, retry, live gain, zoom, drag, MGP and IndexedDB round trips');
  }finally{await p.close();}
};

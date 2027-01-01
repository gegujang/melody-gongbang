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
  // The preserved Windows Preview binary is versioned separately from opt-in
  // StudioPC source updates. Keep checking its exact release and SHA-256.
  const previewVersion=2026122201;
  assert(version>=previewVersion);
  assert(preview.includes('MelodyGongbang_Setup_x64.exe?v='+previewVersion+'"'));
  for(const f of ['index.html','deployment/home.html','ace-studio/index.html']){
    assert(fs.readFileSync(f,'utf8').includes('preview/?v='+previewVersion+'#install'),f);
  }
  console.log('Verified preserved Preview installer',previewVersion,'and PC source files',version);
}
if(require.main===module)checkRelease();
module.exports=async browser=>{
  checkRelease();
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1200,height:850}});
  const errors=[];
  let testingSandboxedHandoff=false;
  p.on('pageerror',e=>{
    // Playwright's serviceWorkers:'block' init script reads navigator.serviceWorker
    // in every frame, including the intentionally opaque classic editor.
    // Ignore only this exact harness exception during the ACE handoff navigation.
    if(testingSandboxedHandoff&&e.name==='SecurityError'&&
      e.message==="Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag."&&
      /at <anonymous>:8:15/.test(e.stack||'')) return;
    errors.push(e.stack||e.message);
  });
  p.setDefaultTimeout(10000);
  await p.route('**/*',async r=>{
    const url=r.request().url();
    if(!url.startsWith(base))return r.abort();
    const response=await r.fetch({url:url.replace(base,'http://127.0.0.1:8765/')});
    return r.fulfill({response});
  });
  try{
    await p.goto(base+'help/');
    await p.setViewportSize({width:360,height:780});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const sent=[];
    const watch=req=>sent.push(req.url());
    p.on('request',watch);
    await p.fill('#question','목소리가 너무 가늘어요');
    await p.press('#question','Enter');
    assert.match(await p.textContent('#answer'),/허스키/);
    await p.locator('#choices button').first().click();
    assert.match(await p.textContent('#answer'),/휴지통/);
    await p.fill('#question','문의 <img src=x>');
    await p.click('#ask');assert(await p.isVisible('#contact'));
    assert(await p.isHidden('#next'));
    await p.click('#reset');
    assert.equal(await p.inputValue('#question'),'');
    assert(await p.isHidden('#contact'));
    await p.fill('#message','API key 12345');
    await p.click('#prepare');assert(await p.isHidden('#draft'));
    await p.selectOption('#area',{label:'믹싱·마스터링'});
    await p.fill('#message','재생 중에 파형이 멈췄어요');
    await p.click('#prepare');assert(await p.isVisible('#draft'));
    assert.match(await p.inputValue('#summary'),/믹싱·마스터링/);
    assert(!(await p.getAttribute('#email','href')).includes('body='));
    await p.fill('#message','수정');assert(await p.isHidden('#draft'));
    await p.click('#discard');assert.equal(await p.inputValue('#message'),'');
    p.off('request',watch);assert.deepEqual(sent,[]);
    console.log('PASS Korean inquiry, local reply, FAQ, unknown input, clear, no network');
    await p.setViewportSize({width:1200,height:850});
    await p.goto(base+'ace-studio/voice.html');
    // Current four-tab layout: exercise the same controls through the visible Save tab.
    await p.locator('#mg-tab-save').click();
    await p.locator('#mg-panel-save details.mg-advanced > summary').click();
    const rate=44100,wav=Buffer.alloc(44+rate*4);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
    for(let i=0;i<rate*2;i++)wav.writeInt16LE(Math.round(5000*Math.sin(i*2*Math.PI*120/rate)),44+2*i);
    for(const part of ['vocal','backing'])
      await p.setInputFiles('#vm-file-'+part,{name:part+'.wav',mimeType:'audio/wav',buffer:wav});
    await p.fill('#vm-offset','100');
    await p.click('#vm-husky');await p.click('#vm-run');
    await p.waitForFunction(()=>['vm-before','vm-vocal-audio'].every(id=>document.getElementById(id).readyState>=1));
    await p.locator('#vm-vocal-audio').evaluate(e=>{e.currentTime=1;});
    await p.click('#vm-dry');
    assert(await p.isVisible('#vm-before'));
    assert(Math.abs(await p.locator('#vm-before').evaluate(e=>e.currentTime)-0.9)<0.01);
    await p.click('#vm-wet');
    assert(Math.abs(await p.locator('#vm-vocal-audio').evaluate(e=>e.currentTime)-1)<0.01);
    await p.click('#vm-bypass');
    assert(await p.isHidden('#vm-compare'));
    console.log('PASS husky WAV render, aligned A/B with vocal delay and reset');
    // Two saved local records ensure the direct handoff loads the exact
    // chosen song, not the newest item in the shared browser library.
    testingSandboxedHandoff=true;
    await p.goto(base+'ace-studio/index.html');
    await p.waitForFunction(()=>document.querySelector('#libraryStatus').textContent.includes('저장됨'));
    await p.evaluate(async encoded=>{
      const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('melodygongbang-ace-songs',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      const blob=new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'audio/wav'});
      await new Promise((resolve,reject)=>{const tx=db.transaction('songs','readwrite'),s=tx.objectStore('songs');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
        for(const [id,name,lyrics,date] of [['test-target','선택한 곡','[Verse]\n원래 가사','2026-12-29'],['test-other','다른 곡','다른 가사','2026-12-30']])
          s.put({id,name,blob,model:'fixture',bpm:90,key:'G Major',createdAt:date,request:{prompt:'fixture',lyrics,audio_format:'wav',audio_duration:2}});
      });db.close();localStorage.setItem('mg-song-id','test-other');
    },wav.toString('base64'));
    await p.reload();
    await p.locator('#results .track-title').filter({hasText:'선택한 곡'}).click();
    await p.locator('#detail-score').click();
    await p.waitForURL(base+'#score');
    await p.waitForFunction(()=>document.querySelector('#shared-msg')?.textContent.includes('선택한 곡'));
    const handoff=await p.evaluate(()=>({title:document.querySelector('#o1title').value,lyrics:document.querySelector('#o1lyrtext').value,player:document.querySelector('#o3lyrtext').value,audio:document.querySelector('#f1').files[0]?.name,mode:document.querySelector('#o1pitchMode').value,query:location.search,marker:sessionStorage.getItem('mg-score-handoff')}));
    assert.deepEqual(handoff,{title:'선택한 곡',lyrics:'[Verse]\n원래 가사',player:'[Verse]\n원래 가사',audio:'선택한 곡.wav',mode:'preserve',query:'',marker:null});
    testingSandboxedHandoff=false;
    console.log('PASS one-click web composition-to-score handoff with local audio and original lyrics');
    for(const path of ['deployment/home.html','']){
      await p.goto(base+path);
      assert.equal(await p.locator('.mg-grid a').count(),8);
      assert(await p.locator('#mg-open').isVisible());
      assert(await p.locator('.mg-compose-start').isVisible());
      assert.match(await p.locator('.mg-compose-start').getAttribute('href'),/#compose$/);
      assert(await p.evaluate(()=>document.querySelector('#mg-welcome').getBoundingClientRect().top<document.querySelector('.mg-easy').getBoundingClientRect().top));
      await p.click('.mg-first summary');assert(await p.locator('.mg-first p').first().isVisible());
      assert.equal(await p.locator('a[href$="help/#report"]').count(),1);
      for(const width of [360,390,768,1200]){
        await p.setViewportSize({width,height:850});
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+width);
      }
    }
    await p.locator('.mg-compose-start').click();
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

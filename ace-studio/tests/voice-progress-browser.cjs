'use strict';
const assert=require('node:assert/strict');
module.exports=async browser=>{
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1200,height:850}});
  try{
    await p.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());
    await p.goto('http://127.0.0.1:8765/ace-studio/index.html#songs');
    await p.waitForFunction(()=>!document.querySelector('#mg-open').disabled);
    const rate=22050, length=rate*5*2,wav=Buffer.alloc(44+length);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length,40);
    await p.locator('#import-file').setInputFiles({name:'progress-fixture.wav',mimeType:'audio/wav',buffer:wav});
    await p.waitForFunction(()=>document.querySelector('#import-info').textContent.includes('불러옴'));
    await p.locator('#open-voice').click();
    await p.waitForFunction(()=>typeof document.querySelector('#voice-work').contentWindow.reserveLocalMix==='function'&&!document.querySelector('#voice-start').disabled);
    assert(await p.locator('#voice-progress-panel').isHidden());
    await p.evaluate(()=>{
      const frame=document.querySelector('#voice-work').contentWindow;
      frame.reserveLocalMix=(signal,notify)=>({process:async file=>new Promise((resolve,reject)=>{
        window.progressFixture={step:notify,finish:()=>resolve(file)};
        signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
      }),release(){}});
    });
    await p.locator('#voice-start').click();
    await p.waitForFunction(()=>window.progressFixture);
    assert(await p.locator('#voice-progress-panel').isVisible());
    const position=await p.evaluate(()=>{
      const a=document.querySelector('#voice-start').getBoundingClientRect(),b=document.querySelector('#voice-progress-panel').getBoundingClientRect();
      return b.left>=a.right&&Math.abs(b.top-a.top)<40;
    });assert(position);
    for(let i=2;i<=5;i++){
      await p.evaluate(i=>window.progressFixture.step(i+'/5 · fixture stage'),i);
      assert.equal(await p.locator('#voice-progress-bar').evaluate(el=>el.value),i-1);
    }
    await p.setViewportSize({width:390,height:780});
    assert(await p.evaluate(()=>{const a=document.querySelector('#voice-start').getBoundingClientRect(),b=document.querySelector('#voice-progress-panel').getBoundingClientRect();return b.top>=a.bottom&&b.right<=innerWidth;}));
    await p.locator('#voice-cancel').click();
    await p.waitForFunction(()=>document.querySelector('#voice-progress-panel').dataset.state==='cancelled');
    assert.equal(await p.locator('#voice-progress-bar').evaluate(el=>el.value),4);
    await p.locator('#voice-start').click();
    await p.evaluate(()=>window.progressFixture.step('2/5 · 보컬·반주 분리'));
    assert.equal(await p.locator('#voice-progress-bar').evaluate(el=>el.value),1);
    await p.evaluate(()=>{window.progressFixture.step('5/5 · 마스터링');window.progressFixture.finish();});
    await p.waitForFunction(()=>document.querySelector('#voice-progress-panel').dataset.state==='done');
    assert.equal(await p.locator('#voice-progress-bar').evaluate(el=>el.value),5);
    assert.equal(await p.locator('#results .track-title').count(),2);
    console.log('PASS selected-song progress: desktop right, mobile stack, stages, cancellation, completion and original retained (mock engine)');
  }finally{await p.close();}
};

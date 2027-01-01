'use strict';
const assert=require('node:assert/strict');
module.exports=async browser=>{
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1200,height:850}});
  try{
    let saved=false,autoConnected=false,separatorCount=1,previewSeparations=0,badPreviewResult=false,multiStem=false,stemArtifacts=0;const conversions=[];
    const labels=['Vocals','Drums','Bass','Other'];
    // Use the real packaged, sandboxed classic editor rather than a placeholder page.
    const classicSnapshot=require('node:child_process').execFileSync('python3',['-c',
      "import runpy,gzip,base64,sys; d=runpy.run_path('ace-studio/local_bridge.py'); sys.stdout.buffer.write(gzip.decompress(base64.b64decode(d['CLASSIC'])))"],{maxBuffer:2*1024*1024});
    const errors=[];p.on('pageerror',e=>{
      // The unrelated, intentionally sandboxed classic editor cannot access service workers.
      if(!e.message.includes("Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag."))errors.push(e.message);
    });
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.origin!=='http://127.0.0.1:8765')return r.abort();
      if(u.pathname==='/classic')return r.fulfill({contentType:'text/plain; charset=utf-8',body:classicSnapshot});
      if(u.pathname==='/voice-api/key-status')return r.fulfill({json:{supported:true,saved}});
      if(u.pathname==='/voice-api/models'){
        const h=r.request().headers();
        if(h['x-melody-remember']==='1')saved=true;
        if(h['x-melody-use-saved']==='1')autoConnected=true;
        return r.fulfill({json:{models:['logs/Other/Other.pth','logs/ChamMuse/ChamMuse.pth'],indexes:['logs/ChamMuse/ChamMuse.index'],...(h.authorization?{mgKeySaved:true}:{})}});
      }
      if(multiStem&&u.pathname==='/voice-api/separation-models')return r.fulfill({json:{models:[{id:'demucs',name:'Demucs 4 stems',downloaded:true,stems:labels}]}});
      if(u.pathname==='/voice-api/separation-models')return r.fulfill({json:{models:[{id:'mdx',name:'MDX-NET Main',downloaded:true,stems:['Vocals','Instrumental']},{id:'other',name:'Other',downloaded:true,stems:['Vocals','Instrumental']}].slice(0,separatorCount) }});
      if(u.pathname==='/voice-api/separate'||u.pathname==='/voice-api/convert'){
        const request=r.request(),fd=await new Request('http://fixture.local',{method:'POST',headers:{'content-type':request.headers()['content-type']},body:request.postDataBuffer()}).formData();
        const audio=fd.get('audio');
        assert(audio&&audio.size>44);
        if(u.pathname.endsWith('/separate')){
          if(multiStem){assert.equal(fd.get('model'),'demucs');assert.equal(fd.get('singleStem'),'all');assert.equal(request.headers()['x-melody-use-saved'],'1');assert.equal(request.headers().authorization,undefined);return r.fulfill({json:{jobId:'multi-test'}});}
          previewSeparations++;
          const b=Buffer.from(await audio.arrayBuffer());assert.equal(b.toString('ascii',0,4),'RIFF');
          const duration=b.readUInt32LE(40)/b.readUInt32LE(28);assert(duration>0&&duration<=20);
          return r.fulfill({json:{jobId:'preview-sep'}});
        }
        conversions.push(Object.fromEntries([...fd].filter(([k])=>k!=='audio')));
        return r.fulfill({json:{jobId:'preview-convert'}});
      }
      if(u.pathname==='/voice-api/jobs/multi-test')return r.fulfill({json:{job:{status:'done',result:{stems:labels.map(label=>({label,file:label+'.wav'}))}}}});
      if(u.pathname==='/voice-api/jobs/multi-test/artifacts')return r.fulfill({json:{artifacts:labels.map((label,i)=>({name:label+'.wav',url:'/v1/jobs/multi-test/artifacts/'+i}))}});
      if(u.pathname.startsWith('/voice-api/jobs/multi-test/artifacts/')){stemArtifacts++;return r.fulfill({contentType:'audio/wav',body:wav});}
      if(u.pathname==='/voice-api/jobs/preview-sep')return r.fulfill({json:{job:{status:'done',result:{stems:[{label:'Vocals',file:'vocal.wav'},{label:'Instrumental',file:'backing.wav'}]}}}});
      if(u.pathname==='/voice-api/jobs/preview-sep/artifacts')return r.fulfill({json:{artifacts:[{name:'vocal.wav',url:'/v1/jobs/preview-sep/artifacts/0'},{name:'backing.wav',url:'/v1/jobs/preview-sep/artifacts/1'}]}});
      if(u.pathname.startsWith('/voice-api/jobs/preview-sep/artifacts/'))return r.fulfill({contentType:'audio/wav',body:wav});
      if(u.pathname==='/voice-api/jobs/preview-convert')return r.fulfill({json:{job:{status:'done'}}});
      if(u.pathname==='/voice-api/jobs/preview-convert/content')return r.fulfill({contentType:'audio/wav',body:badPreviewResult?Buffer.concat([wav.subarray(0,44),Buffer.alloc(wav.length-44)]):wav});
      return r.continue();
    });
    await p.goto('http://127.0.0.1:8765/ace-studio/index.html#songs');
    await p.waitForFunction(()=>!document.querySelector('#mg-open').disabled);
    const rate=22050, length=rate*5*2,wav=Buffer.alloc(44+length);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length,40);
    // Original non-musical test tone with periodic amplitude changes.
    for(let i=0;i<length/2;i++)wav.writeInt16LE(Math.round(6000*Math.sin(2*Math.PI*440*i/rate)*(i%(rate/2)<rate/5?1:.1)),44+2*i);
    await p.locator('#import-file').setInputFiles({name:'progress-fixture.wav',mimeType:'audio/wav',buffer:wav});
    await p.waitForFunction(()=>document.querySelector('#import-info').textContent.includes('불러옴'));
    await p.locator('#detail-score').click();
    await p.waitForFunction(()=>document.querySelector('#classic-message').textContent.includes('곡과 가사를 연결했습니다'));
    const classic=(await p.locator('#classic-frame').elementHandle());
    const classicDoc=await classic.contentFrame();
    assert(classicDoc);
    assert.equal(await classicDoc.locator('#o1pitchMode').inputValue(),'preserve');
    assert.equal(await classicDoc.evaluate(()=>typeof DSP.detectChords==='function'&&typeof window.__cham.dbg.musicEnd==='function'),true,'PC embeds current chord and score engines');
    // Playwright waitForFunction evaluates a string in the sandbox, which is
    // intentionally forbidden by CSP. Poll direct DevTools evaluations instead.
    async function pollClassic(predicate, timeout=15000){
      const until=Date.now()+timeout;
      do { if(await classicDoc.evaluate(predicate))return; await p.waitForTimeout(100); }while(Date.now()<until);
      throw Error('classic player condition did not become true: '+predicate);
    }
    for(const width of [1250,1600,800,390]){
      await p.setViewportSize({width,height:850});
      const geometry=await p.evaluate(()=>{
        const main=document.querySelector('#workspace').getBoundingClientRect(),f=document.querySelector('#classic-frame').getBoundingClientRect();
        return {w:innerWidth,main:main.width,frame:f.width,scroll:document.documentElement.scrollWidth};
      });
      assert(geometry.main>=width-40,JSON.stringify(geometry));
      assert(geometry.frame>=width-(width>=791?100:75),JSON.stringify(geometry));
      assert(geometry.scroll<=width+2,JSON.stringify(geometry));
      const inner=await classicDoc.evaluate(()=>{
        const d=document.documentElement,main=document.querySelector('main');
        return {width:d.clientWidth,scroll:d.scrollWidth,main:main.getBoundingClientRect().width,style:!!document.querySelector('#mg-pc-workspace-fit')};
      });
      assert(inner.style&&inner.main>=inner.width-8,JSON.stringify(inner));
      assert(inner.scroll<=inner.width+2,JSON.stringify(inner));
    }
    await p.setViewportSize({width:1250,height:850});
    const shell=p.locator('#classic-frame-shell');
    assert.equal(await shell.evaluate(el=>getComputedStyle(el).resize),'both');
    const originalHeight=await shell.evaluate(el=>el.getBoundingClientRect().height);
    await p.locator('#classic-frame-expand').click();
    assert((await shell.evaluate(el=>el.getBoundingClientRect().height))>=originalHeight+300);
    await p.locator('#classic-frame-reset').click();
    assert.equal(await shell.evaluate(el=>el.getBoundingClientRect().height),originalHeight);
    // The native resizer is at the lower-right corner; drag it upward and confirm height changes.
    await p.evaluate(()=>{const r=document.querySelector('#classic-frame-shell').getBoundingClientRect();window.scrollBy(0,r.bottom-innerHeight+24);});
    const grip=await shell.boundingBox();
    await p.mouse.move(grip.x+grip.width-4,grip.y+grip.height-4);
    await p.mouse.down();await p.mouse.move(grip.x+grip.width-4,grip.y+grip.height-104,{steps:8});await p.mouse.up();
    assert((await shell.evaluate(el=>el.getBoundingClientRect().height))<originalHeight-40);
    await p.locator('#classic-frame-reset').click();
    assert.equal(await shell.evaluate(el=>el.getBoundingClientRect().height),originalHeight);
    console.log('PASS wide PC workspace: real sandboxed score editor, four viewport sizes, no page-wide horizontal overflow, native drag/expand/reset');
    await p.setViewportSize({width:1200,height:850});
    // Selected track is automatically analyzed when sent from the workspace to the player.
    // All third-party requests are blocked, including the previously required SoundTouch CDN.
    await p.locator('#open-player').click();
    await classicDoc.locator('#r3').waitFor({state:'visible',timeout:45000});
    assert(await classicDoc.locator('#k3vscore').isVisible());
    await classicDoc.locator('#k3vscore').click();
    await classicDoc.locator('#k3scoreBox[data-renderer=local] svg ellipse').first().waitFor({timeout:45000});
    assert(await classicDoc.locator('#k3scoreWrap').isVisible());
    await classicDoc.locator('#k3scoreBox svg').click({position:{x:100,y:70}});
    console.log('score seek diagnostics',await classicDoc.evaluate(()=>({pos:App.state.t3.getPos(),bars:App.state.t3.bars.slice(0,3).map(b=>({t0:b.t0,pm:b.pm})),mode:window.__cham.results.view3,playhead:document.querySelector('#k3playhead').style.cssText})));
    await classicDoc.locator('#k3playhead').waitFor({state:'visible',timeout:5000});
    await classicDoc.locator('#k3play').click();
    await pollClassic(()=>window.__cham.results.banjugiNow?.t>.25);
    assert(await classicDoc.locator('#k3playhead').isVisible());
    const redline=await classicDoc.locator('#k3playhead').evaluate(el=>parseFloat(el.style.left));
    await p.waitForTimeout(250);
    assert.notEqual(await classicDoc.locator('#k3playhead').evaluate(el=>parseFloat(el.style.left)),redline);
    assert.equal(await p.locator('#studio-home').getAttribute('href'),'https://melodygongbang.com/');
    assert.equal(await p.locator('#studio-home').getAttribute('target'),'_blank');
    assert.equal(await p.locator('#studio-home').getAttribute('rel'),'noopener noreferrer');
    console.log('PASS directly selected audio staff: local transcription, visible notation, seek, moving playhead, web home link');
    assert.equal(await classicDoc.locator('#k3play').textContent(),'❚❚ 멈춤');
    assert(await classicDoc.locator('#r3 audio').evaluate(a=>!a.paused&&a.currentTime>0));
    await classicDoc.locator('#k3ku').click();
    await pollClassic(()=>{const a=document.querySelector('#r3 audio');return !a.paused&&a.playbackRate<.97});
    await classicDoc.locator('#k3tu').click();
    assert(await classicDoc.locator('#r3 audio').evaluate(a=>a.playbackRate>.97&&a.preservesPitch));
    await classicDoc.locator('#k3play').click();
    assert(await classicDoc.locator('#r3 audio').evaluate(a=>a.paused));
    await classicDoc.locator('#k3play').click();
    await pollClassic(()=>!document.querySelector('#r3 audio').paused);
    await p.locator('#open-voice').click();
    await pollClassic(()=>document.querySelector('#r3 audio').paused);
    console.log('PASS imported selection to player: auto analysis, offline playback clock, pitch/tempo, pause and room change');

    await p.waitForFunction(()=>typeof document.querySelector('#voice-work').contentWindow.reserveLocalMix==='function');
    assert(await p.locator('#voice-progress-panel').isHidden());
    assert(await p.locator('#voice-start').isDisabled());
    await p.locator('#voice-permission').check();
    assert(await p.locator('#voice-permission').isChecked());
    assert(await p.locator('#voice-start').isDisabled());
    assert.match(await p.locator('#voice-permission-hint').textContent(),/Applio/);
    const f=p.frameLocator('#voice-work');
    await f.locator('#va-key-state').waitFor({state:'visible'});
    assert(await f.locator('#va-key').isVisible());
    assert(await f.locator('#va-remember').isChecked());
    assert(await f.locator('#va-model').isVisible());
    assert(!(await f.locator('#keep-original').isChecked()));
    await f.locator('#va-key').fill('local-fixture-only');
    await f.locator('#va-connect').click();
    await f.locator('#voice-connection-state[data-connected=true]').waitFor();
    await p.waitForFunction(()=>document.querySelector('#voice-work').contentDocument.querySelector('#vs-model').value==='mdx');
    assert(await f.locator('#va-key').isHidden());
    assert.equal(await f.locator('#va-model option').nth(1).getAttribute('value'),'logs/ChamMuse/ChamMuse.pth');
    assert.equal(await f.locator('#va-model').inputValue(),'');
    await p.locator('#voice-permission').check();
    assert(await p.locator('#voice-start').isDisabled());
    assert.match(await p.locator('#voice-permission-hint').textContent(),/목소리 모델/);
    await f.locator('#va-model').selectOption('logs/ChamMuse/ChamMuse.pth');
    assert.equal(await f.locator('#va-index').inputValue(),'logs/ChamMuse/ChamMuse.index');
    assert(await f.locator('#voiceSeparate').isHidden());
    assert(await f.locator('#va-consent').isHidden());
    assert(await p.locator('#voice-permission').isVisible());
    assert(!(await p.locator('#voice-permission').isChecked()));
    assert(await p.locator('#voice-start').isDisabled());
    await p.locator('#voice-permission').check();
    assert(await f.locator('#va-consent').isChecked());
    assert(await p.locator('#voice-start').isEnabled());
    await f.locator('#keep-original').check();
    assert(await f.locator('#va-model').isVisible());
    assert(!(await p.locator('#voice-permission').isChecked()));
    assert(await p.locator('#voice-start').isDisabled());
    await f.locator('#keep-original').uncheck();
    await p.locator('#voice-permission').check();
    assert(await f.locator('#vq-test').isEnabled());
    assert.equal(await f.locator('#vm-formant').inputValue(),'0');
    assert.equal(await f.locator('#vm-tone').inputValue(),'original');
    await f.locator('#vq-index-rate').selectOption('0.5');
    await f.locator('#vq-test').click();
    assert(await p.locator('#voice-start').isDisabled());
    await f.locator('#vq-status').filter({hasText:'시험 완료 · A'}).waitFor({timeout:30000});
    assert(await f.locator('#vq-original').getAttribute('src'));
    assert(await f.locator('#vq-backing').getAttribute('src'));
    assert(await f.locator('#vq-a').getAttribute('src'));
    await f.locator('#vq-index-rate').selectOption('0.9');
    await f.locator('#vq-f0').selectOption('fcpe');
    await f.locator('#vq-test').click();
    await f.locator('#vq-status').filter({hasText:'시험 완료 · B'}).waitFor({timeout:30000});
    assert.equal(previewSeparations,1);
    assert.equal(conversions.length,2);
    assert.deepEqual(conversions.map(x=>[x.pthPath,x.indexPath,x.indexRate,x.pitch,x.f0Method,x.embedderModel]),[
      ['logs/ChamMuse/ChamMuse.pth','logs/ChamMuse/ChamMuse.index','0.5','0','rmvpe','contentvec'],
      ['logs/ChamMuse/ChamMuse.pth','logs/ChamMuse/ChamMuse.index','0.9','0','fcpe','contentvec']]);
    assert(await f.locator('#vq-a').getAttribute('src'));assert(await f.locator('#vq-b').getAttribute('src'));
    assert.equal(await f.locator('#vc-file-original').evaluate(el=>el.files.length),0);
    assert.equal(await f.locator('#vm-file-vocal').evaluate(el=>el.files.length),0);
    assert.equal(await p.locator('#results .track-title').count(),1);
    await f.locator('#vq-use-a').click();assert.equal(await f.locator('#vq-index-rate').inputValue(),'0.5');
    await f.locator('#vq-use-b').click();assert.equal(await f.locator('#vq-index-rate').inputValue(),'0.9');
    await f.locator('#vq-save').click();
    assert.match(await f.locator('#vq-status').textContent(),/저장되었습니다/);
    assert(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mg-voice-quality')).every(k=>!localStorage.getItem(k).includes('local-fixture-only'))));
    console.log('PASS quality preview: authorized 20s local sample, one separation cached, two actual multipart configs, A/B playback, settings saved, original slots and library unchanged');
    const previousA=await f.locator('#vq-a').getAttribute('src');
    assert.match(await f.locator('#vq-a-info').textContent(),/기본 신호 검사 정상/);
    badPreviewResult=true;
    await f.locator('#vq-test').click();
    await f.locator('#vq-status').filter({hasText:'무음'}).waitFor({timeout:30000});
    assert.equal(await f.locator('#vq-a').getAttribute('src'),previousA);
    assert.equal(await f.locator('#vc-file-original').evaluate(el=>el.files.length),0);
    badPreviewResult=false;
    separatorCount=2;
    await p.evaluate(()=>{const iframe=document.querySelector('#voice-work');iframe.contentDocument.body.dataset.beforeReload='1';iframe.contentWindow.location.reload();});
    await p.waitForFunction(()=>{const d=document.querySelector('#voice-work').contentDocument;return d?.body&&!d.body.dataset.beforeReload&&d.querySelector('#vs-model')?.value==='mdx';});
    assert(autoConnected);
    assert(await f.locator('#va-key').isHidden());
    assert(await f.locator('#voiceSeparate').isVisible());
    assert(await f.locator('#vs-model').isVisible());
    await f.locator('#va-model').selectOption('logs/ChamMuse/ChamMuse.pth');
    assert.equal(await f.locator('#vq-index-rate').inputValue(),'0.9');
    assert.equal(await f.locator('#vq-f0').inputValue(),'fcpe');
    await p.locator('#voice-permission').check();
    await f.locator('#vs-model').selectOption('other');
    assert(!(await p.locator('#voice-permission').isChecked()));
    assert(await p.locator('#voice-start').isDisabled());
    await p.locator('#voice-permission').check();
    assert.deepEqual(errors,[]);
    console.log('PASS simplified PC voice screen: visible model, saved-key connection, ChamMuse first, explicit selection, automatic index/default separation, permission reset, single separator hidden, multiple selectable, permission by start');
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
    // Verify the actual PC score room with an installed multi-stem model,
    // using only loopback fixtures and the saved-key marker (no key exposure).
    multiStem=true;
    await p.setViewportSize({width:1200,height:850});
    // The completed voice mix is a new selected track; explicitly approve the
    // existing editor's change-track confirmation instead of auto-dismissing.
    p.once('dialog',d=>d.accept());
    await p.locator('#open-score').click();
    await p.waitForFunction(()=>document.querySelector('#workspace').dataset.room==='classic');
    const batch=p.locator('#stem-midi-pc');
    await batch.locator('summary').click();
    await batch.locator('[data-source]').setInputFiles({name:'stem-fixture.wav',mimeType:'audio/wav',buffer:wav});
    await batch.locator('[data-load]').click();
    await p.waitForFunction(()=>document.querySelector('#stem-midi-pc [data-model]').value==='demucs');
    await batch.locator('[data-consent]').check();
    await batch.locator('[data-bpm]').fill('120');
    await batch.locator('[data-auto]').click();
    await p.waitForFunction(()=>document.querySelector('#stem-midi-pc [data-status]').textContent.includes('변환 완료'),null,{timeout:60000});
    assert.equal(stemArtifacts,4);
    assert.equal(await batch.locator('a[download]').count(),10);
    assert.equal(await batch.evaluate(async e=>new Uint8Array(await (await fetch(e.querySelector('a[download="All_Tracks.mid"]').href)).arrayBuffer())[11]),5);
    console.log('PASS PC multi-stem batch: installed model, saved-key marker, four artifacts, combined MIDI (mock engine)');
  }finally{await p.close();}
};

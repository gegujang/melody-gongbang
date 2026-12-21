"""Run from repo root with Playwright and Chromium. No model or audio uploads."""
import threading,shutil,tempfile
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,sync_playwright() as pw,tempfile.TemporaryDirectory() as d:
 threading.Thread(target=server.serve_forever,daemon=True).start()
 host='http://127.0.0.1:'+str(server.server_port)
 browser=pw.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
 p=browser.new_page(viewport={'width':1200,'height':850},service_workers='block')
 p.set_default_timeout(6000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)[:120]))
 p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(host+'/') else r.abort())
 p.goto(host+'/preview/')
 p.click('#wave-demo')
 p.wait_for_selector('.tl-lane')
 p.click('#pro-play')
 p.locator('#pro-seek').evaluate("e=>{e.value=20;e.dispatchEvent(new Event('input'))}")
 p.wait_for_function("document.querySelector('#tl-scroll').scrollLeft>0")
 p.locator('#tl-level').press('ArrowLeft')
 assert p.inner_text('#tl-db').strip()=='-7 dB',p.inner_text('#tl-db')
 p.wait_for_function("Number(document.querySelector('#pro-seek').value)>20.2")
 for z in ('1','2','4','8'):
  p.select_option('#tl-zoom',z)
  p.wait_for_function("""()=>{const r=id=>document.getElementById(id).getBoundingClientRect(),c=r('tl-cursor'),v=r('tl-scroll');return c.left>=v.left-1&&c.right<=v.right+1}""")
 p.click('#pro-stop')
 p.check('#tl-move')
 p.locator('#tl-scroll').scroll_into_view_if_needed()
 rect=p.locator('.tl-lane').bounding_box()
 p.mouse.move(rect['x']+35,rect['y']+27);p.mouse.down()
 p.mouse.move(rect['x']+170,rect['y']+27,steps=8);p.mouse.up()
 lead=p.text_content('#tl-position')
 assert not lead.startswith('시작 0.000초'),lead
 print('playback, gain, follow, move',lead)
 with p.expect_download() as dl:p.click('#pro-project-save')
 path=Path(d)/'mix.mgp';dl.value.save_as(path)
 p.reload();p.set_input_files('#pro-project-file',path);p.wait_for_selector('.tl-lane')
 assert p.text_content('#tl-position')==lead and p.inner_text('#tl-db').strip()=='-7 dB'
 p.fill('#project-name','테스트');p.click('#keep');p.wait_for_selector('#shelf article')
 p.reload();p.wait_for_selector('#shelf article');p.locator('#shelf button',has_text='열기').first.click()
 p.wait_for_selector('.tl-lane')
 assert p.text_content('#tl-position')==lead
 print('MGP, IndexedDB OK')
 p.goto(host+'/')
 for width in [360,390,768,1200]:
  p.set_viewport_size({'width':width,'height':800})
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
 p.click('a[href="#compose"]')
 p.wait_for_selector('#mg-retry:enabled')
 p.click('#mg-retry');p.wait_for_selector('#mg-retry:enabled')
 assert '연결되지' in p.inner_text('#mg-check')
 assert not errors,errors
 browser.close();server.shutdown()
 print('home, mobile, offline OK')

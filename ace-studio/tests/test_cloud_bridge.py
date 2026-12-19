import importlib.util, json, threading, urllib.request, urllib.error
from http.server import ThreadingHTTPServer
from pathlib import Path
from io import BytesIO
spec=importlib.util.spec_from_file_location('bridge',Path(__file__).resolve().parent.parent/'local_bridge.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
MP3=b'ID3'+b'\0'*30
class Reply(BytesIO):
 def __enter__(self):return self
 def __exit__(self,*args):self.close()
class Mock:
 def __init__(self):self.calls=[];self.status='processing';self.output='https://fixture.replicate.delivery/song.mp3';self.version=m.REPLICATE_VERSION
 def open(self,req,timeout):
  self.calls.append(req)
  if req.full_url==self.output:
   assert req.get_header('Authorization') is None
   return Reply(MP3)
  assert req.full_url.startswith(m.REPLICATE_API)
  assert req.get_header('Authorization')=='Bearer mock-test-token'
  if req.full_url==m.REPLICATE_API:
   assert req.get_method()=='POST'
   assert req.get_header('Cancel-after')=='10m'
   payload=json.loads(req.data)
   assert payload['version']==m.REPLICATE_VERSION
   assert payload['input']['batch_size']==1 and payload['input']['audio_format']=='mp3' and payload['input']['thinking'] is False
  elif req.full_url.endswith('/cancel'):
   assert req.get_method()=='POST';self.status='canceled'
  return Reply(json.dumps({'id':'job-1','version':self.version,'status':self.status,'output':[self.output]}).encode())
mock=Mock();m.CLOUD_OPENER=mock
server=ThreadingHTTPServer(('127.0.0.1',0),m.Handler);m.HOST='127.0.0.1:'+str(server.server_port)
threading.Thread(target=server.serve_forever,daemon=True).start()
headers={'X-Melody-Cloud':'1','Authorization':'Bearer mock-test-token','Origin':'http://'+m.HOST,'Content-Type':'application/json'}
def call(path,body=None,extra=None,code=200):
 req=urllib.request.Request('http://'+m.HOST+path,data=body,headers={**headers,**(extra or {})})
 try:
  with urllib.request.urlopen(req) as r:
   assert r.status==code,(r.status,code);return r.read()
 except urllib.error.HTTPError as e:
  assert e.code==code,(e.code,code);return e.read()
payload={'prompt':'Korean rock ballad','lyrics':'[Instrumental]','duration':220,'bpm':70,'key_scale':'G major','consent':True}
def send(**changes):return json.dumps({**payload,**changes}).encode()
try:
 for changes in [{'consent':False},{'duration':241},{'bpm':301},{'key_scale':'https://evil.test'},{'prompt':'x'*513},{'extra':'x'}]:
  call('/cloud-api/jobs',send(**changes),code=400)
 call('/cloud-api/jobs',send(),{'Origin':'https://evil.test'},403)
 call('/cloud-api/jobs',send(),{'Authorization':''},401)
 call('/cloud-api/jobs',send(),{'X-Melody-Cloud':'0'},403)
 assert not mock.calls
 assert json.loads(call('/cloud-api/jobs',send()))=={'id':'job-1','status':'processing'}
 assert json.loads(call('/cloud-api/jobs/job-1'))['status']=='processing'
 call('/cloud-api/jobs/job-1/audio',code=409)
 mock.status='succeeded'
 assert call('/cloud-api/jobs/job-1/audio')==MP3
 mock.output='https://evil.test/song.mp3'
 before=len(mock.calls);call('/cloud-api/jobs/job-1/audio',code=502);assert len(mock.calls)==before+1
 mock.output='https://user@fixture.replicate.delivery/song.mp3';call('/cloud-api/jobs/job-1/audio',code=502)
 mock.version='not-approved';call('/cloud-api/jobs/job-1',code=502)
 mock.version=m.REPLICATE_VERSION;mock.status='processing'
 assert json.loads(call('/cloud-api/jobs/job-1/cancel',b''))['status']=='canceled'
 call('/cloud-api/jobs/job-1?url=evil',code=404)
 print('PASS: mock create, polling, cancellation, MP3 download without key, cost consent, input limits, same-origin, fixed version and output host')
finally:
 server.shutdown();server.server_close()

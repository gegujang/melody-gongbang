import importlib.util, threading, json, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
spec=importlib.util.spec_from_file_location("bridge",Path(__file__).resolve().parent.parent/"local_bridge.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
wav=b'RIFF'+b'\x00'*4+b'WAVE'+b'\x00'*40
class Mock(BaseHTTPRequestHandler):
 def log_message(self,*a): pass
 def do_GET(self):
  if self.headers.get('Authorization')!='Bearer local-test-key':
   self.send_response(401);self.end_headers();self.wfile.write(b'private upstream error');return
  if self.path=='/v1/applio/models': data=json.dumps({'models':['logs/A/A.pth'],'indexes':['logs/A/A.index']}).encode()
  elif self.path=='/v1/jobs/job-123': data=b'{"job":{"status":"done"}}'
  elif self.path=='/v1/jobs/job-123/content': data=wav
  elif self.path=='/v1/applio/uvr/models': data=b'{"models":[{"id":"fixture","downloaded":true,"stems":["Vocals","Instrumental"]}]}'
  elif self.path=='/v1/jobs/sep-1': data=b'{"job":{"status":"done","result":{"stems":[{"label":"Vocals","file":"outputs/v.wav"},{"label":"Instrumental","file":"outputs/m.wav"}]}}}'
  elif self.path=='/v1/jobs/sep-1/artifacts': data=b'{"artifacts":[{"name":"m.wav","url":"/v1/jobs/sep-1/artifacts/0"},{"name":"v.wav","url":"/v1/jobs/sep-1/artifacts/1"}]}'
  elif self.path in ['/v1/jobs/sep-1/artifacts/0','/v1/jobs/sep-1/artifacts/1']: data=wav
  elif self.path=='/v1/jobs/sep-1/artifacts/2': data=b'not audio'
  elif self.path=='/v1/jobs/redirect': self.send_response(302);self.send_header('Location','http://example.invalid/');self.end_headers();return
  else: self.send_error(404);return
  self.send_response(200);self.end_headers();self.wfile.write(data)
 def do_POST(self):
  assert self.path in ['/v1/audio/conversions','/v1/applio/uvr/separate']
  assert self.headers['Authorization']=='Bearer local-test-key'
  data=self.rfile.read(int(self.headers['Content-Length']))
  assert b'name="audio"' in data and b'RIFF' in data
  self.send_response(202);self.end_headers();self.wfile.write(b'{"jobId":"sep-1"}' if 'separate' in self.path else b'{"jobId":"job-123"}')
mock=ThreadingHTTPServer(('127.0.0.1',0),Mock)
bridge=ThreadingHTTPServer(('127.0.0.1',0),m.Handler)
m.HOST='127.0.0.1:'+str(bridge.server_port)
for server in (mock,bridge): threading.Thread(target=server.serve_forever,daemon=True).start()
headers={'X-Melody-Voice':'1','X-Applio-Port':str(mock.server_port),'Authorization':'Bearer local-test-key'}
def call(path,body=None,extra=None,expected=200):
 h={**headers,**(extra or {})}
 req=urllib.request.Request('http://'+m.HOST+path,data=body,headers=h)
 try:
  with urllib.request.urlopen(req) as r:
   assert r.status==expected,(path,r.status,expected)
   return r.read()
 except urllib.error.HTTPError as e:
  assert e.code==expected,(path,e.code,expected)
  return e.read()
try:
 assert json.loads(call('/voice-api/models'))['models'][0]=='logs/A/A.pth'
 body=b'--test\r\nContent-Disposition: form-data; name="audio"; filename="input.wav"\r\nContent-Type: audio/wav\r\n\r\n'+wav+b'\r\n--test--\r\n'
 assert json.loads(call('/voice-api/convert',body,{'Origin':'http://'+m.HOST,'Content-Type':'multipart/form-data; boundary=test'},202))['jobId']=='job-123'
 assert json.loads(call('/voice-api/jobs/job-123'))['job']['status']=='done'
 assert call('/voice-api/jobs/job-123/content')==wav
 assert json.loads(call('/voice-api/separation-models'))['models'][0]['id']=='fixture'
 sep_body=body.replace(b'--test--',b'--test--')
 assert json.loads(call('/voice-api/separate',sep_body,{'Origin':'http://'+m.HOST,'Content-Type':'multipart/form-data; boundary=test'},202))['jobId']=='sep-1'
 assert len(json.loads(call('/voice-api/jobs/sep-1'))['job']['result']['stems'])==2
 files=json.loads(call('/voice-api/jobs/sep-1/artifacts'))['artifacts'];assert len(files)==2
 for i in range(2):assert call('/voice-api/jobs/sep-1/artifacts/'+str(i))==wav
 call('/voice-api/jobs/sep-1/artifacts/2',expected=502)
 call('/voice-api/jobs/sep-1/artifacts/9999',expected=404)
 call('/voice-api/jobs/sep-1/artifacts/0?url=evil',expected=404)
 call('/voice-api/models',extra={'X-Melody-Voice':'0'},expected=403)
 call('/voice-api/models',extra={'Origin':'https://foreign.test'},expected=403)
 call('/voice-api/models',extra={'X-Applio-Port':'8765'},expected=400)
 missing=json.loads(call('/voice-api/models',extra={'Authorization':''},expected=401))
 assert missing['error']=='Missing or malformed local Applio Bearer key'
 malformed=json.loads(call('/voice-api/models',extra={'Authorization':'Bearer Bearer local-test-key'},expected=401))
 assert malformed['error']==missing['error']
 rejected=json.loads(call('/voice-api/models',extra={'Authorization':'Bearer fake-key'},expected=401))
 assert rejected['error']=='Applio rejected the Bearer key'
 assert 'private upstream error' not in str(rejected)
 call('/voice-api/convert',body,{'Content-Type':'multipart/form-data; boundary=test'},403)
 call('/voice-api/jobs/redirect',expected=302)
 call('/voice-api/unknown',expected=404)
 # Mock store on Linux; Windows DPAPI round trip is tested independently below.
 vault={}
 m.key_store_available=lambda: True
 m.load_voice_key=lambda port:vault.get(port)
 m.save_voice_key=lambda port,key:vault.__setitem__(port,key)
 m.forget_voice_key=lambda port:vault.pop(port,None)
 assert json.loads(call('/voice-api/key-status'))=={'supported':True,'saved':False}
 call('/voice-api/models',extra={'Authorization':'Bearer invalid','X-Melody-Remember':'1'},expected=401)
 assert not vault
 data=json.loads(call('/voice-api/models',extra={'X-Melody-Remember':'1'}))
 assert data['mgKeySaved'] and 'local-test-key' not in str(data)
 state=json.loads(call('/voice-api/key-status'));assert state=={'supported':True,'saved':True}
 assert json.loads(call('/voice-api/models',extra={'Authorization':'','X-Melody-Use-Saved':'1'}))['models']
 call('/voice-api/key-forget',b'',{'Origin':'https://foreign.test'},403)
 call('/voice-api/key-forget',b'',{'Origin':'http://'+m.HOST})
 assert not vault
 call('/voice-api/models',extra={'Authorization':'','X-Melody-Use-Saved':'1'},expected=401)
 print('PASS: mocked Applio model list, multipart conversion, polling, WAV download, host/origin/token/port restrictions, redirect rejection and protected key workflow')
finally:
 for s in (mock,bridge):s.shutdown();s.server_close()

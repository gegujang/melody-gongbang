import io,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import local_bridge as bridge
from email.message import Message
from unittest.mock import patch
class Call:
    command='POST'
    def __init__(self,spec):
        raw=json.dumps(spec).encode()
        self.rfile=io.BytesIO(raw)
        self.headers=Message()
        self.headers['Content-Type']='application/json'
        self.headers['Content-Length']=str(len(raw))
        self.connection=type('C',(),{'settimeout':lambda *_:None})()
    def fail(self,c,msg):return c,msg
    def send_bytes(self,c,m,data):return c,json.loads(data)
def run(spec,origin='http://'+bridge.HOST):
    return bridge.Handler.write_lyrics(Call(spec),origin)
spec=dict(title='늦은 밤',theme='친구',genre='포크',mood='위로',duration=220)
with patch.object(bridge.VOICE_OPENER,'open') as post:
    assert run(spec,'https://example.org')[0]==403
    assert run(dict(spec,model='other'))[0]==400
    assert run(dict(spec,theme='x'*301))[0]==400
    assert not post.called
    post.return_value=io.BytesIO(json.dumps(dict(done=True,response='[Verse]\n안녕')).encode())
    assert run(spec)==(200,{'lyrics':'[Verse]\n안녕'})
    req=post.call_args.args[0]
    assert req.full_url=='http://127.0.0.1:11434/api/generate'
    assert json.loads(req.data)['model']=='qwen2.5:7b'
    post.return_value=io.BytesIO(b'{}')
    assert run(spec)[0]==502
print('PASS: local-only lyric request, mock generation, validation, response errors')

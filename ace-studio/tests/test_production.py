from pathlib import Path
import json,sys,io,wave,tempfile,types
from email.message import Message
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import local_bridge as b,training as tr
class Call:
    command='POST'
    def __init__(self,body,kind='application/json'):
        self.headers=Message()
        self.headers['Content-Type']=kind
        self.headers['Content-Length']=str(len(body))
        self.rfile=io.BytesIO(body)
    def fail(self,code,msg):return code,msg
    def send_bytes(self,code,mime,data):return code,json.loads(data)
origin='http://'+b.HOST
spec=json.dumps({'kind':'chords','style':'band','bars':[[60],[62]]}).encode()
def result(data):
    return io.BytesIO(json.dumps({'done':True,'response':json.dumps(data)}).encode())
for data,expected in [([1,2],200),([25,2],502),([1],502)]:
    with patch.object(b.VOICE_OPENER,'open',return_value=result(data)):
        assert b.Handler.music_plan(Call(spec),origin)[0]==expected
assert b.Handler.music_plan(Call(spec),'https://example.com')[0]==403
with tempfile.TemporaryDirectory() as temp:
    tr.ROOT=Path(temp)/'ds'
    tr.ENGINE=Path(temp)/'engine'
    tr.PYTHON=Path(temp)/'not-installed'
    buf=io.BytesIO()
    with wave.open(buf,'wb') as w:
        w.setparams((1,2,8000,0,'NONE',''));w.writeframes(b'\x00\x08'*80000)
    def send(name,rights):
        req=Call(buf.getvalue(),'audio/wav')
        for key,v in [('Train','1'),('Rights',rights),('Model',name),('Epochs','50')]:req.headers['X-MG-'+key]=v
        return tr.receive(req,origin,b.HOST)[0]
    assert send('A_test','no')==403 and send('../escape','yes')==400
    assert send('A_test','yes')==200 and send('A_test','yes')==409
    folder=tr.ROOT/'A_test'
    assert (folder/'audio'/'voice.wav').read_bytes()==buf.getvalue()
    stages=[]
    def stage(*args):stages.append(args)
    def index(name,algo):
        dest=tr.ENGINE/'logs'/name;dest.mkdir(parents=True)
        (dest/'test.pth').write_bytes(b'demo');(dest/'test.index').write_bytes(b'demo')
    core=types.SimpleNamespace(run_preprocess_script=stage,run_extract_script=stage,run_train_script=stage,run_index_script=index)
    with patch.dict(sys.modules,{'core':core}):
        tr.worker(folder,50)
    assert len(stages)==3 and stages[-1][6]==1
print('PASS: local music plan, response validation, consent, isolated dataset, mocked training and index')

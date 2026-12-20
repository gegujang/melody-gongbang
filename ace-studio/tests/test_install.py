import tempfile,json,sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pc_install as m
with tempfile.TemporaryDirectory() as folder:
    m.BASE=Path(folder)
    read=lambda name:(m.SOURCE/name).read_bytes()
    spec={'version':1,'files':{p:m.digest(read(p)) for p in m.FILES}}
    assert m.install(spec,read)==1
    def mock(name):
        return json.dumps(dict(spec,version=2)).encode() if name==m.META else read(name)
    with patch.object(m,'read_remote',mock):
        assert m.update()==2
    with patch.object(m,'read_remote',lambda p:json.dumps(dict(spec,version=3)).encode() if p==m.META else b'bad'):
        assert m.update()==2
    assert m.current()==2 and (m.BASE/'1').exists() and not (m.BASE/'3').exists()
print('PASS: isolated install, update and integrity failure fallback')

import importlib.util, os, tempfile, sys
from pathlib import Path
spec=importlib.util.spec_from_file_location("bridge",Path(__file__).resolve().parent.parent/"local_bridge.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
assert sys.platform=="win32", "Run actual DPAPI test on Windows"
with tempfile.TemporaryDirectory() as temp:
 os.environ['LOCALAPPDATA']=temp
 key='Bearer synthetic-fixture-only'
 m.save_voice_key('3000',key)
 path=m.key_path('3000')
 assert key.encode() not in path.read_bytes()
 assert m.load_voice_key('3000')==key
 assert m.load_voice_key('3001') is None
 m.save_voice_key('3000','Bearer replacement-test')
 assert m.load_voice_key('3000')=='Bearer replacement-test'
 m.forget_voice_key('3000')
 assert m.load_voice_key('3000') is None and not path.exists()
 print('PASS Windows user-bound DPAPI encryption, port isolation, replacement and deletion')

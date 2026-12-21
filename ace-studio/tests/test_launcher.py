"""Exercise startup without invoking the user's engine, browser or ports."""
from pathlib import Path
from unittest.mock import patch, MagicMock
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import local_bridge as m

with patch.object(m.socket,'create_connection',side_effect=ConnectionRefusedError):
    assert m.engine_state()=='free'
with patch.object(m.socket,'create_connection'),patch.object(m.VOICE_OPENER,'open') as op:
    response=op.return_value.__enter__.return_value
    response.read.return_value=b'{"code":200,"data":{"models_initialized":false}}'
    assert m.engine_state()=='online'
    response.read.return_value=b'{"status":"online"}'
    assert m.engine_state()=='conflict'
    response.read.return_value=(m.ROOT/'index.html').read_bytes()
    assert m.own_studio()
    response.read.return_value=b'other studio'
    assert not m.own_studio()
with patch.object(m,'engine_state',return_value='free'),patch.object(m,'os') as os,patch.object(m,'Path') as path,patch.object(m.shutil,'which',return_value='uv.exe'),patch.object(m.subprocess,'CREATE_NO_WINDOW',134217728,create=True),patch.object(m.subprocess,'Popen') as pop:
    os.name='nt'
    assert m.prepare_engine(False)=='editor'
    assert m.prepare_engine(True)=='starting'
    assert pop.call_args.args[0]==['uv.exe','run','acestep-api','--host','127.0.0.1','--port','8001']
    assert pop.call_args.kwargs['creationflags']==134217728
    # Reuse a slow starter. A genuine collision gets a new loopback port.
    with patch.object(m.time,'sleep'),patch.object(m,'engine_state',side_effect=['conflict','online']):
        assert m.prepare_engine(True)=='online' and pop.call_count==1
    with patch.object(m.time,'sleep'),patch.object(m,'engine_state',return_value='conflict'):
        assert m.prepare_engine(True)=='starting'
        assert m.engine_port!=8001 and pop.call_args.args[0][-1]==str(m.engine_port)
        assert pop.call_args.kwargs['env']['ACESTEP_API_PORT']==str(m.engine_port)
        assert m.UPSTREAM=='http://127.0.0.1:'+str(m.engine_port)
    m.set_port(8001)
    m.owned_engine=None
    pop.side_effect=OSError('mock')
    assert m.prepare_engine(True)=='failed'
with patch.object(m,'StudioServer',side_effect=OSError),patch.object(m,'own_studio') as own,patch.object(m,'engine_state',return_value='online') as eng,patch.object(m.webbrowser,'open') as browser:
    own.return_value=False
    assert m.run_studio(True)==1
    browser.assert_not_called();eng.assert_not_called()
    own.return_value=True
    assert m.run_studio(True)==0
    browser.assert_called_once_with('http://127.0.0.1:8765/')
for mode in ['online','conflict']:
    with patch.object(m,'StudioServer') as server,patch.object(m,'engine_state',return_value=mode),patch.object(m.subprocess,'Popen') as pop,patch.object(m.webbrowser,'open') as browser:
        assert m.run_studio(True)==0
        pop.assert_not_called()
        server.return_value.server_close.assert_called_once()
        browser.assert_called_once_with('http://127.0.0.1:8765/')
bat=(m.ROOT/'start-windows-cpu.bat').read_text()
for setting in ['ACESTEP_DEVICE=cpu','ACESTEP_DTYPE=float32','ACESTEP_INIT_LLM=false','ACESTEP_GENERATION_TIMEOUT=7200','ACESTEP_CONFIG_PATH=acestep-v15-turbo']:
    assert setting in bat
assert 'goto settings' in bat.split('choice /C')[0]
print('PASS launcher: existing studio, free engine, existing engine, editor, startup failure and conflicts')

# Local HTTP smoke test: no real engine or desktop session is involved.
import http.client,threading
with m.StudioServer(('127.0.0.1',0),m.Handler) as srv:
    thread=threading.Thread(target=srv.serve_forever,daemon=True)
    thread.start()
    def request(method,path,origin,extra=None):
        client=http.client.HTTPConnection(*srv.server_address,timeout=3)
        client.request(method,path,headers={'Host':m.HOST,'Origin':origin,**(extra or {})})
        r=client.getresponse()
        out=(r.status,r.getheader('Access-Control-Allow-Origin'),r.read())
        client.close()
        return out
    site='https://gegujang.github.io'
    assert request('GET','/studio-ready',site)==(200,site,b'MelodyGongbang/1')
    assert request('GET','/studio-ready','https://other.invalid')[0]==403
    assert request('GET','/api/health',site)[0]==403
    assert request('GET','/studio-state',site,{'X-Melody-State':'1'})[0]==403
    assert request('GET','/studio-state','http://'+m.HOST,{'X-Melody-State':'1'})[0]==200
    with patch.object(m,'engine_state',return_value='conflict'),patch.object(m.VOICE_OPENER,'open') as relay:
        assert request('GET','/api/v1/models','http://'+m.HOST)[0]==503
        relay.assert_not_called()
    assert request('POST','/studio-exit',site,{'X-Melody-Exit':'1'})[0]==403
    assert request('POST','/studio-exit','http://'+m.HOST)[0]==403
    assert request('POST','/studio-exit','http://'+m.HOST,{'X-Melody-Exit':'1'})[0]==200
    thread.join(3)
    assert not thread.is_alive()
print('PASS: web readiness marker only, local exit with explicit header')

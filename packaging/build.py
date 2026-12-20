"""Build the user-scoped Windows setup using GCC with Win64 ABI and GNU PE linker."""
from pathlib import Path
import os, json, subprocess, re, tempfile, struct, hashlib, sys
here=Path(__file__).resolve().parent
root=here.parent
spec=json.loads((root/'ace-studio/pc-release.json').read_text())
ver=str(spec['version'])
def canon(b):return b.replace(b'\r\n',b'\n').rstrip(b'\n')+b'\n'
files={}
for name,digest in spec['files'].items():
    assert re.fullmatch(r'(ace-studio/)?[A-Za-z0-9_-]+\.[a-z]+',name)
    data=canon((root/name).read_bytes())
    assert hashlib.sha256(data).hexdigest()==digest,name
    files[name]=data.replace(b'\n',b'\r\n') if name.endswith('.bat') else data
files['ace-studio/pc-release.json']=(root/'ace-studio/pc-release.json').read_bytes()
files['OPEN.cmd']=canon((here/'OPEN.cmd').read_bytes()).replace(b'\n',b'\r\n')
files['README.txt']=b'\xef\xbb\xbf'+(here/'README.md').read_bytes()
suffix='Preview-'+ver
shortcut='MelodyGongbang Preview '+ver+'.exe'
def wide(path):return 'L'+json.dumps('\\'+path.replace('/','\\'))
def payload():
    init=['#define DIR '+wide(suffix),'#define SHORTCUT '+wide(shortcut),'static const unsigned char launcher[]={'+','.join(map(str,launcher))+'};']
    calls=[];cleanup=[]
    for i,(name,data) in enumerate(files.items()):
        init.append('static const unsigned char data%d[]={%s};'%(i,','.join(map(str,data))))
        calls.append('if(!file(%s,data%d,sizeof(data%d)))return 0;'%(wide(name),i,i))
        cleanup.append('if(join(path,root,%s))DeleteFileW(path);'%wide(name))
    return '\n'.join(init+['static int unpack(void){']+calls+['return 1;}','static void cleanup_files(void){']+cleanup+['}'])
def run(*args,**kw):return subprocess.run(args,check=True,**kw)
def compile_launcher():
    flags=['-O2','-mabi=ms','-mno-red-zone','-fshort-wchar','-fpie','-ffreestanding','-fno-ident','-fno-asynchronous-unwind-tables','-fno-jump-tables','-Wall','-Werror']
    Path('version.h').write_text('#define FOLDER '+wide('MelodyGongbang/StudioPC/'+suffix))
    libs=[]
    for dll,funcs in {'kernel32':'GetFileAttributesW CreateDirectoryW CreateFileW WriteFile CloseHandle DeleteFileW RemoveDirectoryW ExitProcess GetSystemDirectoryW CreateProcessW WaitForSingleObject GetExitCodeProcess','user32':'MessageBoxW','shell32':'SHGetFolderPathW'}.items():
        Path('exports.def').write_text('LIBRARY '+dll+'.dll\nEXPORTS\n'+'\n'.join(funcs.split())+'\n')
        Path('stub.c').write_text(''.join('void '+fn+'(void){}\n' for fn in funcs.split()))
        run('gcc',*flags,'-c','stub.c')
        libs.append(dll+'.lib')
        run('ld','-mi386pep','--dll','--out-implib',libs[-1],'-o','stub.dll','exports.def','stub.o')
    run('gcc',*flags,'-I.','-c',str(here/'launcher.c'),'-o','launcher.o')
    run('ld','-mi386pep','--no-insert-timestamp','-e','entry','--subsystem','windows','--nxcompat','--dynamicbase','-s','-o','start.exe','launcher.o',*libs)
    return Path('start.exe').read_bytes(),flags,libs

def build(target):
    global launcher
    launcher,flags,libs=compile_launcher()
    Path('payload.h').write_text(payload())
    run('gcc',*flags,'-I.','-c',str(here/'setup.c'),'-o','setup.o')
    link=['ld','-mi386pep','--no-insert-timestamp','-e','entry','--subsystem','windows','--nxcompat','--dynamicbase','-s','-o',str(target),'setup.o',*libs]
    # RT_MANIFEST marks the process as a standard user, even with "Setup" in the name.
    manifest=b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><assemblyIdentity type="win32" name="MelodyGongbang.Preview" version="1.0.0.0" processorArchitecture="amd64"/><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo></assembly>'
    for addr in [0,None]:
        if addr is None:
            listing=subprocess.check_output(['objdump','-h',str(target)],text=True)
            addr=int(re.search(r'\.rsrc\s+\w+\s+(\w+)',listing)[1],16)-0x140000000
        block=b''.join(struct.pack('<IIHHHHII',0,0,0,0,0,1,k,v) for k,v in [(24,0x80000018),(1,0x80000030),(0,72)])
        Path('manifest.bin').write_bytes(block+struct.pack('<IIII',addr+88,len(manifest),65001,0)+manifest)
        Path('res.s').write_text('.section .rsrc,"a"\n.incbin "manifest.bin"\n')
        run('as','res.s','-o','res.o')
        run(*link,'res.o')
    exe=target.read_bytes()
    assert all(data in exe for data in files.values())
    print(target,len(exe),hashlib.sha256(exe).hexdigest())
if __name__=='__main__':
    target=Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as work:
        os.chdir(work);build(target)

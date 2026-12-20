import build
from build import payload, files, suffix, shortcut, here, run
import tempfile,os,subprocess
from pathlib import Path
with tempfile.TemporaryDirectory() as d:
    os.chdir(d)
    build.launcher=build.compile_launcher()[0]
    Path("payload.h").write_text(payload())
    Path('menu').mkdir();Path('desktop').mkdir()
    Path('mock.c').write_text(r'''
#include <stdio.h>
#include <unistd.h>
#include <stdlib.h>
#include <sys/stat.h>
#include "setup.c"
static char pathbuf[2048];
char *s(const W *a){int i=0;for(;a[i];i++)pathbuf[i]=(a[i]==92?47:a[i]);pathbuf[i]=0;return pathbuf;}
int MessageBoxW(H h,const W *t,const W *l,U n){return getenv("CANCEL")?7:6;}
int SHGetFolderPathW(H h,int id,H x,U flags,W*d){return join(d,L".",id==2?L"/menu":id==16?L"/desktop":L"")?0:1;}
int CreateDirectoryW(const W*p,H h){return mkdir(s(p),0700)==0;}
U GetFileAttributesW(const W*p){struct stat st;return stat(s(p),&st)?0xffffffff:S_ISDIR(st.st_mode)?16:128;}
H CreateFileW(const W*p,U a,U b,H h,U d,U e,H k){FILE*f=fopen(s(p),"wbx");return f?(H)f:(H)-1;}
int WriteFile(H f,const void *buf,U len,U*n,H h){if(getenv("FULL")&&len>10000)return 0;*n=fwrite(buf,1,len,f);return 1;}
int CloseHandle(H h){return fclose(h)==0;}
int DeleteFileW(const W*p){return unlink(s(p))==0;}
int RemoveDirectoryW(const W*p){return rmdir(s(p))==0;}
void ExitProcess(U rc){exit(rc);}
int main(){entry();}
''')
    run('gcc','-Wall','-Werror','-I.','-I'+str(here),'-fshort-wchar','mock.c','-o','mock')
    base=Path('MelodyGongbang/StudioPC')/suffix
    run('./mock',env={'CANCEL':'1'});assert not base.exists()
    assert subprocess.run(['./mock'],env={'FULL':'1'}).returncode==1 and not base.exists()
    run('./mock')
    for k,v in files.items():assert (base/k).read_bytes()==v,k
    assert (Path('menu')/shortcut).read_bytes()==build.launcher and suffix.encode('utf-16le') in build.launcher
    assert (Path('desktop')/shortcut).read_bytes()==(Path('menu')/shortcut).read_bytes()
    assert subprocess.run(['./mock']).returncode==2
    print('PASS: cancellation, rollback, extracted payload, start menu, duplicate prevention',len(files))

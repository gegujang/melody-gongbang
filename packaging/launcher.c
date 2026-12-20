// User-launched Windows GUI entry point. No autorun or elevation.
typedef unsigned short W;
typedef unsigned int U;
typedef void *H;
typedef struct {U cb; W *reserved,*desktop,*title; U x,y,w,h,cols,rows,color,flags; W show,len; void *extra; H in,out,err;} SI;
typedef struct {H process,thread; U pid,tid;} PI;
extern int SHGetFolderPathW(H,int,H,U,W*);
extern U GetSystemDirectoryW(W*,U);
extern int CreateProcessW(const W*,W*,H,H,int,U,H,const W*,SI*,PI*);
extern U WaitForSingleObject(H,U);
extern int GetExitCodeProcess(H,U*);
extern int CloseHandle(H);
extern int MessageBoxW(H,const W*,const W*,U);
extern void ExitProcess(U) __attribute__((noreturn));
#include "version.h"
static W folder[512],cmd[512],args[]=L"cmd.exe /d /c OPEN.cmd --desktop";
static SI si;
static PI pi;
static int append(W *dst,const W *s){
    U i=0;
    while(i<260 && dst[i])i++;
    while(*s && i<259)dst[i++]=*s++;
    dst[i]=0;
    return !*s && i<260;
}
void entry(void){
    U code=1,n=GetSystemDirectoryW(cmd,512);
    si.cb=sizeof(si);
    if(n && n<250 && append(cmd,L"\\cmd.exe") &&
       !SHGetFolderPathW(0,28,0,0,folder) && append(folder,FOLDER) &&
       CreateProcessW(cmd,args,0,0,0,0x08000000,0,folder,&si,&pi)){
        CloseHandle(pi.thread);
        if(WaitForSingleObject(pi.process,0xffffffff)==0)GetExitCodeProcess(pi.process,&code);
        CloseHandle(pi.process);
    }
    if(code)MessageBoxW(0,L"작업실을 열 수 없습니다. uv 또는 Python 설치와 8765 포트를 확인하세요. 설치 폴더의 OPEN.cmd를 실행하면 세부 오류를 볼 수 있습니다.",L"멜로디공방",48);
    ExitProcess(code);
}

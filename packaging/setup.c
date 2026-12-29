// Per-user Windows x64 installer. All payload bytes come from the release manifest.
typedef unsigned short W;
typedef unsigned int U;
typedef void *H;
extern int MessageBoxW(H,const W*,const W*,U);
extern int SHGetFolderPathW(H,int,H,U,W*);
extern int CreateDirectoryW(const W*,H);
extern U GetFileAttributesW(const W*);
extern H CreateFileW(const W*,U,U,H,U,U,H);
extern int WriteFile(H,const void*,U,U*,H);
extern int CloseHandle(H);
extern int DeleteFileW(const W*);
extern int MoveFileW(const W*,const W*);
extern int RemoveDirectoryW(const W*);
extern void ExitProcess(U) __attribute__((noreturn));
static W root[512],path[512],menu[512],start[512],desktop[512];
static const W title[]=L"멜로디공방 · 설치";
static int join(W *dst,const W *base,const W *suffix){
    U n=0;
    while(*base && n<250)dst[n++]=*base++;
    if(*base)return 0;
    while(*suffix && n<250)dst[n++]=*suffix++;
    dst[n]=0;
    return !*suffix;
}
static int write_new(const W *name,const void *data,U size){
    H handle=CreateFileW(name,0x40000000,0,0,1,128,0);
    if(handle==(H)-1)return 0;
    U n=0;
    int ok=WriteFile(handle,data,size,&n,0)&&n==size;
    if(!CloseHandle(handle))ok=0;
    if(!ok)DeleteFileW(name);
    return ok;
}
static int prepare(const W *dir){
    U attr=GetFileAttributesW(dir);
    if(attr==0xffffffff)return CreateDirectoryW(dir,0);
    return (attr&0x410)==0x10;
}
static int file(const W *suffix,const unsigned char *data,U n){
    return join(path,root,suffix)&&write_new(path,data,n);
}
#include "payload.h"
static void fail(void){
    MessageBoxW(0,L"설치할 수 없습니다. 사용자 폴더의 경로 길이와 쓰기 권한, 디스크 여유 공간을 확인하세요. 기존 설치 파일은 유지됩니다.",title,16);
    ExitProcess(1);
}
void entry(void){
    if(MessageBoxW(0,L"멜로디공방 공개 시험판을 현재 Windows 사용자에게 설치할까요?\n\n시작 메뉴에 실행 항목을 추가합니다. 기존 곡과 모델은 유지합니다.\nAI 작곡은 설치된 ACE-Step 1.5와 uv를 사용합니다.\n설치 과정에서 인터넷 연결이나 관리자 권한은 필요하지 않습니다.",title,0x124)!=6)ExitProcess(0);
    if(SHGetFolderPathW(0,28,0,0,path)!=0 || SHGetFolderPathW(0,2,0,0,menu)!=0)fail();
    if(!join(root,path,L"\\MelodyGongbang")||!prepare(root))fail();
    if(!join(path,root,L"\\StudioPC")||!prepare(path))fail();
    if(!join(root,path,DIR)||!join(start,menu,SHORTCUT))fail();
    if(GetFileAttributesW(root)!=0xffffffff||GetFileAttributesW(start)!=0xffffffff){
        MessageBoxW(0,L"같은 버전의 설치 폴더 또는 시작 메뉴 항목이 이미 있습니다. 시작 메뉴에서 MelodyGongbang Preview를 검색하세요. 중복 설치하지 않았습니다.",title,64);
        ExitProcess(2);
    }
    if(!CreateDirectoryW(root,0))fail();
    if(!join(path,root,L"\\ace-studio")||!CreateDirectoryW(path,0)){RemoveDirectoryW(root);fail();}
    if(!unpack()||!write_new(start,launcher,sizeof(launcher))){
        cleanup_files();
        join(path,root,L"\\ace-studio");RemoveDirectoryW(path);RemoveDirectoryW(root);fail();
    }
    if(MessageBoxW(0,L"바탕화면에 멜로디공방 실행 아이콘도 만들까요?\n기존 아이콘은 덮어쓰지 않습니다.",title,0x24)==6){
        if(SHGetFolderPathW(0,16,0,0,desktop)!=0||!join(path,desktop,SHORTCUT)||!write_new(path,launcher,sizeof(launcher)))
            MessageBoxW(0,L"바탕화면에 실행 파일을 추가하지 못했습니다. 시작 메뉴에서 실행하세요.",title,48);
    }
    MessageBoxW(0,L"설치를 마쳤습니다.\n\nWindows 시작 메뉴에서 MelodyGongbang Preview 뒤의 새 버전 숫자를 확인하여 실행하세요.\n이전 작업실이 열려 있다면 곡을 저장하고 먼저 작업실 종료를 누르세요. 사용 후 작업실 종료를 누르세요.",title,64);
    ExitProcess(0);
}

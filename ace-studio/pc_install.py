"""User-scoped Windows installer. Optional update at launch, never in the background."""
from pathlib import Path
from urllib.request import urlopen
from concurrent.futures import ThreadPoolExecutor
import os, hashlib, json, shutil, tempfile, sys, subprocess

BASE=Path(os.environ.get("LOCALAPPDATA",str(Path.home()))) / "MelodyGongbang" / "StudioPC"
SOURCE=Path(__file__).resolve().parents[1]
REMOTE="https://raw.githubusercontent.com/gegujang/melody-gongbang/main/"
FILES="dsp.js mix.js studio_tracks.js synth.js score.js".split()+[
    "ace-studio/"+n for n in """index.html voice.html cloud.html piano.js timeline.js production.js
    pro.js cubase.js studio.js voice.js cloud.js pitch.js local_bridge.py training.py
    start-windows.bat start-windows-cpu.bat start-voice-engine.bat pc_install.py""".split()]
META="ace-studio/pc-release.json"

def canonical(data):
    return data.replace(b"\r\n",b"\n").rstrip(b"\n")+b"\n"

def digest(data):
    return hashlib.sha256(canonical(data)).hexdigest()

def read_remote(path):
    with urlopen(REMOTE+path,timeout=8) as reply:
        if reply.geturl()!=REMOTE+path:
            raise ValueError("Unexpected download host")
        data=reply.read(2_000_001)
        if len(data)>2_000_000:
            raise ValueError("File too large")
        return data

def atomic(path,value):
    tmp=path.with_suffix(".new")
    tmp.write_text(value,encoding="utf-8")
    tmp.replace(path)

def version(meta):
    v=meta["version"]
    if type(v)!=int or not 1<=v<=99999999999 or set(meta["files"])!=set(FILES):
        raise ValueError("Unsupported release")
    return v

def install(meta,read):
    v=version(meta)
    BASE.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BASE) as tmp:
        target=Path(tmp)/"studio"
        (target/"ace-studio").mkdir(parents=True)
        def copy(name):
            data=canonical(read(name))
            if digest(data)!=meta["files"][name]:
                raise ValueError("File mismatch: "+name)
            if name.endswith(".bat"):
                data=data.replace(b"\n",b"\r\n")
            (target/name).write_bytes(data)
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(copy,FILES))
        (target/META).write_text(json.dumps(meta),encoding="utf-8")
        dest=BASE/str(v)
        if dest.exists():
            if not all(digest((dest/f).read_bytes())==meta["files"][f] for f in FILES):
                raise ValueError("Existing files differ. Keep your original folder.")
        else:
            target.rename(dest)
        atomic(BASE/"current.txt",str(v))
    return v

def current():
    return int((BASE/"current.txt").read_text(encoding="utf-8"))

def update():
    v=current()
    try:
        spec=json.loads(read_remote(META))
        if version(spec)>v:
            return install(spec,read_remote)
    except (ValueError,TypeError,KeyError,OSError) as error:
        print("Update skipped. Using existing studio.",error)
    return v

def main():
    if os.name!="nt":
        raise SystemExit("Windows only")
    if "--launch" in sys.argv:
        v=update() if (BASE/"auto.txt").exists() else current()
        folder=BASE/str(v)/"ace-studio"
        raise SystemExit(subprocess.call(["cmd.exe","/d","/c","start-windows-cpu.bat"],cwd=folder))
    spec=json.loads((SOURCE/META).read_text(encoding="utf-8"))
    if (BASE/"current.txt").exists() and version(spec)<current():
        raise SystemExit("A newer version is installed.")
    v=install(spec,lambda name:(SOURCE/name).read_bytes())
    shutil.copyfile(SOURCE/"ace-studio"/"pc_install.py",BASE/"launch.py")
    switch=BASE/"auto.txt"
    if input("Enable updates from gegujang/melody-gongbang on launch? [y/N] ").strip().lower()=="y":
        atomic(switch,"enabled")
    else:
        switch.unlink(missing_ok=True)
    launcher='@echo off\r\nuv run --no-project --python 3.11 python "%LOCALAPPDATA%\\MelodyGongbang\\StudioPC\\launch.py" --launch\r\nif errorlevel 1 pause\r\n'
    menu=Path(os.environ["APPDATA"])/"Microsoft"/"Windows"/"Start Menu"/"Programs"
    menu.mkdir(parents=True,exist_ok=True)
    (menu/"MelodyGongbang Studio.cmd").write_bytes(launcher.encode("ascii"))
    print("Installed",v,"- Start menu > MelodyGongbang Studio")

if __name__=="__main__":
    main()

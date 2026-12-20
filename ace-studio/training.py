"""Local-only training for compatible Applio Python packages."""
import io, json, os, re, subprocess, sys, threading, wave
from pathlib import Path

HOME = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "MelodyGongbang"
ENGINE = HOME / "VoiceEngine" / "Applio"
PYTHON = ENGINE / "env" / "python.exe"
ROOT = HOME / "VoiceDataset"
LOCK = threading.Lock()
active = None

def progress(folder, label):
    pending = folder / "state.tmp"
    pending.write_text(label, encoding="utf-8")
    pending.replace(folder / "state.txt")

def worker(folder, epochs):
    import inspect
    sys.path.insert(0, str(ENGINE))
    import core
    model = folder.name
    logs = ENGINE / "logs" / model
    if logs.exists():
        raise ValueError("Existing model")
    stages = [
        ("전처리", "run_preprocess_script", (model, str(folder / "audio"), 40000, 2, "Automatic", False, False, .7, 3., .3)),
        ("특징 추출", "run_extract_script", (model, "rmvpe", 2, 0, 40000, "contentvec")),
        ("모델 학습", "run_train_script", (model, 10, False, True, epochs, 40000, 1, 0, True, False)),
        ("인덱스 생성", "run_index_script", (model, "Auto"))
    ]
    for _, name, args in stages:
        inspect.signature(getattr(core, name)).bind(*args)
    for label, name, args in stages:
        progress(folder, label)
        result = getattr(core, name)(*args)
        if inspect.isgenerator(result):
            for line in result:
                print(line, flush=True)
        else:
            print(result, flush=True)
        if result is False:
            raise RuntimeError(name)
    weights = [f for f in logs.rglob("*.pth") if f.stat().st_size and not f.name.startswith(("G_", "D_"))]
    if not weights or not any(f.stat().st_size for f in logs.rglob("*.index")):
        raise RuntimeError("Missing inference weights or feature index")
    progress(folder, "가중치와 인덱스 확인 완료 · "+str(logs))

def receive(handler, origin, host):
    global active
    def reply(data):
        return handler.send_bytes(200, "application/json", json.dumps(data).encode())
    if handler.headers.get("X-MG-Train") != "1":
        return handler.fail(403, "Local studio required")
    if handler.command == "GET":
        with LOCK:
            if not active:
                return reply({"message":"대기 중", "running":False})
            proc, folder = active
            state = (folder / "state.txt").read_text(encoding="utf-8")
            running = proc is not None and proc.poll() is None
            if proc is not None and not running and (proc.returncode or not state.startswith("가중치")):
                state = "학습 결과 미확인 · Applio 호환성과 로그를 확인하세요. "+str(folder / "training.log")
            return reply({"message":folder.name+" · "+state,"running":running})
    if handler.command != "POST" or origin != "http://"+host or handler.headers.get("X-MG-Rights") != "yes":
        return handler.fail(403, "Local permission required")
    name = handler.headers.get("X-MG-Model", "")
    epochs = handler.headers.get("X-MG-Epochs", "")
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{2,39}", name) or re.fullmatch(r"(?i:con|prn|aux|nul|com\d|lpt\d)", name) or epochs not in ("50","100","200"):
        return handler.fail(400,"모델명과 학습 횟수를 확인하세요.")
    try:
        size=int(handler.headers.get("Content-Length","0"))
        if handler.headers.get_content_type()!="audio/wav" or not 44<size<=160*1024*1024:
            raise ValueError()
        data=handler.rfile.read(size)
        with wave.open(io.BytesIO(data),"rb") as wav:
            n=wav.getnframes()
            if len(data)!=size or wav.getnchannels()!=1 or wav.getsampwidth()!=2 or not 8000<=wav.getframerate()<=96000 or not 10<=n/wav.getframerate()<=1800 or len(wav.readframes(n))!=2*n:
                raise ValueError()
    except (ValueError, EOFError, wave.Error):
        return handler.fail(400,"10초~30분 모노 WAV가 필요합니다.")
    with LOCK:
        if active and active[0] and active[0].poll() is None:
            return handler.fail(409,"기존 학습이 진행 중입니다.")
        folder=ROOT/name
        if folder.exists() or (ENGINE/"logs"/name).exists():
            return handler.fail(409,"같은 이름이 있습니다. 새 모델명을 사용하세요.")
        try:
            folder.mkdir(parents=True,exist_ok=False)
            (folder/"audio").mkdir()
            (folder/"audio"/"voice.wav").write_bytes(data)
            if not PYTHON.is_file() or not (ENGINE/"core.py").is_file() or handler.headers.get("X-MG-Mode")!="train":
                progress(folder,"데이터 준비 완료 · Applio 학습 → 폴더 경로 입력에서 선택하세요. "+str(folder/"audio"))
                active=(None,folder)
                return reply({"running":False})
            progress(folder,"학습 엔진 검사")
            with (folder/"training.log").open("wb") as log:
                proc=subprocess.Popen([str(PYTHON),str(Path(__file__).resolve()),name,epochs],cwd=ENGINE,stdout=log,stderr=subprocess.STDOUT)
            active=(proc,folder)
            return reply({"running":True})
        except OSError:
            return handler.fail(500,"저장 권한 및 Applio 실행 환경을 확인하세요.")

if __name__=="__main__":
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{2,39}",sys.argv[1]):
        raise ValueError("Invalid name")
    folder,epochs=ROOT/sys.argv[1],int(sys.argv[2])
    sys.argv=sys.argv[:1]
    worker(folder,epochs)

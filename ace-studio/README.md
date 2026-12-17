# 멜로디공방 AI 작곡 스튜디오

ACE-Step 1.5 공식 REST API 연동. 기존 멜로디공방 기능과 별도 페이지입니다. 모델은 GitHub Pages에서 실행되지 않습니다. 엔진 실행 전에는 실제 음원이 생성되지 않습니다.

## Windows 개인 PC (무료 로컬 실행)

1. Git for Windows(https://git-scm.com/download/win)와 uv(https://docs.astral.sh/uv/getting-started/installation/)를 설치합니다. NVIDIA GPU 드라이버도 최신으로 준비하세요.
2. 멜로디공방 저장소를 ZIP으로 다운로드해 압축을 풉니다. ace-studio 폴더의 start-windows.bat을 실행합니다.
3. 최초 실행 시 공식 ACE-Step 저장소를 PC에 내려받고 의존성/기본 모델을 설치합니다. 용량이 수 GB 이상 필요하며 시간이 걸립니다. 엔진 창과 스튜디오 창을 닫지 마세요.
4. 스튜디오가 열리면 엔진 창에서 API 초기화가 끝난 뒤 ‘엔진 연결 확인’을 클릭합니다.
5. Standard Turbo로 10~30초 생성부터 시험하고, 잘 되면 220초로 늘립니다. 고음질 모델은 선택 후 ‘선택 모델 불러오기’를 누릅니다. 실패하면 기본 모델로 돌아가세요.
6. 모델 설치가 막히면 공식 설치 문서와 GPU 호환성 안내를 참고하세요: https://github.com/ACE-Music/ACE-Step-1.5

대체 방법: 이미 ACE-Step API를 실행하고 있다면 Python 3.11 이상으로 local_bridge.py를 실행하면 됩니다. 이 브리지는 127.0.0.1:8765에서만 동작하며 127.0.0.1:8001로만 전달합니다. 외부에 포트를 공개하지 마세요.

## 온라인 페이지

연결할 자체 ACE-Step API 주소를 넣고 연결 확인을 누릅니다. 원격 서버에는 HTTPS, API 인증, 해당 웹사이트에 대한 제한된 CORS, 접근 제어, 작업/비용 제한이 필요합니다. 공개 GitHub Pages에는 비밀 키를 넣지 마세요. API 키는 입력 시 메모리에만 유지됩니다. 웹 브라우저가 localhost 연결을 차단하면 위의 로컬 스튜디오 방식으로 실행하세요.

## 모델

- Standard Turbo: 기본 2B, 8 steps.
- Standard SFT: 2B, 50 steps.
- XL Turbo: 4B, 8 steps.
- XL SFT: 4B, 50 steps.
- XL은 최소 12GB VRAM에 offload/quantization이 필요한 구성일 수 있으며 20GB 이상 권장. 장치별 설정은 공식 문서를 따릅니다. 모델 설치/전환은 GPU의 메모리 및 서버 버전에 따라 실패할 수 있습니다. 4GB 내외 저사양은 Standard Turbo와 LM 비활성화를 권장합니다.

가사, 스타일, 조성, 빠르기, 길이, 보컬, WAV/FLAC/MP3를 전달하고, 서버가 반환한 오디오를 미리 듣고 저장합니다. 생성 조건 정확성은 모델에 따라 달라집니다. LM 옵션은 LM이 초기화된 경우에만 켭니다. 악기별 MIDI 및 원곡 보존 커버는 기존 작업실/향후 연동 대상입니다. V1 Flash는 모델의 음악 생성 서비스에 별도 라이선스가 필요하여 제외합니다.

참조: https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/API.md
공개 모델: https://huggingface.co/ACE-Music/acestep-v15-xl-turbo

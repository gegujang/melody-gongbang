# 멜로디공방 AI 작곡 스튜디오

ACE-Step 1.5 공식 REST API 연동. 기존 멜로디공방 기능과 별도 페이지입니다. 모델은 GitHub Pages에서 실행되지 않습니다. 엔진 실행 전에는 실제 음원이 생성되지 않습니다.

## Windows 개인 PC (무료 로컬 실행)

1. Git for Windows(https://git-scm.com/download/win)와 uv(https://docs.astral.sh/uv/getting-started/installation/)를 설치합니다. NVIDIA GPU 드라이버도 최신으로 준비하세요.
2. 멜로디공방 저장소를 ZIP으로 다운로드해 압축을 풉니다. ace-studio 폴더의 start-windows.bat을 실행합니다.
3. 최초 실행 시 공식 ACE-Step 저장소를 PC에 내려받고 의존성/기본 모델을 설치합니다. 용량이 수 GB 이상 필요하며 시간이 걸립니다. 엔진 창과 스튜디오 창을 닫지 마세요.
4. 스튜디오가 열리면 엔진 창에서 API 초기화가 끝난 뒤 ‘엔진 연결 확인’을 클릭합니다.
5. Standard Turbo로 10~30초 생성부터 시험하고, 잘 되면 220초로 늘립니다. 고음질 모델은 선택 후 ‘선택 모델 불러오기’를 누릅니다. 실패하면 기본 모델로 돌아가세요.
6. 모델 설치가 막히면 공식 설치 문서와 GPU 호환성 안내를 참고하세요: https://github.com/ACE-Music/ACE-Step-1.5

대체 방법: 이미 ACE-Step API를 실행하고 있다면 Python 3.11 이상으로 local_bridge.py를 실행하면 됩니다. 이 브리지는 127.0.0.1:8765에서만 동작합니다. 작곡 API는 127.0.0.1:8001, 선택한 Applio Workflow API는 별도의 로컬 포트에만 전달합니다. 외부에 포트를 공개하지 마세요.

### 간편 설치 (GTX 1650 SUPER, Windows)

1. [멜로디공방 전체 ZIP](https://github.com/gegujang/melody-gongbang/archive/refs/heads/main.zip)을 다운로드해 압축을 모두 풉니다.
2. `ace-studio/setup-windows-low-vram.bat`을 더블 클릭합니다. Git과 uv가 없다면 공식 Windows Package Manager 설치 여부를 각각 묻습니다. Y를 누르면 설치를 시작합니다. 설치 직후 PATH 문제가 있으면 창을 닫고 다시 실행하세요.
3. 최초 실행에는 ACE-Step 및 모델 다운로드가 필요합니다. 엔진 창에서 API 준비가 끝나면 자동으로 열린 로컬 스튜디오에서 연결 확인 후 10~30초짜리 Standard Turbo 테스트를 진행하세요.
4. i9-10900K / RAM 128GB / C 드라이브 여유 236GB / GTX 1650 SUPER 4GB 같은 환경은 이 프로필부터 권장합니다. 128GB RAM은 CPU 오프로드에 도움이 되지만 4GB VRAM을 늘리지 않습니다. XL 실행은 공식 GPU 지원 범위를 벗어나므로 별도로 검증할 때까지 선택하지 마세요.

설치 스크립트는 Windows 실기에서 테스트하지 않았습니다. 오류가 있으면 화면의 오류 메시지로 진단하세요.

## GTX 1650 SUPER / 4GB VRAM 전용 실행

- 위의 Git 및 uv 설치 후 `start-windows-low-vram.bat`을 실행합니다. 이미 ACE-Step을 실행 중이면 먼저 기존 엔진 창을 닫으세요.
- CUDA(NVIDIA) 및 CPU 오프로드를 사용하고, LM과 Flash Attention은 끕니다. ACE-Step의 GPU 감지에 따른 INT8 양자화 설정을 활용합니다. Intel UHD 630 메모리는 NVIDIA VRAM에 합산되지 않습니다.
- Standard Turbo만 우선 선택하고, LM 음악 구성 보조는 체크하지 마세요. 한 번에 한 곡, 10~30초부터 시험한 뒤 60초, 120초, 220초로 늘리세요. WAV 권장.
- XL Turbo/SFT는 이 GPU의 공식 지원 범위를 벗어납니다. 원격 고성능 GPU 또는 업그레이드 PC에서 선택하세요. 실제 GTX 1650 SUPER 환경에서 실행 성공 및 속도는 검증 전입니다.
- 메모리 부족 시 다른 GPU 사용 앱을 종료하고 짧은 곡으로 다시 시도하세요. C 드라이브 여유 공간과 시스템 RAM도 확인하세요.
- GPU 공식 안내: https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/GPU_COMPATIBILITY.md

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


## 개인 AI 보컬 (공개 베타 / PC 로컬 자동 연결 시험판)

- 공개 웹에서는 원본/변환 A/B 비교, 직접 보컬·MR 파일 선택 및 WAV 합성 기능만 사용합니다. 자동 API 연결 및 키 입력은 `http://127.0.0.1:8765/voice.html`에서만 활성화됩니다.
- Applio Desktop의 `API 및 워크플로`에서 표시되는 로컬 포트(일반적으로 3000) 및 키를 로컬 스튜디오 입력칸에 넣으세요. 키는 저장하지 않습니다. 스크린샷, GitHub, 공개 URL에 키를 올리지 마세요. Bridge Mode 및 외부 포트 공개는 불필요합니다.
- 모델 목록 조회 → 설치된 보컬/반주 2트랙 모델 선택 → 곡 분리(CPU 우선) → 학습 보컬 모델 및 동일 임베더·인덱스 선택 → 변환 → A/B 비교 → MR 합성 및 개별 WAV 출력. 모델이 없으면 Applio에서 설치하고 다시 조회하세요. 원본과 같은 출발점의 음원을 사용하고 타이밍을 확인하세요.
- 모델/음원은 본인 또는 사용 허락을 받은 것만 사용하세요. 상용 이용 전 개별 모델, 구성요소와 음원의 이용 조건을 확인하세요. 학습과 자동 변환 엔진은 PC에 별도로 설치해야 합니다.
- 검증: `node ace-studio/tests/voice-workflow.test.cjs`, `python ace-studio/tests/test_voice_bridge.py` (모의 API 및 테스트 신호). 실제 Windows Desktop 버전의 호환성, 음질, 실행 시간은 사용 환경에서 별도 확인해야 합니다. 시험판을 실제 엔진의 성공 보장으로 해석하지 마세요.

### ChamMuse 완곡 시험

1. ACE-Step에서 이미 만든 WAV를 사용하며 작곡 설정은 변경하지 않습니다. 4GB GPU의 동시 작업을 피합니다.
2. 로컬 보컬 작업실에 Applio를 연결합니다. 모델명이 정확히 `ChamMuse.pth`인 파일이 하나면 기본 후보로 선택됩니다. 권한, 모델, 학습 임베더를 직접 확인하세요. 인덱스가 없는 모델은 indexRate 0으로 변환합니다. 결과 슬롯 A를 사용합니다.
3. 먼저 10~20초 보컬로 피치 0 / RMVPE / WAV 변환을 확인한 뒤, 같은 곡의 완곡 보컬 WAV(최대 100MB)를 변환합니다. 동일한 시작점과 전체 길이를 유지한 반주 WAV를 준비하세요. 변환 경과 시간 표시에는 요청, 대기, 다운로드가 포함됩니다.
4. 비교 화면에서 원본과 A의 시작·중간·마지막 구간을 확인합니다. 음정, 발음, 잡음, 타이밍을 체크합니다. A를 믹스에 보내고 보컬/반주 0dB, 지연 0ms에서 시작합니다. 필요하면 지연과 음량을 조정합니다. 큰 시간차는 잘못된 파일/변환을 먼저 확인합니다.
5. 완성곡, 보컬, 반주 WAV를 각각 저장하고 Cubase에서 동일한 시작점으로 확인합니다. Azzi_Voice_Test를 B에 등록하면 동일 조건으로 비교할 수 있습니다. 실제 Windows에서의 변환 시간 및 음질은 아직 미검증입니다.

### 보컬 중저음 음색 EQ
- 믹스 화면에서 원음 유지(기본), 따뜻한 남성 중저음, 묵직한 락발라드를 선택하고 강도 0~100%를 조절합니다. 완곡과 보정 보컬을 미리 듣고 각각의 WAV를 저장합니다.
- 보컬 전용 EQ만 적용하며 반주는 기존 믹스 음량 및 공통 피크 보호 외에 변경하지 않습니다. 피치 이동, 포먼트 변환, 재학습, 음질 향상을 보장하지 않습니다. 기본 원음과 비교하고 필요하면 강도를 낮추세요.
- 테스트 신호로 EQ의 중저음 강조·고역 감쇠, 원음 우회, 길이와 주파수 유지, WAV 합성 재구성을 검사합니다. 실제 가창 음질은 사용자 PC에서 청취 시험이 필요합니다.

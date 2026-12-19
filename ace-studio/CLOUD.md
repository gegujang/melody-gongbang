# Replicate 선택형 클라우드 작곡 (PC 시험판)

기존 ACE-Step 및 Applio는 그대로 유지됩니다. AI 작곡 화면에서 클라우드 메뉴를 직접 선택합니다. 공개 GitHub Pages는 안내만 표시하고 키 입력과 실행을 차단합니다. 로컬 스튜디오(127.0.0.1:8765)의 브리지가 HTTPS로 Replicate에 연결합니다.

- 모델: [fishaudio/ace-step-1.5 고정 버전](https://replicate.com/fishaudio/ace-step-1.5/versions/6c68306baeead29595cb7f2193a95b06971b10bbc52e211d7c1d312a3f660ae5/api). 10~240초, 1곡, MP3, LM thinking 비활성화. 비용은 [모델 가격](https://replicate.com/fishaudio/ace-step-1.5)을 확인하세요. 실제 작업은 사용자 계정으로 실행하며 본 시험에서 유료 작업을 실행하지 않았습니다.
- [계정 키 관리](https://replicate.com/account/api-tokens)에서 만든 키는 로컬 화면에만 입력하세요. 쿠키/저장소/로그에 저장하지 않으며 공개 웹에는 입력하지 마세요. 키는 고정 Replicate API 주소로만 전달합니다. 개인 녹음·학습 모델 업로드 없음.
- 가사/스타일/길이/조성을 입력하고 비용 및 외부 전송에 동의한 다음 한 곡 생성합니다. 10분 서버 취소 기한을 요청하나 결제 상한은 아닙니다. 취소한 작업의 사용량은 과금될 수 있으며 네트워크 오류 시 재실행 전 Replicate 작업 기록을 확인합니다.
- 결과는 MP3로 내려받은 후 기존 작업실에서 사용합니다. API 결과는 기본 보관 기간 내 저장하세요. 로컬 WAV 작업과 별도입니다. 추후 다른 고품질 모델 및 서버측 과금·접근 제어를 검토합니다.
- 시험: `python ace-studio/tests/test_cloud_bridge.py`, `python ace-studio/tests/test_voice_bridge.py`, `node --check ace-studio/cloud.js`. 모의 API 기반이며 실제 비용·생성 시간·음질·Windows 브라우저 호환은 검증 전입니다.

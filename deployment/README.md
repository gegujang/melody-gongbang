# 멜로디공방 대표 주소 연결

Cloudflare에서 melodygongbang.com의 프록시와 현행 리디렉션을 확인하고 기존 규칙을 백업한다. GitHub Pages가 대표 주소로 되돌아오지 않는지 먼저 확인한다. 도메인 이전이나 CNAME 변경 없이 home-redirect.json의 단일 규칙만 Single Redirects에 추가한다. 저장소 병합만으로 이 규칙이 활성화되지는 않는다.

루트의 GET과 HEAD만 302로 작업실에 연결한다. 주소창은 GitHub Pages로 변경되며 기존 브라우저 보관함의 출처를 유지한다. 쿼리 문자열은 전달하지 않는다. /app/과 기존 하위 경로, www, API, PC 주소는 그대로 둔다. 적용 후 새 창에서 루트와 /app/ 양쪽의 최종 화면을 확인하고, 기존 작업실에서 보관함과 설치 페이지를 점검한다. 문제가 있으면 추가한 규칙만 비활성화한다.

## 공개 베타 2026122107

대표 주소를 유지할 때는 배포 전에 python deployment/home.py 로 동일한 8개 메뉴를 생성하고 node deployment/entry.test.mjs 로 검사한다. entry.mjs 는 루트 화면만 제공한다. 기존 편집기와 보관함은 기존 출처에서 연다. 기존 /app/ Worker는 유지한다. 루트 전용 Worker가 준비된 후에만 루트 리디렉션을 끈다. 복구 시 리디렉션을 다시 켠다.

## 유료 서비스 전 확인 항목

- [ACE-Step](https://github.com/ACE-Music/ACE-Step-1.5/blob/main/LICENSE), [Applio](https://github.com/IAHispano/Applio/blob/main/LICENSE), [Demucs](https://github.com/facebookresearch/demucs/blob/main/LICENSE) 소스는 MIT로 표기된다. 배포물의 버전별 저작권 고지, [Applio 이용 조건](https://github.com/IAHispano/Applio/blob/main/TERMS_OF_USE.md), 별도 Desktop 제품, MDX 가중치, 음성 모델과 샘플 음원의 허용 범위는 각각 검토한다. 미확인 모델은 상용 목록에 포함하지 않는다.
- 브라우저 저장소와 PC 프로젝트 파일을 구분한다. 기기 전환 전 .mgp와 MIDI를 따로 저장한다. 녹음·학습·변환과 공개 이용에 대한 동의 범위 및 삭제 방법을 정한다.
- 기본 체험은 계정 없이 진행한다. 클라우드 처리는 선택한 경우에만 제공하며 실제 서비스 전 건별 원가, 최대 사용량, 실패 건 처리와 환불 기준을 확정한다. 결제와 회원 데이터 수집은 활성화하지 않는다.
- 실제 Windows x64 설치·재시작, CPU Float32 220초 작곡 및 승인된 음성 변환, Cubase 12 재입력, 모바일 브라우저 복원을 통과한 뒤 상용화를 별도로 판단한다.

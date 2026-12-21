'use strict';
// Fixed local answers. No network, logs, storage, or interpolation of user input.
const topics=[
 ['개인정보는 어떻게 삭제하나요?',/개인정보|삭제|탈퇴|지우|파기|철회|잊어|보안|정보유출/,
  '필요한 곡을 먼저 파일로 저장하세요. 내 음악에서 곡을 삭제하고 휴지통이 있으면 비우세요. 웹과 PC 보관함은 따로 관리됩니다.\n학습 데이터와 다운로드 파일은 각 폴더에 남을 수 있습니다. 개인정보 요청은 아래 안내의 담당자에게 보내세요.','../legal/#privacy','삭제 방법과 담당자 확인'],
 ['상업적으로 이용할 수 있나요?',/상업|상용|수익|저작권|라이[선센]스|권리|허락|판매|발매|유통|초상권/,
  '입력 음원, 가사, 가창자, 사용 모델의 권리를 각각 확인하세요. ChamMuse와 MDX-NET Main은 상업 이용 권한이 확인되지 않았고 웹 Demucs 변환 모델은 비상업 조건 안내가 있습니다. 권리가 확인될 때까지 유료 사용은 보류하세요.','../legal/#rights','모델별 확인 사항'],
 ['이용료가 있나요?',/무료|요금|비용|가격|얼마|결제|유료|회원가입|로그인|이용료|구독/,
  '공개 베타는 회원가입 없이 무료로 이용할 수 있습니다. 별도 Replicate 클라우드 작곡을 선택하면 해당 서비스의 비용이 발생할 수 있습니다.','../legal/#terms','이용 범위 보기'],
 ['PC 작업실이 연결되지 않아요',/연결|거부|localhost|127\.0\.0\.1|refused|8765|8001|포트|서버|안열|안켜|실행이안/,
  '작업 중인 곡을 저장한 후 Windows 바탕화면이나 시작 메뉴에서 MelodyGongbang Preview를 한 번 실행하세요. 작업실이 열리면 AI 작곡에서 엔진 연결 상태를 확인하세요.\n이미 열려 있으면 기존 창을 이용하세요. 편집 모드에서는 AI 작곡 엔진을 별도로 설치해야 합니다.','../preview/#install','PC 실행 안내'],
 ['PC 버전은 어떻게 설치하나요?',/설치|업데이트|바로가기|윈도우|windows|인스톨|설치판|설치파일|exe/,
  'Windows 10·11 64비트용 시험판입니다. 작업을 저장하고 기존 작업실을 종료한 뒤 설치 안내에서 파일을 받으세요. 미서명 시험판이므로 출처와 해시를 확인하세요. 설치할 때 바탕화면 아이콘 추가를 선택할 수 있습니다.','../preview/#install','설치 안내 열기'],
 ['목소리가 너무 가늘고 높아요',/허스키|중저음|가늘|가느|얇|높아|높게|고음|포먼트|발음|굵게|낮추/,
  '믹싱 세부 설정에서 ‘허스키 중저음 · 발음 강조’를 적용한 후 합성하세요. 보컬의 A·B 버튼으로 보정 전후를 비교할 수 있습니다.\n음정 자체가 높다면 생성 결과에서 곡 전체를 −3반음으로 보정해 보세요. 반주와 보컬을 함께 조절하세요.'],
 ['내 목소리로 바꾸려면?',/목소리|음성|보이스|녹음|applio|아플리오|보컬변환|학습|chammuse|보컬대체/,
  'PC 작업실에서 Applio를 실행하고 목소리 대체를 여세요. 본인이나 허락받은 가창자의 깨끗한 보컬로 학습한 모델을 선택하세요.\n완성곡을 사용할 때는 보컬·반주를 먼저 분리하고 보컬만 변환해 반주와 합성합니다. API 키는 PC 연결 설정에만 입력하세요.','../#voice','목소리 대체 안내'],
 ['작곡이 중간에 실패해요',/실패|오류|에러|timeout|시간초과|600초|nan|float16|멈춤|안돼|안되/,
  '오류가 난 단계를 확인하세요. 작곡 실패 시 엔진 연결과 가사 입력을 확인한 뒤 짧은 곡 한 개로 시험하세요. 저용량 GPU에서 Float16 오류가 나면 CPU Float32 모드와 LM 끄기를 시도하세요. 600초 시간 초과는 서버 설정도 확인하세요.\n분리·합성 단계에서 멈췄다면 먼저 내 음악에서 생성된 원곡을 확인하세요.'],
 ['저장한 곡은 어디 있나요?',/내음악|보관함|저장한|어디|찾기|불러|사라|복원|기존곡/,
  '홈에서 내 음악을 선택하세요. 곡을 만들었던 브라우저와 작업실에서 여세요. 웹과 PC 보관함은 서로 다릅니다. 다른 기기에서는 미리 저장한 프로젝트 파일을 열어 주세요.','../#songs','내 음악 열기'],
 ['Cubase로 내보내려면?',/큐베이스|cubase|미디|midi|악기별|편곡/,
  '생성 결과에서 곡을 선택하고 악기 분리와 Cubase 내보내기를 펼치세요. 코드와 MIDI만 선택하면 Applio 없이 반주 파일을 만들 수 있습니다. 전체 MIDI와 악기별 MIDI 중 한 종류만 불러오세요.','../#arrange','편곡 안내'],
 ['보컬과 반주를 분리하려면?',/분리|반주|mr|보컬제거|마스터링|믹싱|파형/,
  'PC 일괄 제작은 Applio에서 보컬·반주 2트랙 모델을 설치한 후 분리 모델 목록을 새로 불러오세요. 이미 분리한 파일은 믹싱 작업실에서 각각 불러와 음량과 위치를 조절할 수 있습니다.','../preview/','믹싱 작업실 열기'],
 ['악보를 만들려면?',/악보|채보|musicxml|오선/,
  '악보 만들기를 열고 음원 파일을 선택하세요. 가지고 있는 MusicXML 악보나 가사를 넣을 수 있습니다. 자동 인식 결과에서 음표와 가사를 확인하고 수정하세요.','../#score','악보 만들기'],
 ['완성곡을 저장하려면?',/저장|내보내기|다운로드|wav|mp3/,
  '생성 결과에서 WAV 저장을 누르세요. 일괄 제작 완료 후에는 완성곡, 보컬, 반주 WAV를 각각 저장할 수 있습니다. 믹스 편집을 이어가려면 프로젝트(.mgp)도 저장하세요.'],
 ['AI 작곡은 어떻게 시작하나요?',/작곡|가사|프롬프트|노래만들|곡만들|ace-step|에이스텝/,
  '로컬 작곡은 PC 작업실에서 ACE-Step을 연결한 뒤 AI 작곡을 여세요. 보컬곡은 가사와 음악 스타일을 넣고 길이를 정한 뒤 시작하세요. 연주곡은 보컬에서 연주곡을 고르세요.','../#compose','작곡 안내']
];
function lookup(value){
 const key=value.toLowerCase().normalize('NFKC').replace(/\s+/g,'');
 return topics.find(row=>row[1].test(key));
}
if(typeof module!=='undefined')module.exports={lookup,topics};
if(typeof document!=='undefined'){
 const el=id=>document.getElementById(id);
 const input=el('question'), output=el('output'), next=el('next');
 function display(title,body,url,label){
   el('topic').textContent=title;el('answer').textContent=body;
   next.hidden=!url;next.textContent=label||'';
   if(url)next.href=url;else next.removeAttribute('href');
 }
 function ask(){
   const value=input.value.trim();
   if(!value){reset();input.focus();return;}
   const row=lookup(value);
   el('contact').hidden=!!row;
   if(row)display(row[0],...row.slice(2));
   else display('알맞은 안내를 찾지 못했습니다.','“PC 설치”, “목소리 대체”처럼 핵심 단어로 다시 질문하거나 아래에서 질문을 골라 주세요.');
   output.focus({preventScroll:true});output.scrollIntoView({block:'nearest'});
 }
 function reset(){
   input.value='';el('contact').hidden=true;
   display('답변이 여기에 표시됩니다.','등록된 이용 안내에서 질문과 관련된 답을 찾아드립니다.');
 }
 el('ask').onclick=ask;
 el('reset').onclick=()=>{reset();input.focus();};
 input.addEventListener('keydown',e=>{
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();ask();}
 });
 for(const [question] of topics){
   const b=document.createElement('button');b.type='button';b.textContent=question;
   b.onclick=()=>{input.value=question;ask();};el('choices').append(b);
 }
 window.addEventListener('pagehide',reset);
}

if(typeof document!=='undefined'){
 const byId=id=>document.getElementById(id);
 const fields=['kind','platform','area','message'].map(byId);
 const summary=byId('summary'),notice=byId('notice'),draft=byId('draft');
 function invalidate(){
   draft.hidden=true;summary.value='';notice.textContent='';
 }
 function discard(){
   invalidate();fields.slice(0,3).forEach(f=>f.selectedIndex=0);byId('message').value='';
 }
 fields.forEach(f=>f.addEventListener('input',invalidate));
 byId('discard').onclick=discard;
 window.addEventListener('pagehide',discard);
 byId('prepare').onclick=()=>{
   invalidate();
   const [kind,platform,area,text]=fields.map(f=>f.value.trim());
   if(!text){notice.textContent='상황이나 의견을 먼저 적어주세요.';return;}
   if(/(?:bearer\s|api[_ -]?key|sk-|r8_|ghp_|@|[A-Z]:[\\/]|https?:\/\/|01[016789][- ]?\d{3,4}[- ]?\d{4}|[a-z0-9_-]{32,})/i.test(text)){
     notice.textContent='개인정보나 인증 정보가 포함됐을 수 있습니다. 주소, 키, 연락처 등을 지우고 다시 확인하세요.';return;
   }
   summary.value='['+kind+'] '+platform+' · '+area+'\n\n'+text;
   draft.hidden=false;summary.focus();notice.textContent='아직 전송되지 않았습니다. 개인정보가 없는지 확인하세요.';
 };
 byId('copy').onclick=async()=>{
   if(!summary.value||draft.hidden)return;
   const value=summary.value;
   try{
     await navigator.clipboard.writeText(value);
     if(value===summary.value)notice.textContent='복사했습니다. 메일 앱에서 붙여넣고 확인 후 보내세요.';
   }catch{
     if(value===summary.value){summary.select();notice.textContent='선택된 내용을 직접 복사해 주세요.';}
   }
 };
}

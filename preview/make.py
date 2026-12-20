from pathlib import Path
root=Path(__file__).resolve().parent
src=(root.parent/'ace-studio/index.html').read_text()
css=src.split('<style>')[1].split('</style>')[0]
body=src.split('</form><details id="pro"')[1].split('<section class="panel" aria-label="생성 결과">')[0]
body='<details id="pro"'+body
body=body.replace('class="panel" hidden>','class="panel" open>',1)
body=body.replace('선택곡을 열거나 자동 편곡에서 만든 반주를 불러오세요. 기존 믹스 교체 전에는 프로젝트를 저장하세요.','PC와 동일한 프로젝트 형식을 사용합니다. 오디오와 MIDI를 편집한 후 마스터 WAV를 만들 수 있습니다.')
body=body.replace('새 반주 편집은 Cubase 파일 만들기에서 반주를 만든 후 사용할 수 있습니다. ','')
for key in ['pro-vocal-band','pro-band','pro-stems','pro-song','pro-ready','pr-band']:
    body=body.replace('id="'+key+'"','hidden id="'+key+'"')
body=body.replace('<label class="check"><input type="checkbox" id="pr-ai">','<label hidden><input type="checkbox" disabled id="pr-ai">')
html='''<!doctype html><html lang="ko" data-edition="preview"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>멜로디공방 | 공개 시험판</title><meta name="description" content="브라우저에서 MIDI와 오디오를 편집하고 PC에서 작업을 이어 가세요.">
<style>'''+css+(root/'theme.css').read_text()+'</style></head><body>'+(root/'welcome.html').read_text()+body+(root/'tail.html').read_text()
for f in ['../dsp','../studio_tracks','../synth','../score','../ace-studio/production','../ace-studio/piano','../ace-studio/timeline','../ace-studio/cubase','../ace-studio/pro','preview']:
    version='?v=2026122010' if f in ('../ace-studio/timeline','../ace-studio/pro','preview') else ''
    html+='<script src="'+f+'.js'+version+'"></script>'
(root/'index.html').write_text(html+'</body></html>')

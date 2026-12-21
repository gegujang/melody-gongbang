"""Reuse the public home layout inside the offline PC installation."""
from pathlib import Path
import re
root=Path(__file__).resolve().parent.parent
web=(root/'index.html').read_text()
css=(root/'home.css').read_text()
pc=root/'ace-studio/index.html'
doc=pc.read_text()
start='<!-- pc-landing -->'
end='<!-- /pc-landing -->'
doc=re.sub(start+'.*?'+end,'',doc,flags=re.S)
top=web[web.index('<div id="mg-home">'):web.index('<section id="mg-entry"')]
top=top[:top.index('<div><a href="#workshop"')]+'''<div><button id="check-release" class="mg-link">업데이트 확인</button> <button id="welcome-exit" class="mg-link">작업실 종료</button></div></div><div id="release-note" role="status" hidden></div>'''
hero=web[web.index('<aside class="mg-edition">'):web.index('<div class="mg-bottom">')]
hero=hero.replace('MP3 · WAV · M4A · FLAC','MP3 · WAV · FLAC').replace('웹에서 바로','PC에서 바로').replace('이 브라우저','내 PC').replace('PC 엔진 필요','ACE-Step 필요').replace('PC · Applio 필요','Applio 필요')
hero=hero.replace('<a href="#help">처음 사용 안내 →</a>', '<a href="https://gegujang.github.io/melody-gongbang/guide/" target="_blank" rel="noopener">사용법 ↗</a>')
hero=hero.replace('웹으로 이용 중','PC 설치판 이용 중').replace('AI 작곡은 PC 작업실을, 목소리 대체는 PC 작업실과 Applio를 실행하세요.', '검은 창 없이 실행됩니다. 탭을 닫아도 계속 실행되므로 사용 후 ‘작업실 종료’를 누르세요.')
hero=hero.replace('</aside>','</aside><div id="pc-state" role="status" style="color:#25594b;font-size:14px"></div>')
hero=hero.replace('PC 버전 설치','PC 설치 안내').replace('파일로 악보 만들기 <span','파일로 악보 만들기 <span')
hero=hero.replace('href="./preview/', 'href="https://gegujang.github.io/melody-gongbang/preview/')
for key in ['compose','score','arrange','voice','mix','player','songs']:
    href='#'+key if key!='mix' else re.search('href="([^"]+preview/[^"#]+)"',hero)[1]
    hero=hero.replace('href="'+href+'"','id="tile-'+key+'" href="#'+key+'"',1)
assert hero.count('id="tile-')==7
css=css[:css.index('#mg-guide{border')]+css[css.index('@media(max-width:980px)'):css.index('.mg-fold{')]
css+="""
#mg-home #release-note{padding:12px 0;color:#114f45;overflow-wrap:anywhere}
#mg-home .mg-link{background:white;color:#174f42}
#mg-home .mg-hero button{border:none}
body:has(#mg-home:not([hidden])){background:#f6f6f0}
body:has(#mg-home:not([hidden]))>header,body:has(#mg-home:not([hidden]))>footer{display:none}
#mg-home[hidden],#workspace[hidden]{display:none!important}
"""
doc=doc.replace('</head>',start+'<style id="landing-css">'+css+'</style>'+end+'</head>',1)
doc=doc.replace('<body>','<body>'+start+top.replace('id="mg-home"','id="mg-home" hidden')+hero+'<div class="mg-bottom"><a target="_blank" rel="noopener" href="https://gegujang.github.io/melody-gongbang/help/">문의 자동응답</a><a target="_blank" rel="noopener" href="https://gegujang.github.io/melody-gongbang/help/#report">오류 신고</a><a target="_blank" rel="noopener" href="https://gegujang.github.io/melody-gongbang/legal/">이용약관·개인정보 처리 안내</a></div></div></div>'+end,1)
pc.write_text(doc)

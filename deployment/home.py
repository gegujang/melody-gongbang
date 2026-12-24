"""Build a script-free entry page for the custom domain. Tools retain their storage origin."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
src=(root/'index.html').read_text()
css=(root/'home.css').read_text()
mg=src.split('<style id="mg-expand-btn">')[1].split('</style>')[0]
home=src[src.index('<div id="mg-home">'):src.index('<section id="mg-entry"')]+src[src.index('<aside class="mg-edition">'):src.index('<div class="mg-bottom">')]
home=home.replace('href="#home"','href="https://melodygongbang.com/"')
home=re.sub('<button id="mg-open".*?</button>','<a id="mg-open" href="#score">악보 만들기 시작 →</a>',home)
# The custom-domain worker deliberately forbids scripts. Send the connection step
# to the existing workbench instead of exposing a nonfunctional button.
home=re.sub(r'<button type="button" id="mg-connect-home".*?</button>', '<a id="mg-connect-home" href="#compose">🔴 PC 작업실 연결하기 →</a>',home)
home=home.replace('아직 확인 안 함 — 버튼을 누르면 내 PC 작업실이 켜져 있는지 확인해요.','작업실 연결 화면에서 PC 작업실을 확인하세요.')
home=home.replace('href="#','href="https://gegujang.github.io/melody-gongbang/#').replace('href="./','href="https://gegujang.github.io/melody-gongbang/')
home=home.replace('노래 파일을 고르면 멜로디와 코드를 찾을 수 있어요.','악보 만들기를 열고 노래 파일을 선택하세요.')
assert home.split('class="mg-grid">')[1].count('<a ')==8
assert not re.search(r'<script|<iframe|<form|<button|href="(?!https://)',home)
page="""<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>멜로디공방 | AI 작곡, 악보와 반주, 믹싱</title>
<link rel="canonical" href="https://melodygongbang.com/">
<meta name="description" content="노래 파일로 악보와 반주를 만들고 AI 작곡, 보컬 변환, 믹싱과 마스터링을 시작하세요.">
<style>*{box-sizing:border-box}body{margin:0}#mg-home #mg-open{display:inline-block;color:#123c32}
"""+css+'</style><style id="mg-expand-btn">'+mg+'</style></head><body>'+home+'<div class="mg-bottom"><a href="https://gegujang.github.io/melody-gongbang/help/">문의 자동응답</a> <a href="https://gegujang.github.io/melody-gongbang/help/#report">오류 신고</a> <a href="https://gegujang.github.io/melody-gongbang/legal/">이용약관·개인정보 처리 안내</a>저장한 곡을 계속 사용할 수 있도록 편집기는 기존 작업실 주소에서 열립니다.</div></div></div></body></html>'
(root/'deployment/home.html').write_text(page+'\n')

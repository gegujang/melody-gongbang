"""Keep the readable guide in sync with the workshop's eight help panels."""
from pathlib import Path
import re
here=Path(__file__).resolve().parent
src=(here.parent/'index.html').read_text(encoding='utf8').split('id="mg-start"')[1].split('</section>')[0]
items=re.findall(r'<details name="mg-intro"><summary>(.*?)</summary>(.*?)</details>',src,re.S)
assert len(items)==8 and all(body.count('<li>')==3 for _,body in items)
nav=[];cards=[]
for i,(title,body) in enumerate(items,1):
    body=body.replace('href="#','href="../#').replace('href="./preview/','href="../preview/')
    nav.append(f'<a href="#task{i}">{title}</a>')
    cards.append(f'<article id="task{i}"><h2>{title}</h2>{body}</article>')
content='<nav aria-label="작업별 사용법">'+''.join(nav)+'</nav>\n'+'\n'.join(cards)
out=here/'index.html'
page=out.read_text(encoding='utf8')
start='<!-- steps -->';end='<!-- /steps -->'
assert page.count(start)==1 and page.count(end)==1
out.write_text(page.split(start)[0]+start+'\n'+content+'\n'+end+page.split(end)[1],encoding='utf8')

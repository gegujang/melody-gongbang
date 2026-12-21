"""Run with python seo.test.py from the project root."""
from pathlib import Path
from urllib.parse import urljoin
from xml.etree import ElementTree
import json,re
base='https://gegujang.github.io/melody-gongbang/'
urls=[e.text for e in ElementTree.parse('sitemap.xml').iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
assert urls==[base,base+'preview/',base+'guide/',base+'help/']
titles=set()
for url in urls:
    html=(Path(url[len(base):])/'index.html').read_text(encoding='utf8')
    def one(pattern):
        matches=re.findall(pattern,html)
        assert len(matches)==1,(url,pattern)
        return matches[0]
    title=one('<title>(.*?)</title>')
    desc=one('<meta name="description" content="([^"]+)">')
    assert title not in titles and '멜로디공방' in title
    titles.add(title)
    assert one('<link rel="canonical" href="([^"]+)">')==url
    assert one('<meta property="og:url" content="([^"]+)">')==url
    data=json.loads(one('<script type="application/ld\\+json">(.*?)</script>'))
    assert (data['url'],data['name'],data['description'])==(url,title,desc)
    assert 'noindex' not in html.lower()
    if url==base:assert 'href="./guide/"' in html
    if url.endswith('/guide/'):
        assert html.count('<article ')==8 and html.count('<li>')==24
        for link in re.findall('<a href="([^"]+)"',html):
            if link.startswith('#task'):assert f'id="{link[1:]}"' in html
            if link.startswith('../'):assert urljoin(url,link).split('#')[0].split('?')[0] in urls
print('PASS: sitemap, canonical, sharing metadata, structured data and 8 task links')

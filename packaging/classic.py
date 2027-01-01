"""Regenerate the offline classic snapshot in the existing update file list."""
from pathlib import Path
import re, gzip, base64, sys
from classic_player import patch_player
from classic_score import patch_score
here=Path(__file__).resolve().parent
args=[arg for arg in sys.argv[1:] if arg!='--check']
root=Path(args[0]) if args else here.parent
read=lambda name:(root/name).read_text(encoding='utf8')
doc=read('index.html').replace('<script src="library-link.js"></script>','')
doc=re.sub(r'<!-- home-start -->.*?<!-- home-end -->|<!-- home-return -->.*?<!-- /home-return -->','',doc,flags=re.S)
doc=doc.replace('<script src="home.js"></script>','')
doc=re.sub(r'<script>window.coi=.*?</script>|<script src="coi-serviceworker.js"></script>|<link [^>]+>', '',doc)
doc=doc.replace('</head>', '<style>'+read('style.css')+'\nheader a{display:none!important}</style></head>')
doc=doc.replace('<head>',"""<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.9.0/build/opensheetmusicdisplay.min.js; style-src 'unsafe-inline'; img-src data: blob:; media-src blob: data:; font-src data:; base-uri 'none'; form-action 'none'">""")
def inline(code):
    return '<script>'+code.replace('</script','<\\/script')+'</script>'
doc=re.sub(r'<script src="([a-z_]+\.js)(?:\?v=[0-9]+)?"></script>',lambda m:inline(read(m[1])),doc)
doc=patch_score(patch_player(doc))
doc=doc.replace('</body>',inline((here/'classic-link.js').read_text())+'</body>')
assert '<script src=' not in doc and 'mg-classic-ready' in doc and 'App.init' in doc
bridge=here.parent/'ace-studio/local_bridge.py'
entry='if __name__ == '+bridge.read_text().rsplit('if __name__ == ',1)[1]
raw=bridge.read_text().split('# Embedded classic snapshot')[0].split('if __name__ == ')[0].rstrip()
if '--check' in sys.argv:
    # Compare uncompressed bytes, not gzip encoding (which can differ by Python/OS).
    previous=bridge.read_text().split('# Embedded classic snapshot',1)[1].split('if __name__ == ',1)[0]
    packed=''.join(re.findall(r'b"([A-Za-z0-9+/=]+)"',previous))
    if gzip.decompress(base64.b64decode(packed))!=doc.encode():
        raise SystemExit('PC classic snapshot is stale; run python packaging/classic.py and update manifest')
    print('PC classic snapshot matches current source')
    sys.exit(0)
blob=base64.b64encode(gzip.compress(doc.encode(),mtime=0)).decode()
bridge.write_text(raw+'\n\n# Embedded classic snapshot · regenerate using packaging/classic.py\nCLASSIC = (\n'+''.join('    b"'+blob[i:i+120]+'"\n' for i in range(0,len(blob),120))+')\n\n'+entry)

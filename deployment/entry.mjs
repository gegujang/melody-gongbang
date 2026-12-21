export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (u.hostname !== 'melodygongbang.com' || u.pathname !== '/' || !['GET','HEAD'].includes(request.method)) return fetch(request);
    const base = 'https://gegujang.github.io/melody-gongbang/';
    let html;
    const ctrl = new AbortController();
    const timer = setTimeout(()=>ctrl.abort(),8000);
    try {
      const r = await fetch(base+'deployment/home.html?v=2026122201',{redirect:'error',signal:ctrl.signal});
      if (!r.ok || !r.headers.get('content-type')?.includes('text/html')) throw Error();
      html = await r.text();
      if (!html.includes('class="mg-grid"') || !html.includes('#songs')) throw Error();
    } catch {
      const items = [['AI 작곡','#compose'],['악보 만들기','#score'],['자동 편곡','#arrange'],['목소리 대체','#voice'],['믹싱·마스터링','preview/'],['반주기','#player'],['내 음악','#songs'],['PC 버전 설치','preview/#install']];
      html = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>멜로디공방 | 음악 작업실</title><style>body{margin:8vh auto;padding:20px;max-width:960px;background:#f6f6f0;color:#114f45;font-family:sans-serif}main{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}a{color:white;background:#114f45;padding:16px 14px;display:inline-block;border-radius:16px;text-decoration:none;font-weight:bold}a:hover{background:#196555}</style><h1>멜로디공방</h1><p>작업을 선택하세요. AI 작곡과 목소리 대체에는 PC 설치판이 필요합니다.</p><main>'+items.map(([name,path])=>'<a href="'+base+path+'">'+name+'</a>').join('')+'</main><footer style="margin-top:44px"><a href="'+base+'help/">문의 자동응답</a> <a href="'+base+'help/#report">오류 신고</a> <a href="'+base+'legal/">이용약관·개인정보</a></footer></html>';
    } finally { clearTimeout(timer); }
    return new Response(request.method==='HEAD'?null:html,{headers:{
      'Content-Type':'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy':'no-referrer',
      'Cache-Control':'no-cache',
      'X-Content-Type-Options':'nosniff'
    }});
  }
};

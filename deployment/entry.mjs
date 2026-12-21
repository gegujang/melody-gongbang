export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (u.hostname !== 'melodygongbang.com' || u.pathname !== '/' || !['GET','HEAD'].includes(request.method)) return fetch(request);
    const base = 'https://gegujang.github.io/melody-gongbang/';
    try {
      const r = await fetch(base+'deployment/home.html',{redirect:'error',signal:AbortSignal.timeout(5000)});
      if (!r.ok || !r.headers.get('content-type')?.includes('text/html')) throw Error();
      const html = await r.text();
      if (!html.includes('class="mg-grid"') || !html.includes('#songs')) throw Error();
      return new Response(request.method==='HEAD'?null:html,{headers:{
        'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Referrer-Policy':'no-referrer',
        'Cache-Control':'no-cache',
        'X-Content-Type-Options':'nosniff'
      }});
    } catch { return Response.redirect(base,302); }
  }
};

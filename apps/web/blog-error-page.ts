/** Self-contained reader fallback: it must survive unavailable build assets. */
export function blogErrorPage(status: 404 | 503, home: string): string {
  const title = status === 404 ? '页面不存在' : '博客暂时不可用';
  const description =
    status === 404
      ? '此页面不存在或已撤回。可以从站点首页，重新发现值得阅读的内容。'
      : '页面正在更新，或服务暂时无法连接。请稍后重新加载，继续阅读。';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<script>try{const t=localStorage.getItem('blog-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}</script>
<style>
:root{color-scheme:light;--bg:#eff4f7;--surface:#fafcfd;--fg:#18232b;--muted:#67737e;--line:#dbe2e7;--accent:#54839b;--hero:#dbe8ee;--button:#305d73;--on-button:#fff}
:root[data-theme="dark"]{color-scheme:dark;--bg:#171f27;--surface:#202a34;--fg:#e5ebf0;--muted:#a5b3c0;--line:#34414e;--accent:#a0c4d8;--hero:#253949;--button:#b0d0e0;--on-button:#172833}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#171f27;--surface:#202a34;--fg:#e5ebf0;--muted:#a5b3c0;--line:#34414e;--accent:#a0c4d8;--hero:#253949;--button:#b0d0e0;--on-button:#172833}}
*{box-sizing:border-box}html{background:var(--bg)}body{margin:0;min-height:100vh;min-height:100svh;color:var(--fg);background:linear-gradient(180deg,var(--hero),var(--bg) 70%);font-family:Inter,"PingFang SC","Noto Sans SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none;touch-action:manipulation}a:focus-visible{outline:3px solid var(--accent);outline-offset:5px}
.shell{width:min(100%,1080px);min-height:100vh;min-height:100svh;margin:auto;padding:32px 40px;display:flex;flex-direction:column}.brand{display:inline-flex;align-items:center;gap:11px;align-self:flex-start;font-size:18px;font-weight:650;letter-spacing:-.5px}.brand svg{width:25px;height:25px;color:var(--accent)}
main{flex:1;display:grid;place-items:center;padding:64px 0 80px}.content{width:min(100%,560px);text-align:center}.illustration{position:relative;display:grid;place-items:center;width:160px;height:160px;margin:0 auto 32px;border-radius:50%;background:var(--surface);border:1px solid var(--line)}.book{width:90px;height:90px;color:var(--accent)}.status{position:absolute;right:-5px;bottom:9px;padding:5px 12px;border-radius:20px;border:1px solid var(--line);background:var(--surface);color:var(--muted);font-size:12px;font-weight:600;letter-spacing:1.5px;font-variant-numeric:tabular-nums}
h1{margin:0 0 16px;font-size:clamp(26px,4vw,36px);line-height:1.4;letter-spacing:-1px;font-weight:650}.description{max-width:360px;margin:0 auto;color:var(--muted);font-size:16px;line-height:1.9;text-wrap:pretty}.actions{display:flex;justify-content:center;flex-wrap:wrap;gap:12px;margin-top:32px}.action{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:46px;padding:10px 22px;border:1px solid var(--line);border-radius:12px;background:var(--surface);font-size:14px;font-weight:550;transition:background .15s,transform .15s}.action svg{width:17px;height:17px}.action:hover{transform:translateY(-1px);background:var(--hero)}.retry,body[data-status="404"] .home{background:var(--button);border-color:var(--button);color:var(--on-button)}.retry:hover,body[data-status="404"] .home:hover{background:var(--button);filter:brightness(1.1)}body[data-status="404"] .retry{display:none}
footer{text-align:center;color:var(--muted);font-size:12px;letter-spacing:.15px;padding-bottom:8px}footer span{display:inline-block;width:28px;height:1px;background:var(--line);vertical-align:middle;margin:0 12px}
@media(max-width:480px){.shell{padding:24px}.brand{font-size:17px}main{padding:48px 0 64px}.illustration{width:140px;height:140px;margin-bottom:28px}.book{width:80px;height:80px}.description{max-width:290px;font-size:15px}.actions{gap:10px;margin-top:28px}.action{padding:10px 18px}}
@media(prefers-reduced-motion:reduce){.action{transition:none}.action:hover{transform:none}}
</style>
</head>
<body data-status="${status}">
<div class="shell">
<a class="brand" href="${home}" aria-label="返回站点首页"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5.5C9 3.5 5 3.5 2 5v15c3-1.5 7-1.5 10 .5 3-2 7-2 10-.5V5c-3-1.5-7-1.5-10 .5Z"/><path d="M12 5.5v15"/></svg>DontsApp</a>
<main><section class="content" aria-labelledby="status-title">
<div class="illustration" aria-hidden="true"><svg class="book" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M50 31c-9-7-21-8-33-3v46c12-5 24-4 33 3 9-7 21-8 33-3V28c-12-5-24-4-33 3Z"/><path d="M50 31v46M26 38c5-1 10 0 15 2M26 48c5-1 10 0 15 2M26 58c5-1 10 0 15 2M59 40c5-2 10-3 15-2M59 50c5-2 10-3 15-2"/><path d="M64 12v7M76 17l-4 5M51 13l3 6" opacity=".55"/></svg><span class="status">${status}</span></div>
<h1 id="status-title">${title}</h1><p class="description">${description}</p>
<nav class="actions" aria-label="页面操作"><a class="action retry" href=""><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1"/></svg>重新加载</a><a class="action home" href="${home}">返回站点<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg></a></nav>
</section></main>
<footer>DontsApp<span aria-hidden="true"></span>阅读与记录</footer>
</div></body></html>`;
}

/** Standalone fallback for private article share routes (/s/*): never exposes blog or workspace links. */
export function shareErrorPage(status: 404 | 503): string {
  const title = status === 404 ? '分享链接无效或已过期' : '分享页暂时不可用';
  const description =
    status === 404
      ? '此链接不存在、已过期或已被作者关闭。如需阅读，请联系分享者获取新链接。'
      : '服务暂时无法连接，请稍后刷新页面重试。';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<script data-cfasync="false">try{const t=localStorage.getItem('blog-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}</script>
<style>
:root{color-scheme:light;--bg:#eff4f7;--surface:#fafcfd;--fg:#18232b;--muted:#67737e;--line:#dbe2e7;--accent:#54839b;--hero:#dbe8ee;--button:#305d73;--on-button:#fff}
:root[data-theme="dark"]{color-scheme:dark;--bg:#171f27;--surface:#202a34;--fg:#e5ebf0;--muted:#a5b3c0;--line:#34414e;--accent:#a0c4d8;--hero:#253949;--button:#b0d0e0;--on-button:#172833}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#171f27;--surface:#202a34;--fg:#e5ebf0;--muted:#a5b3c0;--line:#34414e;--accent:#a0c4d8;--hero:#253949;--button:#b0d0e0;--on-button:#172833}}
*{box-sizing:border-box}html{background:var(--bg)}body{margin:0;min-height:100vh;min-height:100svh;color:var(--fg);background:linear-gradient(180deg,var(--hero),var(--bg) 70%);font-family:Inter,"PingFang SC","Noto Sans SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none;touch-action:manipulation}.shell{width:min(100%,1080px);min-height:100vh;min-height:100svh;margin:auto;padding:32px 40px;display:flex;flex-direction:column}.brand{display:inline-flex;align-items:center;gap:11px;align-self:flex-start;font-size:18px;font-weight:650;letter-spacing:-.5px}.brand svg{width:25px;height:25px;color:var(--accent)}
main{flex:1;display:grid;place-items:center;padding:64px 0 80px}.content{width:min(100%,560px);text-align:center}.illustration{position:relative;display:grid;place-items:center;width:160px;height:160px;margin:0 auto 32px;border-radius:50%;background:var(--surface);border:1px solid var(--line)}.book{width:90px;height:90px;color:var(--accent)}.status{position:absolute;right:-5px;bottom:9px;padding:5px 12px;border-radius:20px;border:1px solid var(--line);background:var(--surface);color:var(--muted);font-size:12px;font-weight:600;letter-spacing:1.5px;font-variant-numeric:tabular-nums}
h1{margin:0 0 16px;font-size:clamp(26px,4vw,36px);line-height:1.4;letter-spacing:-1px;font-weight:650}.description{max-width:360px;margin:0 auto;color:var(--muted);font-size:16px;line-height:1.9;text-wrap:pretty}.actions{display:flex;justify-content:center;flex-wrap:wrap;gap:12px;margin-top:32px}.action{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:46px;padding:10px 22px;border:1px solid var(--button);border-radius:12px;background:var(--button);color:var(--on-button);font-size:14px;font-weight:550}.action svg{width:17px;height:17px}body[data-status="404"] .actions{display:none}
footer{text-align:center;color:var(--muted);font-size:12px;letter-spacing:.15px;padding-bottom:8px}footer span{display:inline-block;width:28px;height:1px;background:var(--line);vertical-align:middle;margin:0 12px}
</style>
</head>
<body data-status="${status}">
<div class="shell">
<span class="brand"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5.5C9 3.5 5 3.5 2 5v15c3-1.5 7-1.5 10 .5 3-2 7-2 10-.5V5c-3-1.5-7-1.5-10 .5Z"/><path d="M12 5.5v15"/></svg>DontsApp</span>
<main><section class="content" aria-labelledby="status-title">
<div class="illustration" aria-hidden="true"><svg class="book" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M50 31c-9-7-21-8-33-3v46c12-5 24-4 33 3 9-7 21-8 33-3V28c-12-5-24-4-33 3Z"/><path d="M50 31v46M26 38c5-1 10 0 15 2M26 48c5-1 10 0 15 2M26 58c5-1 10 0 15 2M59 40c5-2 10-3 15-2M59 50c5-2 10-3 15-2"/><path d="M64 12v7M76 17l-4 5M51 13l3 6" opacity=".55"/></svg><span class="status">${status}</span></div>
<h1 id="status-title">${title}</h1><p class="description">${description}</p>
<nav class="actions" aria-label="页面操作"><a class="action retry" href="">重新加载</a></nav>
</section></main>
<footer>DontsApp<span aria-hidden="true"></span>只读分享</footer>
</div></body></html>`;
}

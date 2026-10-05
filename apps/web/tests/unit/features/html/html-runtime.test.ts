// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildHtmlRuntime } from '../../../../src/features/html/html-runtime';

const options = {
  externalResources: true,
  excludedOrigins: ['https://app.example', 'https://api.example', 'https://storage.example'],
  instanceId: 'preview-1',
};
const parse = (srcdoc: string) => new DOMParser().parseFromString(srcdoc, 'text/html');
const policy = (document: Document) =>
  document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '';

describe('HTML runtime', () => {
  it('puts its policy and status bootstrap before original scripts and preserves source', () => {
    const source =
      '<!doctype html><html lang="zh"><head><script>window.original = true</script></head><body class="report"><h1>报告</h1></body></html>';
    const result = buildHtmlRuntime(source, options);
    const document = parse(result.srcdoc);
    expect(document.querySelector('html')?.getAttribute('lang')).toBe('zh');
    expect(document.body.className).toBe('report');
    expect(document.scripts[1]?.textContent).toBe('window.original = true');
    expect(result.srcdoc.indexOf('Content-Security-Policy')).toBeLessThan(result.srcdoc.indexOf('window.original'));
    expect(result.srcdoc).toContain('dontskb-html-status');
    expect(result.srcdoc).toContain('preview-1');
    expect(source).toContain('<head><script>window.original = true</script></head>');
  });

  it('removes original policies, refresh, bases and embedded browsing contexts including templates', () => {
    const document = parse(
      buildHtmlRuntime(
        '<base href="https://app.example"><meta http-equiv="refresh" content="0;url=https://evil.example"><meta http-equiv="Content-Security-Policy" content="default-src *"><meta name="referrer" content="unsafe-url"><iframe srcdoc="secret"></iframe><object data="data:text/html,bad"></object><embed src="https://evil.example"><template><iframe></iframe><meta http-equiv="refresh"></template>',
        options,
      ).srcdoc,
    );
    expect(document.querySelectorAll('base,iframe,frame,frameset,object,embed')).toHaveLength(0);
    expect(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')).toHaveLength(1);
    expect(document.querySelector('meta[http-equiv="refresh"]')).toBeNull();
    expect(document.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer');
    expect(document.querySelector('template')?.content.querySelector('iframe,meta')).toBeNull();
  });

  it('allows only statically declared HTTPS resources and explicit CDN companions', () => {
    const result = buildHtmlRuntime(
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><script src="https://cdn.jsdelivr.net/npm/chart.js"></script><style>@import "https://styles.example/base.css";p { background:url(https://images.example/bg.png) }</style><img srcset="https://photos.example/a.png 1x, https://photos.example/b.png 2x"><a href="https://navigation.example">link</a><script>const dynamic = "https://dynamic.example";</script>',
      options,
    );
    expect(result.externalOrigins).toEqual([
      'https://cdn.jsdelivr.net',
      'https://fonts.googleapis.com',
      'https://fonts.gstatic.com',
      'https://images.example',
      'https://photos.example',
      'https://styles.example',
    ]);
    expect(policy(parse(result.srcdoc))).not.toMatch(/(?:^|\s)https:(?:\s|;|$)/);
    expect(policy(parse(result.srcdoc))).toContain("connect-src 'none'");
  });

  it('excludes app infrastructure, private addresses, credentials and non-HTTPS URLs', () => {
    const urls = [
      'https://app.example/a',
      'https://api.example/a',
      'https://storage.example/a',
      'https://localhost/a',
      'https://x.localhost/a',
      'https://192.168.1.1/a',
      'https://8.8.8.8/a',
      'https://[::1]/a',
      'https://127.1/a',
      'https://2130706433/a',
      'https://user:pass@cdn.example/a',
      'https://router.local/a',
      'https://intranet/a',
      'http://cdn.example/a',
      'file:///secret',
      '/api/secret',
      '//cdn.example/a',
    ];
    const document = parse(buildHtmlRuntime(urls.map(url => `<img src="${url}">`).join(''), options).srcdoc);
    expect(document.querySelectorAll('img[src]')).toHaveLength(0);
    expect(
      buildHtmlRuntime(urls.map(url => `<script src="${url}"></script>`).join(''), options).externalOrigins,
    ).toEqual([]);
    expect(document.querySelector('script[src]')).toBeNull();
  });

  it('keeps file-only inline content and data/blob media without allowing executable URL schemes', () => {
    const result = buildHtmlRuntime(
      '<script src="data:text/javascript,alert(1)"></script><script src="blob:https://app.example/id"></script><img src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E"><video src="blob:null/id"></video><style>p {color:red}</style><script>window.inline = 1</script><img src="https://images.example/a">',
      { ...options, externalResources: false },
    );
    const document = parse(result.srcdoc);
    expect(document.querySelectorAll('script[src]')).toHaveLength(0);
    expect(document.querySelector('img')?.getAttribute('src')).toContain('data:image/svg+xml');
    expect(document.querySelector('video')?.getAttribute('src')).toBe('blob:null/id');
    expect(policy(document)).toContain("script-src 'unsafe-inline'");
    expect(policy(document)).not.toContain('https://images.example');
    expect(result.externalOrigins).toEqual(['https://images.example']);
  });

  it('disables static navigation and referrer/credential escalation while keeping fragment links', () => {
    const document = parse(
      buildHtmlRuntime(
        '<a href="javascript:alert(1)" ping="https://app.example" target="_top">bad</a><a href="#chart">chart</a><svg><a href="data:image/svg+xml,evil">svg</a><image href="https://images.example/a.svg"/></svg><form action="https://app.example"><button formaction="https://app.example">send</button></form><script src="https://cdn.example/a.js" crossorigin="use-credentials" referrerpolicy="unsafe-url"></script>',
        options,
      ).srcdoc,
    );
    expect(document.querySelector('a')?.hasAttribute('href')).toBe(false);
    expect(document.querySelectorAll('[ping],[target],[action],[formaction]')).toHaveLength(0);
    expect(document.querySelectorAll('a')[1]?.getAttribute('href')).toBe('#chart');
    expect(document.querySelector('svg a')?.hasAttribute('href')).toBe(false);
    expect(document.querySelector('script[src]')?.getAttribute('crossorigin')).toBe('anonymous');
    expect(document.querySelector('script[src]')?.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('decodes CSS URL escapes and rejects CDN companions excluded by the host', () => {
    const result = buildHtmlRuntime(
      '<style>/*url(https://comment.example/a)*/ p{background:u\\72l("https://images.example/a")} @import "https://styles.example/a";</style><link rel="stylesheet" href="https://fonts.googleapis.com/css">',
      { ...options, excludedOrigins: [...options.excludedOrigins, 'https://fonts.gstatic.com'] },
    );
    expect(result.externalOrigins).toEqual([
      'https://fonts.googleapis.com',
      'https://images.example',
      'https://styles.example',
    ]);
  });

  it('does not permit meta directives or dangerous frames hidden inside SVG or noscript', () => {
    const document = parse(
      buildHtmlRuntime(
        '<svg><foreignObject><meta http-equiv="refresh" content="0;url=https://evil.example"><iframe/></foreignObject></svg><noscript><meta http-equiv="refresh" content="0;url=https://evil.example"></noscript>',
        options,
      ).srcdoc,
    );
    expect(document.querySelector('iframe,meta[http-equiv="refresh"]')).toBeNull();
  });

  it('escapes instance IDs as script data and bounds payload-free status messages', () => {
    const result = buildHtmlRuntime('<h1>private source</h1>', {
      ...options,
      instanceId: '</script><script>window.injected=1</script>\u2028',
    });
    const document = parse(result.srcdoc);
    expect(document.scripts).toHaveLength(1);
    expect(document.scripts[0]?.textContent).not.toContain('</script>');
    expect(document.scripts[0]?.textContent).not.toContain('private source');
    expect(document.scripts[0]?.textContent).toContain('securitypolicyviolation');
    expect(document.scripts[0]?.textContent).toContain('unhandledrejection');
  });
});

describe('HTML runtime policy normalization', () => {
  it('does not add resources from removed object fallback trees to the allowlist', () => {
    const result = buildHtmlRuntime(
      '<object><img src="https://hidden.example/a"><style>p{background:url(https://hidden-css.example/a)}</style></object>',
      options,
    );
    expect(result.externalOrigins).toEqual([]);
  });

  it('excludes canonical trailing-dot variants of infrastructure origins', () => {
    const result = buildHtmlRuntime('<img src="https://APP.EXAMPLE./private">', options);
    expect(result.externalOrigins).toEqual([]);
    expect(parse(result.srcdoc).querySelector('img')?.hasAttribute('src')).toBe(false);
  });

  it('does not allow executable data/blob documents through SVG use references', () => {
    const document = parse(
      buildHtmlRuntime(
        '<svg><use href="data:image/svg+xml,evil"/><use href="blob:null/id"/><use href="#chart"/></svg>',
        options,
      ).srcdoc,
    );
    expect(document.querySelectorAll('use[href]')).toHaveLength(1);
    expect(document.querySelector('use[href]')?.getAttribute('href')).toBe('#chart');
  });
});

describe('HTML runtime DNS source restrictions', () => {
  it('rejects wildcard and malformed DNS labels instead of expanding CSP exclusions', () => {
    const domains = [
      '*.example.com',
      'foo..example.com',
      '-foo.example.com',
      'foo-.example.com',
      `${'a'.repeat(64)}.example.com`,
      `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.com`,
    ];
    const result = buildHtmlRuntime(
      domains.map(host => `<script src="https://${host}/script.js"></script>`).join(''),
      options,
    );
    expect(result.externalOrigins).toEqual([]);
    expect(parse(result.srcdoc).querySelectorAll('script[src]')).toHaveLength(0);
    expect(policy(parse(result.srcdoc))).not.toContain('*.');
  });

  it('keeps exact IDN origins using browser-normalized punycode', () => {
    expect(buildHtmlRuntime('<img src="https://例子.com/image.png">', options).externalOrigins).toEqual([
      'https://xn--fsqu00a.com',
    ]);
  });
});

describe('HTML runtime document structure', () => {
  it('retains explicit head scripts and styles before body while keeping parsing inert', () => {
    const source =
      '<!doctype html><html><head data-report="header"><style id="theme">body{color:red}</style><script id="head-script">const text = "</head><body>";</script></head><body class="report"><p>报告</p></body></html>';
    const document = parse(buildHtmlRuntime(source, options).srcdoc);
    expect(document.head.querySelector('#theme')?.textContent).toBe('body{color:red}');
    expect(document.head.querySelector('#head-script')?.textContent).toBe('const text = "</head><body>";');
    expect(document.head.getAttribute('data-report')).toBe('header');
    expect(document.body.textContent).toBe('报告');
    expect(document.body.className).toBe('report');
    expect(document.scripts[0]?.textContent).toContain('dontskb-html-status');
  });
});

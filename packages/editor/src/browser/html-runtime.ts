import { buildHtmlMeasureScript } from './html-embed-fit';

export interface HtmlRuntimeOptions {
  externalResources: boolean;
  excludedOrigins: readonly string[];
  instanceId: string;
}

export interface HtmlRuntime {
  srcdoc: string;
  externalOrigins: string[];
}

const CDN_COMPANIONS: Readonly<Record<string, readonly string[]>> = {
  'https://fonts.googleapis.com': ['https://fonts.gstatic.com'],
  'https://kit.fontawesome.com': ['https://ka-f.fontawesome.com'],
};
const REMOVED_ELEMENTS = new Set(['base', 'iframe', 'frame', 'frameset', 'fencedframe', 'object', 'embed', 'portal']);
const MEDIA_ELEMENTS = new Set(['img', 'image', 'audio', 'video', 'source', 'track']);

function canonicalOrigin(url: URL): string {
  const canonical = new URL(url.href);
  canonical.hostname = canonical.hostname.toLowerCase().replace(/\.$/, '');
  return canonical.origin;
}

function allowedOrigin(value: string, excluded: ReadonlySet<string>): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password || excluded.has(canonicalOrigin(url))) return null;
    // Reject every IP literal, including URL-normalized integer/octal IPv4 addresses.
    if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.')) return null;
    if (host.length > 253 || host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))
      return null;
    if (/(?:^|\.)(?:localhost|local|internal|lan|home|localdomain)$/.test(host)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function decodeCss(value: string): string {
  return value.replace(
    /\\(?:([\da-f]{1,6})\s?|([^\r\n\f]))/gi,
    (_match, hex: string | undefined, character: string | undefined) => {
      if (!hex) return character ?? '';
      const codePoint = Number.parseInt(hex, 16);
      return codePoint === 0 || codePoint > 0x10ffff ? '\ufffd' : String.fromCodePoint(codePoint);
    },
  );
}

/** Lexical CSS URL/import discovery; never evaluates scripts or fetches stylesheets. */
function cssUrls(css: string): string[] {
  const urls: string[] = [];
  let cursor = 0;
  let importPending = false;
  const whitespace = () => {
    while (cursor < css.length) {
      if (/\s/.test(css[cursor] ?? '')) cursor += 1;
      else if (css.startsWith('/*', cursor)) {
        const end = css.indexOf('*/', cursor + 2);
        cursor = end < 0 ? css.length : end + 2;
      } else break;
    }
  };
  const string = (quote: string) => {
    let value = '';
    cursor += 1;
    while (cursor < css.length) {
      const character = css[cursor++] ?? '';
      if (character === quote) break;
      value += character;
      if (character === '\\' && cursor < css.length) value += css[cursor++] ?? '';
    }
    return decodeCss(value);
  };
  while (cursor < css.length) {
    whitespace();
    const character = css[cursor] ?? '';
    if (character === '"' || character === "'") {
      const value = string(character);
      if (importPending) urls.push(value);
      importPending = false;
    } else if (character === '@' || /[a-z_\\-]/i.test(character)) {
      const match = /^(?:@)?(?:[\w-]|\\[\da-f]{1,6}\s?|\\[^\r\n\f])+/i.exec(css.slice(cursor));
      if (!match) {
        cursor += 1;
        continue;
      }
      cursor += match[0].length;
      const name = decodeCss(match[0]).toLowerCase();
      importPending = name === '@import';
      whitespace();
      if (name === 'url' && css[cursor] === '(') {
        cursor += 1;
        whitespace();
        const quote = css[cursor];
        if (quote === '"' || quote === "'") urls.push(string(quote));
        else {
          let value = '';
          while (cursor < css.length && css[cursor] !== ')') {
            const next = css[cursor++] ?? '';
            value += next;
            if (next === '\\' && cursor < css.length) value += css[cursor++] ?? '';
          }
          urls.push(decodeCss(value.trim()));
        }
        whitespace();
        if (css[cursor] === ')') cursor += 1;
        importPending = false;
      }
    } else {
      if (character === ';' || character === '{' || character === '}') importPending = false;
      cursor += 1;
    }
  }
  return urls;
}

/** Template parsing has no browsing context and cannot start image/frame requests. */
function parseInert(source: string): Document {
  const document = new DOMParser().parseFromString(
    '<!doctype html><html><head></head><body></body></html>',
    'text/html',
  );
  // Recover an explicit head boundary outside comments/raw-text elements. Both
  // sections are still parsed as inert template contents, without a live document.
  const markers =
    /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?(head|body)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let headStart: number | undefined;
  let headContentStart = 0;
  let headEnd: number | undefined;
  let headContentEnd = 0;
  for (const match of source.matchAll(markers)) {
    const tag = match[2]?.toLowerCase();
    if (tag === 'body' && !match[0].startsWith('</')) break;
    if (tag !== 'head') continue;
    if (!match[0].startsWith('</') && headStart === undefined) {
      headStart = match.index;
      headContentStart = match.index + match[0].length;
    } else if (match[0].startsWith('</') && headStart !== undefined) {
      headEnd = match.index + match[0].length;
      headContentEnd = match.index;
      break;
    }
  }
  let bodySource = source;
  if (headStart !== undefined && headEnd !== undefined) {
    const head = document.createElement('template');
    head.innerHTML = source.slice(headContentStart, headContentEnd);
    document.head.append(head.content);
    bodySource = source.slice(0, headStart) + source.slice(headEnd);
  }
  const template = document.createElement('template');
  template.innerHTML = bodySource;
  document.body.append(template.content);
  // Fragment parsing discards html/body tags. Preserve their attributes without parsing
  // the full input into a document that could start subresource requests.
  const tags =
    /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<(html|head|body)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  const copied = new Set<string>();
  for (const match of source.matchAll(tags)) {
    const tag = match[2]?.toLowerCase();
    if (!tag || copied.has(tag)) continue;
    copied.add(tag);
    const attributes = document.createElement('template');
    attributes.innerHTML = `<div${match[3] ?? ''}></div>`;
    const element = attributes.content.firstElementChild;
    const target = tag === 'html' ? document.documentElement : tag === 'head' ? document.head : document.body;
    if (element) for (const attribute of element.attributes) target.setAttribute(attribute.name, attribute.value);
  }
  return document;
}

function statusScript(instanceId: string): string {
  const id = JSON.stringify(instanceId).replace(
    /[<>&\u2028\u2029]/g,
    character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  // Android WebView can run the first srcdoc script before laying out the embedded
  // document. Resolve its inherited color scheme before author scripts call matchMedia.
  return `(() => {
    document.documentElement.getBoundingClientRect();
    const instanceId = ${id};
    const sent = new Set();
    const post = parent.postMessage.bind(parent);
    const send = (status) => {
      if (sent.has(status) || sent.size >= 3) return;
      sent.add(status);
      post({ type: 'dontskb-html-status', instanceId, status }, '*');
    };
    addEventListener('load', () => send('ready'), { once: true });
    addEventListener('error', () => send('error'), true);
    addEventListener('unhandledrejection', () => send('error'));
    addEventListener('securitypolicyviolation', () => send('blocked'));
    addEventListener('submit', (event) => event.preventDefault(), true);
    addEventListener('click', (event) => {
      const anchor = event.composedPath().find((node) => node instanceof Element && /^(a|area)$/i.test(node.localName));
      if (anchor) {
        const href = anchor.getAttribute('href') || anchor.getAttribute('xlink:href') || '';
        if (!href.startsWith('#')) event.preventDefault();
      }
    }, true);
    ${buildHtmlMeasureScript(instanceId)}
  })();`;
}

/** Build a disposable runtime copy. The host must use sandbox="allow-scripts",
 * referrerPolicy="no-referrer", and a parent frame-src policy that blocks self-navigation
 * to network/data/blob URLs. CSP here cannot by itself block window.location changes.
 */
export function buildHtmlRuntime(source: string, options: HtmlRuntimeOptions): HtmlRuntime {
  const excluded = new Set(
    options.excludedOrigins.flatMap(origin => {
      try {
        return [canonicalOrigin(new URL(origin))];
      } catch {
        return [];
      }
    }),
  );
  const document = parseInert(source);
  const origins = new Set<string>();
  const discover = (value: string) => {
    const origin = allowedOrigin(value.trim(), excluded);
    if (origin) origins.add(origin);
    return origin;
  };
  const resource = (element: Element, attribute: string, allowMedia: boolean, allowFragment = allowMedia) => {
    const value = element.getAttribute(attribute);
    if (value === null) return;
    const url = value.trim();
    const origin = discover(url);
    const localMedia = allowMedia && /^(?:data:(?:image|audio|video)\/|blob:)/i.test(url);
    const fragment = allowFragment && url.startsWith('#');
    if ((!origin || !options.externalResources) && !localMedia && !fragment) element.removeAttribute(attribute);
    else {
      element.setAttribute('referrerpolicy', 'no-referrer');
      if (origin) element.setAttribute('crossorigin', 'anonymous');
    }
  };
  const clean = (root: Document | DocumentFragment) => {
    for (const element of root.querySelectorAll('*')) {
      if (!root.contains(element)) continue;
      const tag = element.localName.toLowerCase();
      if (
        REMOVED_ELEMENTS.has(tag) ||
        (tag === 'meta' &&
          (element.hasAttribute('http-equiv') || element.getAttribute('name')?.toLowerCase() === 'referrer'))
      ) {
        element.remove();
        continue;
      }
      if (tag === 'template') clean((element as HTMLTemplateElement).content);
      for (const attribute of [
        'ping',
        'target',
        'action',
        'formaction',
        'formtarget',
        'srcdoc',
        'download',
        'attributionsrc',
        'manifest',
      ])
        element.removeAttribute(attribute);
      if (element.hasAttribute('referrerpolicy')) element.setAttribute('referrerpolicy', 'no-referrer');
      if (element.hasAttribute('crossorigin')) element.setAttribute('crossorigin', 'anonymous');
      if (tag === 'a' || tag === 'area') {
        for (const attribute of ['href', 'xlink:href']) {
          if (!element.getAttribute(attribute)?.startsWith('#')) element.removeAttribute(attribute);
        }
      } else if (tag === 'link') {
        const relations = element.getAttribute('rel')?.toLowerCase().split(/\s+/) ?? [];
        if (
          !relations.some(rel => rel === 'stylesheet' || rel === 'icon') ||
          relations.some(rel => !['stylesheet', 'icon', 'alternate'].includes(rel))
        )
          element.remove();
        else resource(element, 'href', relations.includes('icon'));
      } else {
        const media = MEDIA_ELEMENTS.has(tag);
        resource(element, 'src', media);
        if (tag === 'script' || tag === 'image' || tag === 'use' || tag === 'feimage') {
          resource(element, 'href', tag === 'image' || tag === 'feimage', tag !== 'script');
          resource(element, 'xlink:href', tag === 'image' || tag === 'feimage', tag !== 'script');
        }
        resource(element, 'poster', true);
        if (element.hasAttribute('srcset')) {
          const candidates = (element.getAttribute('srcset') ?? '').split(',').flatMap(candidate => {
            const parts = candidate.trim().split(/\s+/);
            const url = parts[0] ?? '';
            const origin = discover(url);
            return origin && options.externalResources ? [parts.join(' ')] : [];
          });
          if (candidates.length) {
            element.setAttribute('srcset', candidates.join(', '));
            element.setAttribute('crossorigin', 'anonymous');
            element.setAttribute('referrerpolicy', 'no-referrer');
          } else element.removeAttribute('srcset');
        }
      }
      if (tag === 'style') for (const value of cssUrls(element.textContent ?? '')) discover(value);
      for (const value of cssUrls(element.getAttribute('style') ?? '')) discover(value);
    }
  };
  clean(document);
  for (const origin of [...origins]) {
    for (const companion of CDN_COMPANIONS[origin] ?? []) discover(companion);
  }
  const externalOrigins = [...origins].sort();
  const allowed = options.externalResources ? externalOrigins : [];
  const sources = allowed.length ? ` ${allowed.join(' ')}` : '';
  const csp = document.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute(
    'content',
    [
      "default-src 'none'",
      "base-uri 'none'",
      "connect-src 'none'",
      "form-action 'none'",
      "frame-src 'none'",
      "object-src 'none'",
      "worker-src 'none'",
      "manifest-src 'none'",
      `script-src 'unsafe-inline'${sources}`,
      `style-src 'unsafe-inline'${sources}`,
      `img-src data: blob:${sources}`,
      `media-src data: blob:${sources}`,
      `font-src data: blob:${sources}`,
    ].join('; '),
  );
  const referrer = document.createElement('meta');
  referrer.name = 'referrer';
  referrer.content = 'no-referrer';
  const bootstrap = document.createElement('script');
  bootstrap.textContent = statusScript(options.instanceId);
  document.head.prepend(csp, referrer, bootstrap);
  return { srcdoc: `<!doctype html>\n${document.documentElement.outerHTML}`, externalOrigins };
}

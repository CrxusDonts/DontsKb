// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { parseMessage } from '../../src/messages';
import { readPageMetadata, toCaptureInput } from '../../src/page-metadata';

it('extracts public metadata, readable Markdown, author and cover without private DOM or noise', () => {
  document.head.innerHTML = [
    '<title>文章</title>',
    '<meta name="description" content="简介">',
    '<meta property="og:site_name" content="Example">',
    '<meta name="author" content="Alice">',
    '<meta property="og:image" content="https://cdn.example.com/cover.png">',
  ].join('');
  document.body.innerHTML = [
    '<header><h1>站点导航头</h1></header>',
    '<nav><a href="/home">首页</a></nav>',
    '<aside>侧边推荐</aside>',
    '<main><article>',
    '<h1>主标题</h1>',
    '<p>关键摘录与 <strong>重点</strong> 和 <a href="https://example.com/ref">参考</a>。</p>',
    '<blockquote><p>名言引用</p></blockquote>',
    '<ul><li>第一项<ul><li>子项</li></ul></li></ul>',
    '<ol><li>步骤一</li><li>步骤二</li></ol>',
    '<pre><code class="language-ts">const n = 1;\nconsole.log(n);</code></pre>',
    '<p><img src="https://cdn.example.com/pic.jpg" alt="配图"></p>',
    '<div contenteditable="true">private-editable</div>',
    '<form><input value="private-form"><textarea>private-textarea</textarea></form>',
    '<svg><text>svg-icon</text></svg>',
    '<noscript>noscript-noise</noscript>',
    '<script>privateScript()</script>',
    '<style>.x{color:red}</style>',
    '</article></main>',
    '<footer>页脚版权</footer>',
  ].join('');
  const range = document.createRange();
  range.selectNodeContents(document.querySelector('article p')!);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  localStorage.setItem('private', 'private-storage');

  const page = readPageMetadata(document);
  expect(page).toMatchObject({
    url: location.href,
    title: '文章',
    description: '简介',
    siteName: 'Example',
    author: 'Alice',
    coverImageUrl: 'https://cdn.example.com/cover.png',
    selection: '关键摘录与 重点 和 参考。',
  });
  expect(page.readableMarkdown).toBe(
    [
      '# 主标题',
      '',
      '关键摘录与 **重点** 和 [参考](https://example.com/ref)。',
      '',
      '> 名言引用',
      '',
      '- 第一项',
      '  - 子项',
      '',
      '1. 步骤一',
      '2. 步骤二',
      '',
      '```ts',
      'const n = 1;',
      'console.log(n);',
      '```',
      '',
      '![配图](https://cdn.example.com/pic.jpg)',
    ].join('\n'),
  );
  const serialized = JSON.stringify(page);
  expect(serialized).not.toMatch(
    /private-form|private-textarea|private-editable|privateScript|private-storage|站点导航头|侧边推荐|页脚版权|svg-icon|noscript-noise/,
  );
  // 确保不会篡改当前网页 DOM
  expect(document.querySelector('nav')).not.toBeNull();
  expect(document.querySelector('form input')).not.toBeNull();
});

it('preserves nested image Markdown and escapes literal brackets in a mixed link label', () => {
  document.body.innerHTML = `
    <article><p>Screenshot:
      <a href="https://example.com/project">Open [project]
        <strong><img src="https://example.com/shot.png" alt="view [dark]"></strong>
      </a>
    </p></article>
  `;

  expect(readPageMetadata(document).readableMarkdown).toContain(
    '[Open \\[project\\] **![view \\[dark\\]](https://example.com/shot.png)**](https://example.com/project)',
  );
});

it('falls back cleanly, validates coverImageUrl and clamps oversized metadata and readableMarkdown', () => {
  document.head.innerHTML = [
    '<title>Fallback</title>',
    '<meta property="article:author" content="Bob">',
    '<meta name="twitter:image" content="javascript:alert(1)">',
  ].join('');
  document.body.innerHTML = '<div role="main"><p>正文 <a href="javascript:evil()">坏链接</a></p></div>';
  window.getSelection()!.removeAllRanges();
  expect(readPageMetadata(document)).toMatchObject({
    title: 'Fallback',
    description: null,
    siteName: null,
    author: 'Bob',
    coverImageUrl: null,
    readableMarkdown: '正文 坏链接',
    selection: null,
  });

  document.title = '😀'.repeat(400);
  expect([...readPageMetadata(document).title!]).toHaveLength(300);

  document.body.innerHTML = `<article><p>${'甲'.repeat(105_000)}</p></article>`;
  const longMd = readPageMetadata(document).readableMarkdown!;
  expect(longMd.length).toBe(100_000);
});

it('blocks selection inside editable inputs and assembles clean v2 clientSnapshot payload', () => {
  document.head.innerHTML = '<title>文章</title>';
  document.body.innerHTML = '<input id="secret" value="secret-val">';
  const inputEl = document.getElementById('secret') as HTMLInputElement;
  inputEl.focus();
  expect(readPageMetadata(document).selection).toBeNull();

  const page = {
    url: 'https://example.com/a',
    title: '文章',
    description: '简介',
    siteName: 'Example',
    author: 'Alice',
    coverImageUrl: 'https://cdn.example.com/cover.png',
    readableMarkdown: '# 文章\n\n正文内容',
    selection: null,
  };
  const opId = '11111111-1111-4111-8111-111111111111';
  const payload = toCaptureInput(page, { entry: '初始追记', tags: ['阅读', '阅读', 'AI'] }, opId);
  expect(payload).toEqual({
    clientOperationId: opId,
    rawText: '',
    sourceUrl: page.url,
    entry: '初始追记',
    tags: ['阅读', 'AI'],
    clientSnapshot: {
      title: '文章',
      description: '简介',
      siteName: 'Example',
      author: 'Alice',
      coverImageUrl: 'https://cdn.example.com/cover.png',
      readableMarkdown: '# 文章\n\n正文内容',
    },
  });
  expect(payload).not.toHaveProperty('source');
  expect(payload).not.toHaveProperty('note');
  expect(payload).not.toHaveProperty('userTitle');

  expect(toCaptureInput({ ...page, selection: '关键摘录' }, '', opId)).toMatchObject({
    rawText: '关键摘录',
    sourceUrl: page.url,
  });

  for (const url of ['chrome://settings', 'file:///private', 'https://u:p@example.com'])
    expect(() => toCaptureInput({ ...page, url }, '', opId)).toThrow('PAGE_UNAVAILABLE');
});

it('strips NUL and lone UTF-16 surrogates from extracted metadata while keeping valid emojis', () => {
  document.head.innerHTML = [
    '<meta name="description" content="">',
    '<meta property="og:site_name" content="">',
    '<meta name="author" content="">',
  ].join('');
  document.title = '标题😀\u0000\uD800';
  document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content = '简介\uDC00😀';
  document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')!.content = 'Site\u0000Name';
  document.querySelector<HTMLMetaElement>('meta[name="author"]')!.content = 'Alice\uD83D';
  document.body.innerHTML = '<article><p></p></article>';
  document.querySelector('article p')!.textContent = '正文😀\u0000\uD800段\uDC00落';
  const range = document.createRange();
  range.selectNodeContents(document.querySelector('article p')!);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);

  const metadata = readPageMetadata(document);
  expect(metadata.title).toBe('标题😀');
  expect(metadata.description).toBe('简介😀');
  expect(metadata.siteName).toBe('SiteName');
  expect(metadata.author).toBe('Alice');
  expect(metadata.readableMarkdown).toBe('正文😀段落');
  expect(metadata.selection).toBe('正文😀段落');

  const input = toCaptureInput(
    {
      ...metadata,
      url: 'https://example.com/a',
      title: '手工\u0000\uD800😀',
      selection: '摘录\uDC00\u0000😀',
    },
    { entry: '追记\u0000\uD800😀', tags: ['#阅读'] },
    '11111111-1111-4111-8111-111111111111',
  );
  expect(input).toMatchObject({
    rawText: '摘录😀',
    entry: '追记😀',
    tags: ['阅读'],
    clientSnapshot: {
      title: '手工😀',
      description: '简介😀',
      siteName: 'SiteName',
      author: 'Alice',
      readableMarkdown: '正文😀段落',
    },
  });
  expect(
    parseMessage({
      type: 'CAPTURE_CURRENT_PAGE',
      input,
      expected: { server: 'https://kb.example', identity: { id: 'u', username: 'w' } },
    }),
  ).not.toBeNull();
});

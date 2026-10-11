export const inlineColorFixture = `<p>
<span data-fixture-inline="plain-blue" data-text-color="#245ea8" style="color:#245ea8">蓝色文字</span>
<mark data-fixture-inline="mark-outer" style="background-color:#fae8cf"><span data-text-color="#245ea8" style="color:#245ea8">先文字色再高亮</span></mark>
<span data-fixture-inline="span-outer" data-text-color="#245ea8" style="color:#245ea8"><mark style="background-color:#fae8cf">先高亮再文字色</mark></span>
</p>`;
export const site = {
  name: 'Donts · Notes',
  tagline: '把值得留下的思考，慢慢写下来。',
  role: 'Writing, building & learning',
  introduction: '这里是我的个人角落。记录技术、阅读与日常，也分享那些经过整理，值得再次打开的文字。',
  aboutHtml:
    '<h2 id="section-1">关于这个地方</h2><p>一篇文章，一次思考。希望文字能留下探索时的细节。</p><section data-fixture-diagram="about"><pre><code class="language-mermaid">flowchart LR\n  Think[认真思考] --&gt; Write[持续写作]</code></pre></section>' +
    inlineColorFixture,
  avatar: null,
  links: [{ label: 'GitHub', url: 'https://github.com' }],
  rendererVersion: 1,
};
export const summary = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'quiet-writing',
  title: '给思考留一点空间：关于写作、阅读与长期积累',
  summary: '在信息不断流动的日子里，试着用文字把真正重要的事情留下来。',
  tags: [{ name: '写作', slug: 'writing' }],
  pinned: true,
  cover: null,
  publishedAt: '2026-10-06T00:00:00Z',
  updatedAt: '2026-10-06T00:00:00Z',
  readingMinutes: 6,
};
export const article = {
  ...summary,
  html: '<p>我们常常在赶路，也需要偶尔停下来，看看自己走过的方向。</p><h2 id="section-1">从一个小问题开始</h2><p>写作不一定需要宏大的主题。一个小问题、一段阅读，或一个工作中的发现，都可以成为起点。</p><blockquote><p>记录，是为了以后还能重新理解今天。</p></blockquote><h2 id="section-2">让文字保持清晰</h2><p>结构帮助读者找到方向，也帮助作者梳理自己的思考。</p><pre><code>const publish = async (preview) =&gt; {\n  return confirm(preview);\n};</code></pre><table><thead><tr><th>阶段</th><th>内容</th></tr></thead><tbody><tr><td>整理</td><td>把想法写成一篇文章</td></tr><tr><td>发布</td><td>阅读预览，并确认这个版本</td></tr></tbody></table><h2 id="section-3">给积累一点时间</h2><p>不是每个念头都需要马上分享。让它在知识库里生长，准备好了再放到这里。</p>',
  headings: [
    { anchor: 'section-1', title: '从一个小问题开始', level: 2 },
    { anchor: 'section-2', title: '让文字保持清晰', level: 2 },
    { anchor: 'section-3', title: '给积累一点时间', level: 2 },
  ],
  rendererVersion: 1,
};

export const publicMedia = {
  image: '/media/33333333-3333-4333-8333-333333333333/1/44444444-4444-4444-8444-444444444444',
  drawio: '/media/33333333-3333-4333-8333-333333333333/1/55555555-5555-4555-8555-555555555555',
};
// A real PNG is served by the isolated media API, never by the user's storage.
export const publicMediaPng = Buffer.from(
  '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',
  'base64',
);
export const diagramSources = {
  flowchart: 'flowchart TD\n  Capture[收集资料] --> Review[审阅内容]\n  Review --> Publish[确认发布]',
  sequence:
    'sequenceDiagram\n  participant Writer as 写作者\n  participant Blog as 博客\n  Writer->>Blog: 确认发布\n  Blog-->>Writer: 返回回执',
  legacy: 'graph LR\n  Draft[旧版草稿] --> Published[公开版本]',
  invalid: 'flowchart TD\n  A[缺少结束括号 --> B',
  overlong: `flowchart TD\n  A[超长源码${'字'.repeat(50_010)}] --> B[之后仍然可读]`,
  security: `%%{init: {"securityLevel": "loose", "flowchart": {"htmlLabels": true}}}%%
flowchart LR
  A["<img src='https://unsafe.invalid/diagram-beacon.png' onerror='window.__unsafeMermaidExecuted = true'>"] --> B[安全正文]
  click A "https://unsafe.invalid/diagram-click" "不要访问"`,
};
const escapeHtml = value =>
  value.replace(
    /[&<>"']/g,
    character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
export const richArticle = {
  ...summary,
  id: '33333333-3333-4333-8333-333333333333',
  slug: 'rich-content',
  title: '图表、代码与图片都应该能读懂',
  summary: '富内容的公开阅读验收，不连接真实知识库。',
  headings: [{ anchor: 'diagrams', title: '多种图表', level: 2 }],
  rendererVersion: 1,
  html: `${inlineColorFixture}<p>图表之前的完整正文。</p><h2 id="diagrams">多种图表</h2>
${Object.entries(diagramSources)
  .map(
    ([name, source]) =>
      `<section data-fixture-diagram="${name}"><pre><code class="language-${name === 'legacy' ? 'Mermaid' : 'mermaid'}">${escapeHtml(source)}</code></pre></section>`,
  )
  .join('')}
<p data-fixture-after-diagrams>无效图之后的正文仍然完整。</p>
<pre data-fixture-code><code class="language-typescript">export const published: boolean = true;</code></pre>
<figure data-fixture-media="image"><img src="${publicMedia.image}" alt="普通图片示例" loading="lazy" width="640" height="360"><figcaption>图片说明必须保留</figcaption></figure>
<figure data-fixture-media="drawio" data-type="drawio"><img src="${publicMedia.drawio}" alt="Draw.io 架构图" loading="lazy" width="960" height="540"><figcaption>Draw.io 静态导出图</figcaption></figure>
<p>所有图表之后的完整结尾。</p>`,
};

export const blockFrameArticle = {
  ...richArticle,
  slug: 'block-sizing',
  title: '块外框尺寸读取',
  headings: [],
  html: `<figure data-block-height="320" style="width:70%;height:320px"><img src="${publicMedia.image}" alt="完整图片"><figcaption>保留图片说明</figcaption></figure>
<figure data-block-height="480" style="width:80%;height:480px"><img src="${publicMedia.drawio}" alt="完整图表"><figcaption>保留图表标题</figcaption></figure>
<pre data-width-percent="80" data-alignment="center" data-block-height="640" style="width:80%;margin-inline:auto;height:640px"><code class="language-typescript">${Array.from({ length: 80 }, (_, i) => `const line${i} = ${i};`).join('\n')}</code></pre>
<pre data-width-percent="80" data-alignment="center" data-block-height="400" style="width:80%;margin-inline:auto;height:400px"><code class="language-mermaid">${escapeHtml(diagramSources.flowchart)}</code></pre>
<figure data-fixture-block="image-min" data-width-percent="20" data-block-height="160" style="width:20%;height:160px"><img src="${publicMedia.image}" alt="最小外框完整图片"><figcaption>保留图片说明</figcaption></figure>
<figure data-fixture-block="drawio-min" data-width-percent="20" data-block-height="160" style="width:20%;height:160px"><img src="${publicMedia.drawio}" alt="最小外框完整图表"><figcaption>保留图表标题</figcaption></figure>
<pre data-fixture-block="code-min" data-width-percent="20" data-alignment="left" data-block-height="160" style="width:20%;height:160px"><code class="language-typescript">${Array.from({ length: 80 }, (_, i) => `const line${i} = ${i};`).join('\n')}</code></pre>
<pre data-fixture-block="mermaid-min" data-width-percent="20" data-alignment="left" data-block-height="160" style="width:20%;height:160px"><code class="language-mermaid">${escapeHtml(diagramSources.flowchart)}</code></pre>
<p data-after-sized-blocks>后续正文保持完整。</p>`,
};

export const motionArticle = {
  ...summary,
  id: '66666666-6666-4666-8666-666666666666',
  slug: 'motion-reading',
  title: '保持清晰的阅读节奏',
  headings: [
    ...[1, 2, 3, 4].map(index => ({ anchor: `motion-${index}`, title: `阅读章节 ${index}`, level: 2 })),
    { anchor: 'motion-depth-5', title: '深层章节 5', level: 5 },
    { anchor: 'motion-depth-6', title: '深层章节 6', level: 6 },
    { anchor: 'motion-folded', title: '折叠章节', level: 2 },
  ],
  rendererVersion: 1,
  html:
    [1, 2, 3, 4]
      .map(
        index =>
          `<h2 id="motion-${index}">阅读章节 ${index}</h2>${Array.from({ length: 8 }, (_, paragraph) => `<p>第 ${index} 节第 ${paragraph + 1} 段。${'写作帮助我们理清思路，阅读让知识重新连接。'.repeat(8)}</p>`).join('')}`,
      )
      .join('') +
    '<h5 id="motion-depth-5">深层章节 5</h5><p>第五层级的标题仍可定位。</p><h6 id="motion-depth-6">深层章节 6</h6><p>第六层级的标题仍可定位。</p>' +
    '<details data-fixture-fold="outer"><summary>展开补充章节</summary><details data-fixture-fold="inner"><summary>展开嵌套笔记</summary><h2 id="motion-folded">折叠章节</h2><p>关闭的嵌套详情也能从目录定位。</p></details></details>' +
    '<details class="diagram-source" data-fixture-details><summary>展开阅读笔记</summary><div><p>笔记的展开和收起保持连续。</p><p>点击标题可收起，文字保留在原处。</p></div></details>' +
    `<figure data-fixture-media="motion"><img src="${publicMedia.image}" alt="阅读配图" width="640" height="360" loading="lazy"><figcaption>配图用于图片动效验收</figcaption></figure>`,
};

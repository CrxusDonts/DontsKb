export const site = {
  name: 'Donts · Notes',
  tagline: '把值得留下的思考，慢慢写下来。',
  role: 'Writing, building & learning',
  introduction: '这里是我的个人角落。记录技术、阅读与日常，也分享那些经过整理，值得再次打开的文字。',
  aboutHtml: '<h2 id="section-1">关于这个地方</h2><p>一篇文章，一次思考。希望文字能留下探索时的细节。</p>',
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

import type { EditorDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';
import { BlogContentError, type ProjectBlogInput, projectBlogContent } from '../../src/index';

const target = '11111111-1111-4111-8111-111111111111';
const asset = '22222222-2222-4222-8222-222222222222';
function project(content: EditorDocument, extra: Partial<ProjectBlogInput> = {}) {
  return projectBlogContent({
    content,
    contentSchemaVersion: 8,
    appOrigin: 'https://private.example',
    resolveLink: () => null,
    resolveAsset: () => null,
    ...extra,
  });
}
const paragraph = (id: string, text: string) => ({
  type: 'paragraph',
  attrs: { blockId: id },
  content: [{ type: 'text', text }],
});
describe('public blog projection', () => {
  it('escapes author text and exposes independent anchors without modifying private input', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { blockId: 'private-heading', level: 2 },
          content: [{ type: 'text', text: '中文 <script>' }],
        },
        paragraph('secret-block', '阅读 & 思考'),
      ],
    };
    const original = structuredClone(content);
    const result = project(content);
    expect(result.html).toContain('<h2 id="section-1">中文 &lt;script&gt;</h2>');
    expect(result.html).toContain('阅读 &amp; 思考');
    expect(result.html).not.toContain('private-heading');
    expect(result.anchors['private-heading']).toBe('section-1');
    expect(result.headings).toEqual([{ anchor: 'section-1', title: '中文 <script>', level: 2 }]);
    expect(result.text).toContain('阅读 & 思考');
    expect(content).toEqual(original);
  });
  it('remaps published node and ordinary private links while stripping unpublished addresses', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'p' },
          content: [
            { type: 'internalLink', attrs: { targetDocumentId: target, targetBlockId: null, label: '另一篇' } },
            {
              type: 'text',
              text: '普通链接',
              marks: [
                { type: 'link', attrs: { href: `https://private.example/documents/${target}?block=private-heading` } },
              ],
            },
          ],
        },
      ],
    };
    const published = project(content, {
      resolveLink: (_id, block) => (block ? '/blog/other#section-1' : '/blog/other'),
    });
    expect(published.html).toContain('href="/blog/other#section-1"');
    expect(published.html).toContain('href="/blog/other"');
    expect(published.html).not.toContain(target);
    const unpublished = project(content);
    expect(unpublished.html).not.toContain('href=');
    expect(unpublished.html).toContain('另一篇');
    expect(unpublished.warnings).toHaveLength(2);
  });
  it('rejects executable HTML, unsupported versions and unknown nodes', () => {
    const html: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'htmlEmbed',
          attrs: {
            blockId: 'html',
            assetId: asset,
            filename: 'x.html',
            mimeType: 'text/html',
            size: 10,
            title: '示例',
            caption: null,
            height: 420,
            externalResources: true,
          },
        },
      ],
    };
    expect(() => project(html)).toThrow(BlogContentError);
    expect(() => project({ type: 'doc', content: [{ type: 'unknown' }] })).toThrow(BlogContentError);
    expect(() => project({ type: 'doc', content: [] }, { contentSchemaVersion: 999 })).toThrow(BlogContentError);
  });
  it('publishes only diagram preview and requires explicit attachment downloads', () => {
    const diagram: EditorDocument = {
      type: 'doc',
      content: [
        { type: 'diagram', attrs: { blockId: 'd', title: '关系', sourceAssetId: target, previewAssetId: asset } },
      ],
    };
    const resource = {
      key: 'public-key',
      path: '/media/post/1/public-key',
      filename: 'preview.png',
      mimeType: 'image/png',
      size: 10,
    };
    const result = project(diagram, { resolveAsset: id => (id === asset ? resource : null) });
    expect(result.html).toContain('/media/post/1/public-key');
    expect(result.html).not.toContain(target);
    expect(result.resources).toEqual([resource]);
    const attachment: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'attachment',
          attrs: { blockId: 'a', assetId: asset, filename: 'preview.png', mimeType: 'image/png', size: 10 },
        },
      ],
    };
    expect(project(attachment).html).not.toContain('href=');
    expect(project(attachment, { downloadAssetIds: [asset], resolveAsset: () => resource }).html).toContain('download');
    expect(() => project(diagram)).toThrow(BlogContentError);
  });
  it('distinguishes inline images from explicit downloads of the same asset', () => {
    const calls: string[] = [];
    const attrs = { blockId: 'image', assetId: asset, filename: 'preview.png', mimeType: 'image/png', size: 10 };
    const content: EditorDocument = {
      type: 'doc',
      content: [
        { type: 'assetImage', attrs },
        { type: 'attachment', attrs: { ...attrs, blockId: 'download' } },
      ],
    };
    project(content, {
      downloadAssetIds: [asset],
      resolveAsset: (_id, purpose) => {
        calls.push(purpose);
        return {
          key: purpose,
          path: `/media/post/1/${purpose}`,
          filename: 'preview.png',
          mimeType: 'image/png',
          size: 10,
        };
      },
    });
    expect(calls).toEqual(['image', 'download']);
  });
  it('prevents credential URLs and unsafe schemes from reaching HTML', () => {
    for (const href of [
      'javascript:alert(1)',
      'https://user:secret@public.example/x',
      'https://private.example/api/v1/assets/secret?token=private',
    ]) {
      const content: EditorDocument = {
        type: 'doc',
        content: [
          {
            ...paragraph('p', '点击'),
            content: [{ type: 'text', text: '点击', marks: [{ type: 'link', attrs: { href } }] }],
          },
        ],
      };
      expect(project(content).html).not.toContain('href=');
    }
  });
  it('preserves aligned text and editor palette colors without adding author CSS', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { blockId: 'h', level: 2, textAlign: 'center' },
          content: [{ type: 'text', text: '标题' }],
        },
        {
          type: 'paragraph',
          attrs: { blockId: 'p', textAlign: 'right' },
          content: [
            {
              type: 'text',
              text: '彩色文字',
              marks: [
                { type: 'textColor', attrs: { color: '#245ea8' } },
                { type: 'highlight', attrs: { color: '#fae8cf' } },
              ],
            },
          ],
        },
        {
          type: 'details',
          attrs: { blockId: 'details' },
          content: [
            {
              type: 'detailsSummary',
              attrs: { blockId: 'summary', textAlign: 'center' },
              content: [{ type: 'text', text: '折叠标题' }],
            },
            { type: 'detailsContent', attrs: { blockId: 'body' }, content: [paragraph('inside', '折叠正文')] },
          ],
        },
      ],
    };
    const result = project(content);
    expect(result.html).toContain('<h2 id="section-1" style="text-align:center">标题</h2>');
    expect(result.html).toContain('<p id="block-1" style="text-align:right">');
    expect(result.html).toContain('<span data-text-color="#245ea8" style="color:#245ea8">彩色文字</span>');
    expect(result.html).toContain('<mark style="background-color:#fae8cf">');
    expect(result.html).toContain('<summary id="block-3" style="text-align:center">');
    expect(result.rendererVersion).toBe(1);
  });
  it('retains callout kinds and unequal column ratios without changing reading order', () => {
    const result = project({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { blockId: 'warning', kind: 'warning' },
          content: [paragraph('warning-text', '注意事项')],
        },
        {
          type: 'columns',
          attrs: { blockId: 'columns', ratios: [33, 67] },
          content: [
            { type: 'column', attrs: { blockId: 'left' }, content: [paragraph('left-p', '左栏')] },
            { type: 'column', attrs: { blockId: 'right' }, content: [paragraph('right-p', '右栏')] },
          ],
        },
      ],
    });
    expect(result.html).toContain('class="callout" data-callout-kind="warning"');
    expect(result.html).toContain('class="columns" style="--blog-column-layout:minmax(0,33fr) minmax(0,67fr)"');
    expect(result.html.indexOf('左栏')).toBeLessThan(result.html.indexOf('右栏'));
  });
  it('keeps public media sizing and alignment while resolving only the Draw.io preview', () => {
    const calls: string[] = [];
    const publicResource = {
      key: 'image',
      path: '/media/post/1/image',
      filename: 'photo.png',
      mimeType: 'image/png',
      size: 10,
    };
    const result = project(
      {
        type: 'doc',
        content: [
          {
            type: 'assetImage',
            attrs: {
              blockId: 'photo',
              assetId: asset,
              filename: 'photo.png',
              mimeType: 'image/png',
              size: 10,
              alt: '照片',
              widthPercent: 50,
              alignment: 'right',
            },
          },
          {
            type: 'diagram',
            attrs: {
              blockId: 'diagram',
              title: '结构图',
              sourceAssetId: target,
              previewAssetId: asset,
              widthPercent: 70,
              alignment: 'center',
            },
          },
        ],
      },
      {
        resolveAsset: id => {
          calls.push(id);
          return id === asset ? publicResource : null;
        },
      },
    );
    expect(result.html).toContain(
      'data-width-percent="50" data-alignment="right" style="width:50%;margin-inline-start:auto;margin-inline-end:0"',
    );
    expect(result.html).toContain(
      'data-width-percent="70" data-alignment="center" style="width:70%;margin-inline-start:auto;margin-inline-end:auto"',
    );
    expect(result.html).toContain('alt="照片"');
    expect(result.html).toContain('<figcaption>结构图</figcaption>');
    expect(calls).toEqual([asset, asset]);
    expect(result.html).not.toContain(target);
    expect(result.resources).toEqual([publicResource]);
  });
  it('retains format 10 height on the complete public media and source frames', () => {
    const result = project(
      {
        type: 'doc',
        content: [
          {
            type: 'assetImage',
            attrs: {
              blockId: 'image',
              assetId: asset,
              filename: 'image.png',
              mimeType: 'image/png',
              size: 10,
              blockHeight: 320,
            },
          },
          {
            type: 'diagram',
            attrs: {
              blockId: 'diagram',
              title: '图表',
              sourceAssetId: target,
              previewAssetId: asset,
              blockHeight: 480,
            },
          },
          {
            type: 'codeBlock',
            attrs: { blockId: 'code', language: 'typescript', widthPercent: 60, alignment: 'right', blockHeight: 640 },
            content: [{ type: 'text', text: 'const count = 1;' }],
          },
        ],
      },
      {
        contentSchemaVersion: 10,
        resolveAsset: () => ({
          key: 'image',
          path: '/media/post/1/image',
          filename: 'image.png',
          mimeType: 'image/png',
          size: 10,
        }),
      },
    );
    expect(result.html).toContain('data-block-height="320"');
    expect(result.html).toContain('height:320px');
    expect(result.html).toContain('data-block-height="480"');
    expect(result.html).toContain(
      '<pre id="block-3" data-width-percent="60" data-alignment="right" data-block-height="640"',
    );
    expect(result.html).toContain('height:640px');
    expect(result.html).toContain('const count = 1;');
    expect(result.resources).toHaveLength(1);
  });
  it('preserves resized table columns, merged cells and cell alignment', () => {
    const result = project({
      type: 'doc',
      content: [
        {
          type: 'table',
          attrs: { blockId: 'table' },
          content: [
            {
              type: 'tableRow',
              attrs: { blockId: 'row-1' },
              content: [
                {
                  type: 'tableHeader',
                  attrs: { blockId: 'header', colspan: 2, rowspan: 1, colwidth: [160, 240], align: 'center' },
                  content: [paragraph('header-p', '表头')],
                },
              ],
            },
            {
              type: 'tableRow',
              attrs: { blockId: 'row-2' },
              content: [
                {
                  type: 'tableCell',
                  attrs: { blockId: 'cell-1', colwidth: [160], align: 'right' },
                  content: [paragraph('cell-p-1', '第一列')],
                },
                {
                  type: 'tableCell',
                  attrs: { blockId: 'cell-2', colwidth: [240] },
                  content: [paragraph('cell-p-2', '第二列')],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(result.html).toContain('<colgroup><col style="width:160px"><col style="width:240px"></colgroup>');
    expect(result.html).toContain('colspan="2" rowspan="1" data-colwidth="160,240" style="text-align:center"');
    expect(result.html).toContain('data-colwidth="160" style="text-align:right"');
    expect(result.html).toContain('class="table-scroll"');
  });
  it('keeps Mermaid source as escaped code for a separate browser renderer and supports version 1 content', () => {
    const result = project(
      {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { blockId: 'mermaid', language: 'mermaid' },
            content: [{ type: 'text', text: 'graph TD; A[<script>] --> B' }],
          },
        ],
      },
      { contentSchemaVersion: 1 },
    );
    expect(result.html).toContain('<code class="language-mermaid">graph TD; A[&lt;script&gt;] --&gt; B</code>');
    expect(result.rendererVersion).toBe(1);
  });
  it.each([
    { type: 'textColor', attrs: { color: '#245ea8; background:url(https://private.example/x)' } },
    { type: 'highlight', attrs: { color: 'url(javascript:alert(1))' } },
  ])('rejects unsafe mark presentation rather than publishing CSS (%j)', mark => {
    expect(() =>
      project({
        type: 'doc',
        content: [
          {
            ...paragraph('unsafe', '正文'),
            content: [{ type: 'text', text: '正文', marks: [mark] }],
          },
        ],
      }),
    ).toThrow(BlogContentError);
  });
  it('preserves list numbering and safe link titles while excluding author link classes', () => {
    const result = project({
      type: 'doc',
      content: [
        {
          type: 'orderedList',
          attrs: { blockId: 'ordered', start: 3, type: 'a' },
          content: [{ type: 'listItem', attrs: { blockId: 'item' }, content: [paragraph('item-p', '第三项')] }],
        },
        {
          ...paragraph('link-p', '链接'),
          content: [
            {
              type: 'text',
              text: '链接',
              marks: [
                {
                  type: 'link',
                  attrs: {
                    href: 'https://public.example',
                    title: '阅读 <示例> "说明"',
                    class: 'private-layout',
                    rel: 'opener',
                  },
                },
              ],
            },
          ],
        },
      ],
    });
    expect(result.html).toContain('<ol id="block-1" start="3" type="a">');
    expect(result.html).toContain('title="阅读 &lt;示例&gt; &quot;说明&quot;"');
    expect(result.html).toContain('rel="noopener noreferrer"');
    expect(result.html).not.toContain('private-layout');
    expect(result.html).not.toContain('rel="opener"');
    const unsafe = project({
      type: 'doc',
      content: [
        {
          type: 'orderedList',
          attrs: { blockId: 'ordered', type: 'a" onmouseover="alert(1)', start: '1;alert(1)' },
          content: [{ type: 'listItem', attrs: { blockId: 'item' }, content: [paragraph('item-p', '正文')] }],
        },
      ],
    });
    expect(unsafe.html).not.toContain('onmouseover');
    expect(unsafe.html).not.toContain('alert');
  });
  it('keeps standard typography, lists and task status in semantic HTML', () => {
    const marks = ['bold', 'italic', 'strike', 'underline', 'code', 'highlight'];
    const result = project({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          attrs: { blockId: 'quote' },
          content: [
            {
              ...paragraph('marks', '正文'),
              content: marks.map(type => ({ type: 'text', text: type, marks: [{ type }] })),
            },
          ],
        },
        {
          type: 'bulletList',
          attrs: { blockId: 'bullets' },
          content: [{ type: 'listItem', attrs: { blockId: 'bullet' }, content: [paragraph('bullet-p', '无序列表')] }],
        },
        {
          type: 'taskList',
          attrs: { blockId: 'tasks' },
          content: [
            { type: 'taskItem', attrs: { blockId: 'task', checked: true }, content: [paragraph('task-p', '完成事项')] },
          ],
        },
        { type: 'horizontalRule', attrs: { blockId: 'rule' } },
        {
          ...paragraph('break', '换行'),
          content: [{ type: 'text', text: '上行' }, { type: 'hardBreak' }, { type: 'text', text: '下行' }],
        },
      ],
    });
    for (const [tag, text] of [
      ['strong', 'bold'],
      ['em', 'italic'],
      ['s', 'strike'],
      ['u', 'underline'],
      ['code', 'code'],
      ['mark', 'highlight'],
    ])
      expect(result.html).toContain(`<${tag}>${text}</${tag}>`);
    expect(result.html).toContain('<blockquote');
    expect(result.html).toContain('class="task-item"><input type="checkbox" disabled checked');
    expect(result.html).toContain('aria-label="已完成"');
    expect(result.html).toContain('<hr');
    expect(result.html).toContain('上行<br>下行');
  });
  it('keeps unspecified legacy media and table presentation usable', () => {
    const result = project(
      {
        type: 'doc',
        content: [
          {
            type: 'assetImage',
            attrs: {
              blockId: 'image',
              assetId: asset,
              filename: '旧照片.png',
              mimeType: 'image/png',
              size: 10,
              alt: null,
            },
          },
          {
            type: 'table',
            attrs: { blockId: 'table' },
            content: [
              {
                type: 'tableRow',
                attrs: { blockId: 'row' },
                content: [
                  {
                    type: 'tableCell',
                    attrs: { blockId: 'cell' },
                    content: [paragraph('cell-p', '旧表格')],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        resolveAsset: () => ({
          key: 'image',
          path: '/media/post/1/image',
          filename: 'photo.png',
          mimeType: 'image/png',
          size: 10,
        }),
      },
    );
    expect(result.html).toContain('alt="旧照片.png"');
    expect(result.html).not.toContain('data-width-percent');
    expect(result.html).not.toContain('style=');
    expect(result.html).not.toContain('<colgroup>');
  });
});

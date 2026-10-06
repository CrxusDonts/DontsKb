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
});

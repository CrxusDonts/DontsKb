// Public synthetic assets, isolated from account and database access.
import type { EditorDocument } from '@dontskb/editor';
import { createAssetContent } from '../../../src/features/assets/asset-content';

const imageId = '00000000-0000-4000-8000-000000000001';
const sourceId = '00000000-0000-4000-8000-000000000002';
const htmlId = '00000000-0000-4000-8000-000000000003';
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="620" height="180"><rect width="620" height="180" fill="#f2f1ed"/><g fill="#0f766e"><rect x="40" y="60" width="140" height="60" rx="12"/><rect x="250" y="60" width="140" height="60" rx="12"/><path d="M180 90H250" stroke="#0f766e" stroke-width="3"/></g><g fill="white" font-size="18" font-family="sans-serif"><text x="75" y="96">编辑器</text><text x="275" y="96">保存文档</text></g></svg>';
const xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';
const html =
  '<!doctype html><html><body style="font:14px sans-serif;background:#fcfcfa;padding:32px;color:#292524"><h2>交互式阅读示例</h2><label>间隔 <input type="range" min="50" max="1000" value="250" oninput="document.querySelector(\'output\').textContent=this.value+\' ms\'"></label><output>250 ms</output></body></html>';
const files = new Map<string, Blob>([
  [imageId, new Blob([svg], { type: 'image/svg+xml' })],
  [sourceId, new Blob([xml], { type: 'text/plain' })],
  [htmlId, new Blob([html], { type: 'text/html' })],
]);
export const nodesFidelityAssets = createAssetContent({
  fetch: async input => new Response(files.get(String(input).split('/').at(-2)!) ?? ''),
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
export const nodesFidelityDiagramServices = {
  embedUrl: new URL('./diagram-embed.html', location.href).href,
  onPending: () => {},
  assetApi: {
    upload: async (file: File) => {
      const id = crypto.randomUUID();
      files.set(id, file);
      return {
        id,
        filename: file.name,
        mimeType: file.type,
        size: file.size,
        sha256: 'fixture',
        createdAt: new Date().toISOString(),
      };
    },
  },
};
export const nodesFidelityContent: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { blockId: 'title', level: 1 }, content: [{ type: 'text', text: '特殊内容块' }] },
    {
      type: 'paragraph',
      attrs: { blockId: 'intro' },
      content: [{ type: 'text', text: '图表、源码和附件在同一纸面内阅读与编辑。' }],
    },
    {
      type: 'codeBlock',
      attrs: { blockId: 'mermaid', language: 'mermaid' },
      content: [{ type: 'text', text: 'flowchart LR\n A[编辑文档] --> B[提交变更]\n B --> C[保存版本]' }],
    },
    {
      type: 'diagram',
      attrs: {
        blockId: 'drawio',
        title: '文档保存流程',
        sourceAssetId: sourceId,
        previewAssetId: imageId,
        widthPercent: 100,
        alignment: 'left',
      },
    },
    {
      type: 'attachment',
      attrs: {
        blockId: 'attachment',
        assetId: sourceId,
        filename: 'document-flow.drawio',
        mimeType: 'text/plain',
        size: xml.length,
      },
    },
    {
      type: 'assetImage',
      attrs: {
        blockId: 'image',
        assetId: imageId,
        filename: 'document-flow.svg',
        mimeType: 'image/svg+xml',
        size: svg.length,
        alt: '图 1. 文档编辑与持久化流程',
        widthPercent: 100,
        alignment: 'center',
      },
    },
    {
      type: 'htmlEmbed',
      attrs: {
        blockId: 'html',
        assetId: htmlId,
        filename: 'reading-widget.html',
        mimeType: 'text/html',
        size: html.length,
        title: '阅读交互组件',
        caption: '可运行的独立 HTML 示例',
        height: 280,
        externalResources: false,
      },
    },
    {
      type: 'codeBlock',
      attrs: { blockId: 'code', language: 'typescript' },
      content: [
        {
          type: 'text',
          text: Array.from(
            { length: 24 },
            (_, index) => `const step${index + 1} = "源码保持可编辑，长行在块内滚动，不改变正文占位";`,
          ).join('\n'),
        },
      ],
    },
    {
      type: 'paragraph',
      attrs: { blockId: 'following-paragraph' },
      content: [{ type: 'text', text: '后续正文紧跟块的外框，调整尺寸后自然重排。' }],
    },
  ],
};

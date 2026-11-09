// Real editor/node views with public synthetic content; no account, API or persistence.

import { createEditorExtensions, type EditorDocument, parseEditorDocument } from '@dontskb/editor';
import { EditorContent, useEditor } from '@tiptap/react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AssetContentProvider, createAssetContent } from '../../../src/features/assets/asset-content';
import {
  createAssetNodeViewExtensions,
  ImageReplacementServicesProvider,
} from '../../../src/features/assets/asset-node-view';
import { createDiagramNodeViewExtension } from '../../../src/features/diagrams/diagram-node-view';
import { createColumnsNodeViewExtension } from '../../../src/features/editor/columns-node-view';
import { PagePreview } from '../../../src/features/editor/page-preview';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/features/editor/editor-content.css';
import '../../../src/styles/base.css';

const id = '00000000-0000-4000-8000-000000000001';
const paragraph = (blockId: string, text: string) => ({
  type: 'paragraph',
  attrs: { blockId },
  content: [{ type: 'text', text }],
});
const content: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'assetImage',
      attrs: {
        blockId: 'image-fixture',
        assetId: id,
        filename: 'fixture.svg',
        mimeType: 'image/svg+xml',
        size: 123,
        alt: '示例图片',
        widthPercent: 100,
        alignment: 'left',
        blockHeight: null,
      },
    },
    ...(location.search.includes('diagram')
      ? [
          {
            type: 'diagram',
            attrs: {
              blockId: 'diagram-fixture',
              title: '示例图表',
              sourceAssetId: '00000000-0000-4000-8000-000000000002',
              previewAssetId: id,
              widthPercent: 100,
              alignment: 'left',
              blockHeight: null,
            },
          },
        ]
      : []),
    {
      type: 'columns',
      attrs: { blockId: 'columns-fixture', ratios: [50, 50] },
      content: [
        { type: 'column', attrs: { blockId: 'column-one' }, content: [paragraph('left-text', '左列内容')] },
        { type: 'column', attrs: { blockId: 'column-two' }, content: [paragraph('right-text', '右列内容')] },
      ],
    },
    {
      type: 'paragraph',
      attrs: { blockId: 'link-paragraph' },
      content: [{ type: 'internalLink', attrs: { targetDocumentId: id, targetBlockId: null, label: '预览目标页' } }],
    },
  ],
};
const assets = createAssetContent({
  fetch: async () =>
    new Response(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><rect width="600" height="120" fill="#8daaa0"/></svg>',
      { headers: { 'content-type': 'image/svg+xml' } },
    ),
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
const replacementServices = {
  assetApi: {
    upload: async (file: File) => ({
      id: '00000000-0000-4000-8000-000000000002',
      filename: file.name,
      mimeType: file.type,
      size: file.size,
      sha256: 'fixture',
      createdAt: new Date().toISOString(),
    }),
  },
  onPending: () => {},
};
const loadDocument = async () => ({
  title: '目标页面标题',
  content: { type: 'doc', content: [paragraph('summary', '这是安全的纯文本摘要。')] },
});
function Fixture() {
  const [snapshot, setSnapshot] = useState(content);
  const [opened, setOpened] = useState('');
  const editor = useEditor({
    extensions: [
      ...createEditorExtensions({
        diagram: createDiagramNodeViewExtension(),
        columns: createColumnsNodeViewExtension(),
      }).filter(extension => !['assetImage', 'attachment'].includes(extension.name)),
      ...createAssetNodeViewExtensions(),
    ],
    content,
    onUpdate: ({ editor: instance }) => setSnapshot(parseEditorDocument(instance.getJSON())),
    editorProps: {
      attributes: { class: 'document-editor-content' },
      handleDOMEvents: {
        click: (_view, event) => {
          const link =
            event.target instanceof Element ? event.target.closest<HTMLElement>('[data-internal-link]') : null;
          if (!link) return false;
          event.preventDefault();
          setOpened(link.dataset.targetDocumentId ?? '');
          return true;
        },
      },
    },
  });
  return (
    <main style={{ maxWidth: 800, margin: '16px auto', padding: 16 }}>
      <button onClick={() => editor?.chain().focus().undo().run()}>撤销测试操作</button>
      <output aria-label="打开记录">{opened}</output>
      <AssetContentProvider value={assets}>
        <div className="document-editor">
          <ImageReplacementServicesProvider value={replacementServices}>
            <EditorContent editor={editor} />
          </ImageReplacementServicesProvider>
        </div>
        {editor && <PagePreview editor={editor} loadDocument={loadDocument} onOpenDocument={setOpened} />}
      </AssetContentProvider>
      <output aria-label="文档数据" style={{ display: 'none' }}>
        {JSON.stringify(snapshot)}
      </output>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);

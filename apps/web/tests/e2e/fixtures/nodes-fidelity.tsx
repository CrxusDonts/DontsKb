// Public synthetic assets in memory. This fixture never opens an account or database.
import { createEditorExtensions, EDITOR_COLORS, fromMarkdown, parseEditorDocument } from '@dontskb/editor';
import { CellSelection } from '@tiptap/pm/tables';
import { EditorContent, useEditor } from '@tiptap/react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AssetContentProvider } from '../../../src/features/assets/asset-content';
import { createAssetNodeViewExtensions } from '../../../src/features/assets/asset-node-view';
import {
  createDiagramNodeViewExtension,
  DiagramServicesProvider,
} from '../../../src/features/diagrams/diagram-node-view';
import { BlockControls } from '../../../src/features/editor/block-controls';
import { createCalloutNodeViewExtension } from '../../../src/features/editor/callout-node-view';
import { createCodeBlockNodeViewExtension } from '../../../src/features/editor/code-block-node-view';
import { createColumnsNodeViewExtension } from '../../../src/features/editor/columns-node-view';
import { EditorEditabilityProvider } from '../../../src/features/editor/editability-context';
import { TableToolbar } from '../../../src/features/editor/table-toolbar';
import { createHtmlNodeViewExtension } from '../../../src/features/html/html-node-view';
import { nodesFidelityAssets, nodesFidelityContent, nodesFidelityDiagramServices } from './nodes-fidelity-content';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/features/editor/editor-content.css';
import '../../../src/styles/base.css';

const textBlocks = new URLSearchParams(location.search).has('text-blocks');
const initialContent = textBlocks
  ? fromMarkdown(`# 文本与结构

安静的写作空间，让内容保持清晰。

- 第一层：核心观点
  - 第二层：支撑材料
    - 第三层：来源记录

1. 明确问题
   1. 收集证据
      1. 形成结论

- [ ] 保持光标与选区
- [x] 完成的事项

正文包含 **粗体**、~~删除线~~、\`行内代码\`和[链接](https://example.com)。

> 引用提供背景，让读者回到上下文。

---

\`\`\`typescript
const ready: boolean = true;
console.log(ready);
\`\`\`

| 类型 | 状态 |
| --- | --- |
| 正文 | 已保存 |
`).content
  : nodesFidelityContent;
if (textBlocks) {
  initialContent.content!.splice(5, 0, {
    type: 'paragraph',
    content: [
      { type: 'text', text: '默认高亮 ', marks: [{ type: 'highlight' }] },
      ...EDITOR_COLORS.flatMap(color => [
        { type: 'text', text: `${color.name}文字 `, marks: [{ type: 'textColor', attrs: { color: color.text } }] },
        {
          type: 'text',
          text: `${color.name}高亮 `,
          marks: [{ type: 'highlight', attrs: { color: color.background } }],
        },
      ]),
    ],
  });
  initialContent.content!.push(
    ...(['note', 'tip', 'warning'] as const).map(kind => ({
      type: 'callout',
      attrs: { kind },
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text:
                kind === 'note'
                  ? '备注：记录有用的背景。'
                  : kind === 'tip'
                    ? '提示：从一个问题开始。'
                    : '警告：核实来源后再引用。',
            },
          ],
        },
      ],
    })),
  );
  initialContent.content!.push({
    type: 'columns',
    attrs: { ratios: [50, 50] },
    content: ['观点', '证据'].map(text => ({
      type: 'column',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    })),
  });
  initialContent.content!.push({
    type: 'details',
    content: [
      { type: 'detailsSummary', content: [{ type: 'text', text: '更多说明' }] },
      {
        type: 'detailsContent',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '折叠内容仍属于正文，展开后保留原有层次。' }] }],
      },
    ],
  });
}

function Fixture() {
  const [snapshot, setSnapshot] = useState(initialContent);
  const [editable, setEditable] = useState(true);
  const editor = useEditor({
    extensions: [
      ...createEditorExtensions({
        codeBlock: createCodeBlockNodeViewExtension(),
        diagram: createDiagramNodeViewExtension(),
        htmlEmbed: createHtmlNodeViewExtension(),
        callout: createCalloutNodeViewExtension(),
        columns: createColumnsNodeViewExtension(),
      }).filter(extension => !['assetImage', 'attachment'].includes(extension.name)),
      ...createAssetNodeViewExtensions(),
    ],
    content: initialContent,
    onCreate: ({ editor }) => setSnapshot(parseEditorDocument(editor.getJSON())),
    onUpdate: ({ editor }) => setSnapshot(parseEditorDocument(editor.getJSON())),
    editorProps: { attributes: { class: 'document-editor-content', role: 'textbox', 'aria-label': '特殊内容编辑器' } },
  });
  return (
    <AssetContentProvider value={nodesFidelityAssets}>
      <DiagramServicesProvider value={nodesFidelityDiagramServices}>
        <main
          className="document-editor"
          style={{ maxWidth: 680, margin: '36px auto', padding: '20px', background: 'var(--kb-surface)' }}
        >
          {textBlocks && (
            <button
              onClick={() => {
                if (!editor) return;
                const cells: number[] = [];
                editor.state.doc.descendants((node, pos) => {
                  if (node.type.name === 'tableHeader') cells.push(pos);
                });
                if (cells.length >= 2)
                  editor.view.dispatch(
                    editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0]!, cells[1]!)),
                  );
                editor.view.focus();
              }}
            >
              选择表格单元格
            </button>
          )}
          <button onClick={() => editor?.commands.undo()}>撤销测试操作</button>
          <button onClick={() => editor?.commands.setContent(snapshot)}>重新加载文档</button>
          <button
            onClick={() => {
              if (!editor) return;
              editor.state.doc.descendants((node, pos) => {
                if (node.attrs.blockId === 'image')
                  editor.view.dispatch(
                    editor.state.tr.setNodeMarkup(pos, undefined, {
                      ...node.attrs,
                      blockId: 'replacement-image',
                      widthPercent: 80,
                    }),
                  );
              });
            }}
          >
            替换测试目标
          </button>
          <button
            onClick={() => {
              editor?.setEditable(!editable);
              setEditable(!editable);
            }}
          >
            切换只读
          </button>
          <output aria-label="文档数据" style={{ display: 'none' }}>
            {JSON.stringify(snapshot)}
          </output>
          <EditorEditabilityProvider value={editable}>
            <EditorContent editor={editor} />
            {editor && <TableToolbar editor={editor} isComposing={() => editor.view.composing} />}
          </EditorEditabilityProvider>
          {editor && editable && <BlockControls editor={editor} isComposing={() => editor.view.composing} />}
        </main>
      </DiagramServicesProvider>
    </AssetContentProvider>
  );
}
document.body.style.background = 'var(--kb-surface)';
document.body.style.color = 'var(--kb-fg)';
createRoot(document.getElementById('root')!).render(<Fixture />);

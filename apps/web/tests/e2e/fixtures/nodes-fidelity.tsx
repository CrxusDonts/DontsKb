// Public synthetic assets in memory. This fixture never opens an account or database.
import { createEditorExtensions, parseEditorDocument } from '@dontskb/editor';
import { EditorContent, useEditor } from '@tiptap/react';
import { useState } from 'react';
import { EditorEditabilityProvider } from '../../../src/features/editor/editability-context';
import { BlockControls } from '../../../src/features/editor/block-controls';
import { createRoot } from 'react-dom/client';
import { AssetContentProvider } from '../../../src/features/assets/asset-content';
import { createAssetNodeViewExtensions } from '../../../src/features/assets/asset-node-view';
import {
  createDiagramNodeViewExtension,
  DiagramServicesProvider,
} from '../../../src/features/diagrams/diagram-node-view';
import { createCodeBlockNodeViewExtension } from '../../../src/features/editor/code-block-node-view';
import { createHtmlNodeViewExtension } from '../../../src/features/html/html-node-view';
import { nodesFidelityAssets, nodesFidelityContent, nodesFidelityDiagramServices } from './nodes-fidelity-content';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/features/editor/editor.css';
import '../../../src/styles/workspace.css';

function Fixture() {
  const [snapshot, setSnapshot] = useState(nodesFidelityContent);
  const [editable, setEditable] = useState(true);
  const editor = useEditor({
    extensions: [
      ...createEditorExtensions({
        codeBlock: createCodeBlockNodeViewExtension(),
        diagram: createDiagramNodeViewExtension(),
        htmlEmbed: createHtmlNodeViewExtension(),
      }).filter(extension => !['assetImage', 'attachment'].includes(extension.name)),
      ...createAssetNodeViewExtensions(),
    ],
    content: nodesFidelityContent,
    onCreate: ({ editor }) => setSnapshot(parseEditorDocument(editor.getJSON())),
    onUpdate: ({ editor }) => setSnapshot(parseEditorDocument(editor.getJSON())),
    editorProps: { attributes: { class: 'document-editor-content', 'aria-label': '特殊内容编辑器' } },
  });
  return (
    <AssetContentProvider value={nodesFidelityAssets}>
      <DiagramServicesProvider value={nodesFidelityDiagramServices}>
        <main
          className="document-editor"
          style={{ maxWidth: 720, margin: '32px auto', padding: '24px', background: 'var(--surface-raised)' }}
        >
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
          </EditorEditabilityProvider>
          {editor && editable && <BlockControls editor={editor} isComposing={() => editor.view.composing} />}
        </main>
      </DiagramServicesProvider>
    </AssetContentProvider>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);

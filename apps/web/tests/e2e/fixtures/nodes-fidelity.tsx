// Public synthetic assets in memory. This fixture never opens an account or database.
import { createEditorExtensions } from '@dontskb/editor';
import { EditorContent, useEditor } from '@tiptap/react';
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
    editorProps: { attributes: { class: 'document-editor-content', 'aria-label': '特殊内容编辑器' } },
  });
  return (
    <AssetContentProvider value={nodesFidelityAssets}>
      <DiagramServicesProvider value={nodesFidelityDiagramServices}>
        <main
          className="document-editor"
          style={{ maxWidth: 720, margin: '32px auto', padding: '24px', background: 'var(--surface-raised)' }}
        >
          <EditorContent editor={editor} />
        </main>
      </DiagramServicesProvider>
    </AssetContentProvider>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);

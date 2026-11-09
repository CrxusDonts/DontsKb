import '../../../src/styles/tailwind.css';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import type { EditorDocument } from '@dontskb/editor';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import '../../../src/styles/tokens.css';
import '../../../src/features/editor/editor-content.css';

const kind = new URLSearchParams(location.search).get('kind') ?? 'paragraph';
const paragraph = { type: 'paragraph', attrs: { blockId: 'original' }, content: [{ type: 'text', text: '前文后文' }] };
const content: EditorDocument = {
  type: 'doc',
  content: [
    kind === 'heading'
      ? { ...paragraph, type: 'heading', attrs: { ...paragraph.attrs, level: 2 } }
      : kind === 'bulletList'
        ? {
            type: 'bulletList',
            attrs: { blockId: 'list' },
            content: [{ type: 'listItem', attrs: { blockId: 'item' }, content: [paragraph] }],
          }
        : paragraph,
  ],
};
function Fixture() {
  const [snapshot, setSnapshot] = useState(content);
  return (
    <main>
      <DocumentEditor content={content} onChange={setSnapshot} />
      <output aria-label="文档数据" style={{ display: 'none' }}>
        {JSON.stringify(snapshot)}
      </output>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);

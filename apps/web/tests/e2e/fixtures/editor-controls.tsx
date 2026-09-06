// Browser layout fixture: real components, in-memory content, no account or database.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import type { EditorDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import { WorkspaceShell } from '../../../src/features/workspace/workspace-shell';
import type { DocumentTagsApi } from '../../../src/features/documents/use-document-tags';
import '../../../src/features/editor/editor.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';

const initialContent: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'first' }, content: [{ type: 'text', text: 'First paragraph' }] },
    { type: 'paragraph', attrs: { blockId: 'last' }, content: [{ type: 'text', text: 'Last paragraph' }] },
  ],
};
const tagsApi: DocumentTagsApi = {
  listWorkspaceTags: async () => [], listDocumentTags: async () => [], replaceDocumentTags: async () => [],
};
function Fixture() {
  const [content, setContent] = useState(initialContent);
  const [title, setTitle] = useState('交互检查');
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  return <WorkspaceShell documentTitle={title} onDocumentTitleChange={setTitle}
    currentDocumentId="fixture" tagsApi={tagsApi}
    onCreatePage={parentId => setCreatedAt(parentId === null ? '工作区顶层' : '当前页面下')}
    editor={<>{createdAt ? <output aria-label="创建位置">{createdAt}</output> : null}<DocumentEditor documentId="fixture" content={content} onChange={setContent} /></>}
    documentContent={content} />;
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}><Fixture /></QueryClientProvider>,
);

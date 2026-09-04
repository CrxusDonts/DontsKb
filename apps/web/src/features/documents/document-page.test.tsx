import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EditorDocument } from '@dontskb/editor';
import { afterEach, describe, expect, it } from 'vitest';

import { DocumentPage } from './document-page';
import { DraftStore, type DocumentDraft } from './draft-store';
import { DocumentConflictError, type DocumentUpdate } from './save-controller';
import type { CreateDocumentInput, DocumentApi, DocumentSnapshot } from './use-document';

const serverContent = documentWithText('server-block', 'Server content');
const localContent = documentWithText('local-block', 'Local draft');

function documentWithText(blockId: string, text: string): EditorDocument {
  return {
    type: 'doc',
    content: [{
      type: 'paragraph',
      attrs: { blockId },
      content: [{ type: 'text', text }],
    }],
  };
}

function documentSnapshot(overrides: Partial<DocumentSnapshot> = {}): DocumentSnapshot {
  return {
    id: 'doc-1',
    title: 'Today',
    content: serverContent,
    revision: 3,
    updatedAt: '2026-09-05T00:00:00.000Z',
    ...overrides,
  };
}

class TestDocumentApi implements DocumentApi {
  document = documentSnapshot();
  readonly updates: DocumentUpdate[] = [];
  readonly creates: CreateDocumentInput[] = [];
  conflictOnUpdate = false;

  async getDocument(_documentId: string): Promise<DocumentSnapshot> {
    return this.document;
  }

  async updateDocument(update: DocumentUpdate) {
    this.updates.push(update);
    if (this.conflictOnUpdate) {
      throw new DocumentConflictError();
    }
    return { revision: update.baseRevision + 1, content: serverContent };
  }

  async createDocument(input: CreateDocumentInput): Promise<DocumentSnapshot> {
    this.creates.push(input);
    return documentSnapshot({ id: 'copy-1', title: input.title, content: input.content, revision: 1 });
  }
}

function createDraftStore() {
  const databaseName = `dontskb-page-test-${crypto.randomUUID()}`;
  return new DraftStore(databaseName);
}

function renderPage({
  api,
  drafts,
  onOpenDocument,
}: {
  api: DocumentApi;
  drafts: DraftStore;
  onOpenDocument?: (documentId: string) => void;
}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <DocumentPage
        documentId="doc-1"
        api={api}
        drafts={drafts}
        saveDelayMs={0}
        onOpenDocument={onOpenDocument}
      />
    </QueryClientProvider>,
  );
  return { ...rendered, queryClient };
}

async function seedDraft(drafts: DraftStore, draft: Partial<DocumentDraft> = {}) {
  await drafts.put({
    documentId: 'doc-1',
    baseRevision: 3,
    draftRevision: 'draft-local',
    content: localContent,
    updatedAt: Date.parse('2026-09-05T00:01:00.000Z'),
    ...draft,
  });
}

async function waitForEditorText(text: string) {
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Document editor' })).toHaveTextContent(text));
}

function placeCursorAtEnd(editor: HTMLElement) {
  const text = editor.querySelector('p')?.firstChild;
  if (text === undefined || text === null) {
    throw new Error('Expected an editable paragraph text node');
  }
  const range = document.createRange();
  range.setStart(text, text.textContent?.length ?? 0);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent(document, new Event('selectionchange'));
}

afterEach(() => {
  cleanup();
});

describe('DocumentPage', () => {
  it('offers a newer IndexedDB draft and restores it only after confirmation', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    await seedDraft(drafts);
    renderPage({ api, drafts });

    expect(await screen.findByRole('dialog', { name: '发现本地草稿' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Document editor' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '恢复草稿' }));

    await waitForEditorText('Local draft');
  });

  it('discards a recovery draft only when the server version is chosen', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    await seedDraft(drafts);
    renderPage({ api, drafts });

    await userEvent.click(await screen.findByRole('button', { name: '使用服务器版本' }));

    await waitForEditorText('Server content');
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('advances the saved baseline without replacing content still being typed', async () => {
    const api = new TestDocumentApi();
    const drafts = createDraftStore();
    const { queryClient } = renderPage({ api, drafts });
    await waitForEditorText('Server content');
    const editor = screen.getByRole('textbox', { name: 'Document editor' });

    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local');

    await waitFor(() => expect(screen.getByLabelText('Save status')).toHaveTextContent('已保存'));
    expect(editor).toHaveTextContent('Server content local');
    expect(api.updates.at(-1)?.baseRevision).toBe(3);
    expect(queryClient.getQueryData<DocumentSnapshot>(['document', 'doc-1'])).toMatchObject({
      content: api.updates.at(-1)?.content,
      revision: 4,
    });
  });

  it('keeps a conflict draft when dismissed and can preserve it as a new document', async () => {
    const api = new TestDocumentApi();
    api.conflictOnUpdate = true;
    const drafts = createDraftStore();
    const openedDocuments: string[] = [];
    renderPage({ api, drafts, onOpenDocument: (documentId) => openedDocuments.push(documentId) });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: 'Document editor' });
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local conflict');
    expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: '稍后处理' }));
    expect(screen.queryByRole('dialog', { name: '保存冲突' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Save status')).toHaveTextContent('冲突');
    expect(await drafts.get('doc-1')).toMatchObject({ baseRevision: 3 });

    await userEvent.click(screen.getByRole('button', { name: '冲突' }));
    await userEvent.click(screen.getByRole('button', { name: '保留为副本' }));

    await waitFor(() => expect(openedDocuments).toEqual(['copy-1']));
    expect(api.creates).toHaveLength(1);
    expect(api.creates[0]?.content).toEqual(api.updates.at(-1)?.content);
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('reloads the remote content only when the server version resolves a conflict', async () => {
    const api = new TestDocumentApi();
    api.conflictOnUpdate = true;
    const drafts = createDraftStore();
    renderPage({ api, drafts });
    await waitForEditorText('Server content');

    const editor = screen.getByRole('textbox', { name: 'Document editor' });
    await userEvent.click(editor);
    placeCursorAtEnd(editor);
    await userEvent.keyboard(' local conflict');
    expect(await screen.findByRole('dialog', { name: '保存冲突' })).toBeVisible();
    api.document = documentSnapshot({
      content: documentWithText('remote-block', 'Remote winner'),
      revision: 7,
    });

    await userEvent.click(screen.getByRole('button', { name: '使用服务器版本' }));

    await waitForEditorText('Remote winner');
    expect(screen.getByLabelText('Save status')).toHaveTextContent('已保存');
    expect(await drafts.get('doc-1')).toBeUndefined();
  });
});

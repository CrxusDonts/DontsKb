import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';
import type { ToolbarBinding } from '../../../../src/features/editor/toolbars/format-toolbar';
import { useAgentDocumentBridge } from '../../../../src/features/workspace/use-agent-document-bridge';
import { notify } from '../../../../src/ui/notifications';

vi.mock('../../../../src/ui/notifications', () => ({
  notify: vi.fn(),
}));

describe('useAgentDocumentBridge', () => {
  it('tracks SelectionBookmark across earlier edits, invalidates when selected text is edited, and deduplicates createPageFromAnswer with error notifications', async () => {
    const onOpenDocument = vi.fn();
    let resolveCreate!: (doc: Awaited<ReturnType<DocumentApi['createDocument']>>) => void;
    const createDocument = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<DocumentApi['createDocument']>>>(resolve => {
          resolveCreate = resolve;
        }),
    );
    const api: DocumentApi = {
      getDocument: vi.fn(),
      updateDocument: vi.fn(),
      createDocument,
      listDocumentTree: vi.fn(async () => []),
      moveDocument: vi.fn(),
      listBacklinks: vi.fn(async () => []),
    };
    const queryClient = new QueryClient();

    render(
      <DocumentEditor
        documentId="doc-bridge"
        content={{
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'p-1' },
              content: [{ type: 'text', text: 'Hello world' }],
            },
          ],
        }}
        onChange={vi.fn()}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '正文编辑器' }) as HTMLElement & {
      editor: ToolbarBinding['editor'];
    };
    const toolbarBinding: ToolbarBinding = {
      editor: textbox.editor,
      isComposing: () => false,
      openFind: vi.fn(),
    };

    const onOpenAgentPanel = vi.fn();
    const { result, rerender } = renderHook(
      ({ currentDocumentId }: { currentDocumentId?: string }) =>
        useAgentDocumentBridge({
          currentDocumentId,
          documentLayout: true,
          documentEditingDisabled: false,
          toolbarBinding,
          rightPanel: null,
          onOpenAgentPanel,
          api,
          queryClient,
          router: null,
          onOpenDocument,
        }),
      { initialProps: { currentDocumentId: 'doc-bridge' } },
    );

    // 1) Initial selection updates live hasActiveSelection and memoizes AskAgentContext value.
    const firstContext = result.current.askAgentContextValue;
    expect(firstContext).not.toBeNull();
    rerender({ currentDocumentId: 'doc-bridge' });
    expect(result.current.askAgentContextValue).toBe(firstContext);

    act(() => {
      textbox.editor.commands.setTextSelection({ from: 7, to: 12 });
    });
    expect(result.current.hasActiveSelection).toBe(true);

    // 2) Ask agent captures bookmark, survives collapsing selection, and maps across earlier insertion.
    act(() => {
      result.current.askAgentContextValue?.askAgent({ text: 'world', from: 7, to: 12 });
    });
    expect(onOpenAgentPanel).toHaveBeenCalledTimes(1);

    act(() => {
      textbox.editor.commands.setTextSelection(1);
    });
    expect(result.current.hasActiveSelection).toBe(true);

    act(() => {
      textbox.editor.commands.insertContentAt(1, 'Hi ');
    });
    expect(result.current.hasActiveSelection).toBe(true);

    await act(async () => {
      await result.current.insertIntoDocument('Earth', 'replace');
    });
    expect(textbox.textContent).toBe('Hi Hello Earth');
    expect(result.current.hasActiveSelection).toBe(false);

    // 3) Modifying bookmarked text itself invalidates the bookmark cleanly.
    act(() => {
      textbox.editor.commands.setTextSelection({ from: 10, to: 15 });
      result.current.askAgentContextValue?.askAgent({ text: 'Earth', from: 10, to: 15 });
    });
    expect(result.current.hasActiveSelection).toBe(true);
    act(() => {
      textbox.editor.commands.setTextSelection(1);
      textbox.editor.commands.insertContentAt(12, 'X');
    });
    expect(result.current.hasActiveSelection).toBe(false);

    // 4) In-flight deduplication prevents duplicate documents, and failures surface notifications.
    let p1!: Promise<void> | void;
    let p2!: Promise<void> | void;
    act(() => {
      p1 = result.current.createPageFromAnswer?.('# 标题一\n\n正文内容');
      p2 = result.current.createPageFromAnswer?.('# 标题一\n\n正文内容');
    });
    expect(p1).toBe(p2);
    await waitFor(() => expect(createDocument).toHaveBeenCalledTimes(1));
    await act(async () => {
      resolveCreate({
        id: 'created-1',
        ownerId: 'ws-1',
        title: '标题一',
        content: createEmptyDocument('b-1'),
        contentSchemaVersion: 10,
        revision: 1,
        updatedAt: '2026-11-21T00:00:00.000Z',
      });
      await p1;
    });
    expect(createDocument).toHaveBeenCalledTimes(1);
    expect(onOpenDocument).toHaveBeenCalledWith('created-1');

    createDocument.mockRejectedValueOnce(new Error('创建失败'));
    await act(async () => {
      await result.current.createPageFromAnswer?.('# 失败测试');
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ topic: 'agent-create-page', tone: 'error', message: '创建失败' }),
    );
  });
});

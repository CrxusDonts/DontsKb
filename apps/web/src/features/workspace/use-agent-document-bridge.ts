import type { QueryClient } from '@tanstack/react-query';
import type { useRouter } from '@tanstack/react-router';
import { type SelectionBookmark, TextSelection } from '@tiptap/pm/state';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '../../ui/notifications';
import { createPage } from '../documents/creation/use-create-page';
import type { DocumentApi } from '../documents/use-document';
import type { AgentInsertMode, AskAgentAction, AskAgentSelectionInput } from '../editor/selection/ask-agent-context';
import type { ToolbarBinding } from '../editor/toolbars/format-toolbar';
import type { AgentSelection } from '../personal-agent/conversation/agent-selection';
import type { RightPanel } from '../shell/shell-layout-state';

function deriveTitleFromMarkdown(markdown: string): string {
  const heading = markdown.match(/^\s*#{1,6}\s+(.+)$/m)?.[1];
  const firstLine =
    heading ??
    markdown
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(Boolean) ??
    '';
  const cleaned = firstLine
    .replace(/^[-*+>\s]+/, '')
    .replace(/[`*_~[\]]/g, '')
    .trim();
  return cleaned ? Array.from(cleaned).slice(0, 48).join('') : 'AI 生成页面';
}

interface RememberedSelectionBookmark {
  documentId?: string | undefined;
  editor: ToolbarBinding['editor'];
  bookmark: SelectionBookmark;
  expectedText: string;
}

export interface UseAgentDocumentBridgeOptions {
  currentDocumentId?: string | undefined;
  documentLayout: boolean;
  documentEditingDisabled: boolean;
  toolbarBinding: ToolbarBinding | null;
  rightPanel: RightPanel | null;
  onOpenAgentPanel: () => void;
  beforeWorkspaceNavigation?: (() => Promise<boolean>) | undefined;
  beforeAgentEdit?: (() => Promise<number>) | undefined;
  api: Pick<DocumentApi, 'createDocument' | 'creationScope'>;
  queryClient: QueryClient | null | undefined;
  router: ReturnType<typeof useRouter> | null;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}

export function useAgentDocumentBridge({
  currentDocumentId,
  documentLayout,
  documentEditingDisabled,
  toolbarBinding,
  rightPanel,
  onOpenAgentPanel,
  beforeWorkspaceNavigation,
  beforeAgentEdit,
  api,
  queryClient,
  router,
  onOpenDocument,
}: UseAgentDocumentBridgeOptions) {
  const [agentSelection, setAgentSelection] = useState<AgentSelection>();
  const [liveHasSelection, setLiveHasSelection] = useState(false);
  const [hasRememberedSelection, setHasRememberedSelection] = useState(false);

  const agentDocumentRef = useRef(currentDocumentId);
  agentDocumentRef.current = currentDocumentId;
  const toolbarBindingRef = useRef(toolbarBinding);
  toolbarBindingRef.current = toolbarBinding;
  const rightPanelRef = useRef<RightPanel | null>(rightPanel);
  rightPanelRef.current = rightPanel;
  const onOpenAgentPanelRef = useRef(onOpenAgentPanel);
  onOpenAgentPanelRef.current = onOpenAgentPanel;
  const beforeNavRef = useRef(beforeWorkspaceNavigation);
  beforeNavRef.current = beforeWorkspaceNavigation;
  const beforeAgentEditRef = useRef(beforeAgentEdit);
  beforeAgentEditRef.current = beforeAgentEdit;
  const onOpenDocRef = useRef(onOpenDocument);
  onOpenDocRef.current = onOpenDocument;

  const rememberedBookmarkRef = useRef<RememberedSelectionBookmark | null>(null);
  const creatingFromAnswerRef = useRef<Promise<void> | null>(null);

  const clearRememberedBookmark = useCallback(() => {
    rememberedBookmarkRef.current = null;
    setHasRememberedSelection(false);
  }, []);

  useEffect(() => {
    clearRememberedBookmark();
  }, [currentDocumentId, clearRememberedBookmark]);

  useEffect(() => {
    clearRememberedBookmark();
    const editor = toolbarBinding?.editor;
    if (!editor || editor.isDestroyed) {
      setLiveHasSelection(false);
      return;
    }

    const syncLiveSelection = () => {
      const selection = editor.state?.selection;
      setLiveHasSelection(!editor.isDestroyed && Boolean(selection && selection.from < selection.to));
    };

    const onTransaction = ({
      transaction,
    }: {
      transaction: {
        docChanged: boolean;
        doc: ToolbarBinding['editor']['state']['doc'];
        mapping: Parameters<SelectionBookmark['map']>[0];
      };
    }) => {
      syncLiveSelection();
      if (!transaction.docChanged) return;
      const remembered = rememberedBookmarkRef.current;
      if (!remembered || remembered.editor !== editor) return;
      const mapped = remembered.bookmark.map(transaction.mapping);
      const resolved = mapped.resolve(transaction.doc);
      if (resolved.from >= resolved.to) {
        clearRememberedBookmark();
        return;
      }
      const currentText = transaction.doc.textBetween(resolved.from, resolved.to, '\n');
      if (currentText !== remembered.expectedText) {
        clearRememberedBookmark();
        return;
      }
      rememberedBookmarkRef.current = {
        ...remembered,
        bookmark: mapped,
      };
    };

    const onDestroy = () => {
      clearRememberedBookmark();
      setLiveHasSelection(false);
    };

    syncLiveSelection();
    editor.on?.('selectionUpdate', syncLiveSelection);
    editor.on?.('transaction', onTransaction);
    editor.on?.('destroy', onDestroy);
    return () => {
      editor.off?.('selectionUpdate', syncLiveSelection);
      editor.off?.('transaction', onTransaction);
      editor.off?.('destroy', onDestroy);
    };
  }, [toolbarBinding, clearRememberedBookmark]);

  const canInsertIntoDocument =
    documentLayout && !documentEditingDisabled && toolbarBinding !== null && toolbarBinding.editor.isEditable;

  const insertIntoDocument = useCallback(
    async (markdown: string, mode: AgentInsertMode) => {
      const binding = toolbarBindingRef.current;
      const targetDocId = agentDocumentRef.current;
      if (!binding || binding.editor.isDestroyed || !binding.editor.isEditable || binding.isComposing()) return;
      const trimmed = markdown.trim();
      if (!trimmed) return;
      const [{ fromMarkdown, repairMissingBlockIds }, { Fragment, Slice }] = await Promise.all([
        import('@dontskb/editor'),
        import('@tiptap/pm/model'),
      ]);
      const currentBinding = toolbarBindingRef.current;
      if (
        !currentBinding ||
        currentBinding.editor !== binding.editor ||
        currentBinding.editor.isDestroyed ||
        !currentBinding.editor.isEditable ||
        currentBinding.isComposing() ||
        agentDocumentRef.current !== targetDocId
      )
        return;
      const activeEditor = currentBinding.editor;
      const parsed = repairMissingBlockIds(fromMarkdown(trimmed).content);
      const jsonNodes = parsed.content ?? [];
      if (jsonNodes.length === 0) return;
      const pmNodes = jsonNodes.map(node => activeEditor.state.schema.nodeFromJSON(node));
      const { doc, selection } = activeEditor.state;
      const tr = activeEditor.state.tr;
      if (mode === 'append') {
        const slice = new Slice(Fragment.fromArray(pmNodes), 0, 0);
        if (activeEditor.isEmpty) {
          tr.replaceRange(0, doc.content.size, slice);
        } else {
          tr.replaceRange(doc.content.size, doc.content.size, slice);
        }
      } else if (mode === 'replace') {
        const openStart = pmNodes[0]?.type.name === 'paragraph' ? 1 : 0;
        const openEnd = pmNodes.at(-1)?.type.name === 'paragraph' ? 1 : 0;
        const slice = new Slice(Fragment.fromArray(pmNodes), openStart, openEnd);
        const remembered = rememberedBookmarkRef.current;
        let range = { from: selection.to, to: selection.to };
        if (selection.from < selection.to) {
          range = { from: selection.from, to: selection.to };
        } else if (remembered && remembered.editor === activeEditor && remembered.documentId === targetDocId) {
          const resolved = remembered.bookmark.resolve(doc);
          if (
            resolved.from < resolved.to &&
            doc.textBetween(resolved.from, resolved.to, '\n') === remembered.expectedText
          ) {
            range = { from: resolved.from, to: resolved.to };
          }
        }
        tr.replaceRange(range.from, range.to, slice);
        clearRememberedBookmark();
      } else {
        const openStart = pmNodes[0]?.type.name === 'paragraph' ? 1 : 0;
        const openEnd = pmNodes.at(-1)?.type.name === 'paragraph' ? 1 : 0;
        if (activeEditor.isEmpty) {
          tr.replaceRange(0, doc.content.size, new Slice(Fragment.fromArray(pmNodes), 0, 0));
        } else {
          tr.replaceRange(selection.to, selection.to, new Slice(Fragment.fromArray(pmNodes), openStart, openEnd));
        }
      }
      activeEditor.view.dispatch(tr.scrollIntoView());
      activeEditor.view.focus();
    },
    [clearRememberedBookmark],
  );

  const canCreatePageFromAnswer = Boolean(queryClient && (onOpenDocument || router));
  const createPageFromAnswer = useMemo(() => {
    if (!canCreatePageFromAnswer || !queryClient) return undefined;
    return (markdown: string) => {
      const trimmed = markdown.trim();
      if (!trimmed) return Promise.resolve();
      if (creatingFromAnswerRef.current) return creatingFromAnswerRef.current;
      const run = (async () => {
        try {
          if (beforeNavRef.current && !(await beforeNavRef.current())) return;
          const { fromMarkdown, repairMissingBlockIds } = await import('@dontskb/editor');
          const content = repairMissingBlockIds(fromMarkdown(trimmed).content);
          await createPage({
            api,
            queryClient,
            parentId: null,
            title: deriveTitleFromMarkdown(trimmed),
            content,
            navigate: async documentId => {
              if (onOpenDocRef.current) await onOpenDocRef.current(documentId);
              else if (router)
                await router.navigate({ to: '/documents/$documentId', params: { documentId }, search: {} });
            },
          });
        } catch (error) {
          notify({
            topic: 'agent-create-page',
            message: error instanceof Error && error.message ? error.message : '无法从回答创建页面，请重试。',
            tone: 'error',
          });
        } finally {
          creatingFromAnswerRef.current = null;
        }
      })();
      creatingFromAnswerRef.current = run;
      return run;
    };
  }, [api, canCreatePageFromAnswer, queryClient, router]);

  const askAgent = useCallback((selection: AskAgentSelectionInput) => {
    const binding = toolbarBindingRef.current;
    if (selection.from < selection.to && binding && !binding.editor.isDestroyed) {
      const editor = binding.editor;
      const docSize = editor.state.doc.content.size;
      const clampedFrom = Math.max(0, Math.min(selection.from, docSize));
      const clampedTo = Math.max(clampedFrom, Math.min(selection.to, docSize));
      if (clampedFrom < clampedTo) {
        try {
          const resolvedSelection =
            editor.state.selection.from === clampedFrom && editor.state.selection.to === clampedTo
              ? editor.state.selection
              : TextSelection.between(editor.state.doc.resolve(clampedFrom), editor.state.doc.resolve(clampedTo));
          if (resolvedSelection.from < resolvedSelection.to) {
            rememberedBookmarkRef.current = {
              documentId: agentDocumentRef.current,
              editor,
              bookmark: resolvedSelection.getBookmark(),
              expectedText: editor.state.doc.textBetween(resolvedSelection.from, resolvedSelection.to, '\n'),
            };
            setHasRememberedSelection(true);
          }
        } catch {
          // Ignore non-text positions when capturing a fallback bookmark.
        }
      }
    }
    setAgentSelection({ ...selection, id: crypto.randomUUID() });
    if (rightPanelRef.current !== 'agent') onOpenAgentPanelRef.current();
  }, []);

  const hasBeforeAgentEdit = beforeAgentEdit !== undefined;
  const askAgentDiagram = useMemo(() => {
    if (!currentDocumentId || !hasBeforeAgentEdit) return undefined;
    return async (blockId: string) => {
      const handler = beforeAgentEditRef.current;
      if (!handler) return;
      const baseRevision = await handler();
      if (agentDocumentRef.current !== currentDocumentId) return;
      setAgentSelection({
        id: crypto.randomUUID(),
        text: '',
        workflow: {
          type: 'replace_article_diagram',
          documentId: currentDocumentId,
          baseRevision,
          blockId,
        },
      });
      if (rightPanelRef.current !== 'agent') onOpenAgentPanelRef.current();
    };
  }, [currentDocumentId, hasBeforeAgentEdit]);

  const askAgentContextValue = useMemo<AskAgentAction | null>(
    () =>
      documentLayout
        ? {
            askAgent,
            insertIntoDocument: canInsertIntoDocument ? insertIntoDocument : undefined,
            createPageFromAnswer,
            ...(askAgentDiagram ? { askAgentDiagram } : {}),
          }
        : null,
    [askAgent, askAgentDiagram, canInsertIntoDocument, createPageFromAnswer, documentLayout, insertIntoDocument],
  );

  const clearAgentSelection = useCallback(() => setAgentSelection(undefined), []);
  const hasActiveSelection = canInsertIntoDocument && (liveHasSelection || hasRememberedSelection);

  return {
    agentSelection,
    clearAgentSelection,
    canInsertIntoDocument,
    hasActiveSelection,
    insertIntoDocument,
    createPageFromAnswer,
    askAgentContextValue,
  };
}

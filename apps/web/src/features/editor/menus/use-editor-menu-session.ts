import type { Editor } from '@tiptap/react';
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AssetUploadKind } from '../../assets/asset-upload-controller';
import {
  canStartInternalLink,
  canStartSlash,
  detectComposedMenuTrigger,
  type InternalLinkSession,
  insertInternalLink,
  internalLinkQuery,
  internalLinkTextInRange,
  runSlashCommand,
  type SlashSession,
  slashQuery,
  slashTextInRange,
} from './editor-menu-commands';
import { filterInternalLinkItems, type InternalLinkItem } from './internal-link-items';
import { filterSlashItems, type SlashItem } from './slash-items';

export function useEditorMenuSession({
  editorRef,
  editable,
  composingRef,
  internalLinkItems,
  hasAskAgent,
  askAgentRef,
  requestAsset,
  openHtml,
  requestAiFromSlash,
}: {
  editorRef: RefObject<Editor | null>;
  editable: boolean;
  composingRef: RefObject<boolean>;
  internalLinkItems: readonly InternalLinkItem[];
  hasAskAgent: boolean;
  askAgentRef: RefObject<unknown>;
  requestAsset: (kind: AssetUploadKind) => void;
  openHtml: (options?: { slash?: SlashSession; trigger?: HTMLElement }) => Promise<void>;
  requestAiFromSlash: () => void;
}) {
  const [slashSession, setSlashSession] = useState<SlashSession | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [internalLinkSession, setInternalLinkSession] = useState<InternalLinkSession | null>(null);
  const [internalLinkSelectedIndex, setInternalLinkSelectedIndex] = useState(0);

  const slashSessionRef = useRef<SlashSession | null>(null);
  const selectedIndexRef = useRef(0);
  const internalLinkSessionRef = useRef<InternalLinkSession | null>(null);
  const internalLinkSelectedIndexRef = useRef(0);
  const pendingCompositionTriggerRef = useRef(false);
  const internalLinkItemsRef = useRef(internalLinkItems);
  internalLinkItemsRef.current = internalLinkItems;

  const updateSlashSession = (session: SlashSession | null) => {
    slashSessionRef.current = session;
    setSlashSession(session);
  };

  const updateSelectedIndex = (index: number) => {
    selectedIndexRef.current = index;
    setSelectedIndex(index);
  };

  const updateInternalLinkSession = (session: InternalLinkSession | null) => {
    internalLinkSessionRef.current = session;
    setInternalLinkSession(session);
  };

  const updateInternalLinkSelectedIndex = (index: number) => {
    internalLinkSelectedIndexRef.current = index;
    setInternalLinkSelectedIndex(index);
  };

  const handlersRef = useRef({
    handleKeyDown(currentEditor: Editor, event: KeyboardEvent): boolean {
      if (!currentEditor.isEditable || event.isComposing || composingRef.current) {
        return false;
      }

      const currentInternalLinkSession = internalLinkSessionRef.current;
      if (currentInternalLinkSession !== null) {
        const query = internalLinkQuery(currentEditor, currentInternalLinkSession);
        if (query === null) {
          updateInternalLinkSession(null);
          updateInternalLinkSelectedIndex(0);
          return false;
        }

        const items = filterInternalLinkItems(internalLinkItemsRef.current, query);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (items.length > 0) {
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            updateInternalLinkSelectedIndex(
              (internalLinkSelectedIndexRef.current + direction + items.length) % items.length,
            );
          }
          return true;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          const item = items[internalLinkSelectedIndexRef.current];
          if (item !== undefined && insertInternalLink(currentEditor, item, currentInternalLinkSession)) {
            updateInternalLinkSession(null);
            updateInternalLinkSelectedIndex(0);
          }
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          updateInternalLinkSession(null);
          updateInternalLinkSelectedIndex(0);
          return true;
        }
        if (event.key === 'Backspace') {
          event.preventDefault();
          const cursor = currentEditor.state.selection.from;
          if (cursor > currentInternalLinkSession.from) {
            currentEditor.commands.deleteRange({ from: cursor - 1, to: cursor });
          }
          updateInternalLinkSelectedIndex(0);
          return true;
        }
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          currentEditor.commands.insertContent(event.key);
          updateInternalLinkSelectedIndex(0);
          return true;
        }
        return false;
      }

      const currentSlashSession = slashSessionRef.current;
      if (currentSlashSession !== null) {
        const query = slashQuery(currentEditor, currentSlashSession);
        if (query === null) {
          updateSlashSession(null);
          updateSelectedIndex(0);
          return false;
        }

        const items = filterSlashItems(query).filter(item => askAgentRef.current !== null || item.id !== 'ask-ai');
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (items.length > 0) {
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            updateSelectedIndex((selectedIndexRef.current + direction + items.length) % items.length);
          }
          return true;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          const item = items[selectedIndexRef.current];
          if (item !== undefined) {
            const result = runSlashCommand(
              currentEditor,
              item.id,
              currentSlashSession,
              requestAsset,
              session => {
                void openHtml({ slash: session });
              },
              askAgentRef.current ? requestAiFromSlash : undefined,
            );
            if (result) {
              updateSlashSession(null);
              updateSelectedIndex(0);
            }
          }
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          updateSlashSession(null);
          updateSelectedIndex(0);
          return true;
        }
        if (event.key === 'Backspace') {
          event.preventDefault();
          const cursor = currentEditor.state.selection.from;
          if (cursor > currentSlashSession.from) {
            currentEditor.commands.deleteRange({ from: cursor - 1, to: cursor });
          }
          updateSelectedIndex(0);
          return true;
        }
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          currentEditor.commands.insertContent(event.key);
          updateSelectedIndex(0);
          return true;
        }
        return false;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return false;
      }
      pendingCompositionTriggerRef.current = false;
      if ((event.key === '/' || event.key === '／' || event.key === '、') && canStartSlash(currentEditor, event.key)) {
        event.preventDefault();
        const from = currentEditor.state.selection.from;
        currentEditor.commands.insertContent(event.key);
        updateSelectedIndex(0);
        updateSlashSession({ from, to: currentEditor.state.selection.from });
        return true;
      }
      if ((event.key === '[' || event.key === '【') && canStartInternalLink(currentEditor, event.key)) {
        event.preventDefault();
        const from = currentEditor.state.selection.from - 1;
        currentEditor.commands.insertContent(event.key);
        updateInternalLinkSelectedIndex(0);
        updateInternalLinkSession({ from, to: currentEditor.state.selection.from });
        return true;
      }
      return false;
    },
    onCompositionStart() {
      pendingCompositionTriggerRef.current = false;
    },
    onCompositionEnd(currentEditor: Editor | null, event: CompositionEvent) {
      const currentSlashSession = slashSessionRef.current;
      if (
        currentEditor !== null &&
        currentSlashSession !== null &&
        slashQuery(currentEditor, currentSlashSession) !== null
      ) {
        updateSlashSession({ ...currentSlashSession });
        updateSelectedIndex(0);
      } else if (currentSlashSession !== null) {
        updateSlashSession(null);
        updateSelectedIndex(0);
      }
      const currentInternalLinkSession = internalLinkSessionRef.current;
      if (
        currentEditor !== null &&
        currentInternalLinkSession !== null &&
        internalLinkQuery(currentEditor, currentInternalLinkSession) !== null
      ) {
        updateInternalLinkSession({ ...currentInternalLinkSession });
        updateInternalLinkSelectedIndex(0);
      } else if (currentInternalLinkSession !== null) {
        updateInternalLinkSession(null);
        updateInternalLinkSelectedIndex(0);
      }
      if (
        currentEditor !== null &&
        slashSessionRef.current === null &&
        internalLinkSessionRef.current === null &&
        /[／/、【[]/.test(event.data ?? '')
      ) {
        const detected = detectComposedMenuTrigger(currentEditor);
        if (detected?.kind === 'slash') {
          updateSelectedIndex(0);
          updateSlashSession(detected.session);
        } else if (detected?.kind === 'internalLink') {
          updateInternalLinkSelectedIndex(0);
          updateInternalLinkSession(detected.session);
        } else {
          pendingCompositionTriggerRef.current = true;
        }
      }
    },
    onBlur() {
      pendingCompositionTriggerRef.current = false;
      updateSlashSession(null);
      updateSelectedIndex(0);
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
    },
    syncOnTransaction(updatedEditor: Editor, transactions: readonly Editor['state']['tr'][], documentChanged: boolean) {
      const currentSlashSession = slashSessionRef.current;
      if (currentSlashSession !== null) {
        const mappedSlashSession = transactions.reduce<SlashSession>(
          (session, currentTransaction) => ({
            from: currentTransaction.mapping.map(session.from, -1),
            to: currentTransaction.mapping.map(session.to, 1),
          }),
          currentSlashSession,
        );
        const nextSlashQuery = composingRef.current
          ? slashTextInRange(updatedEditor, mappedSlashSession)
          : slashQuery(updatedEditor, mappedSlashSession);
        if (nextSlashQuery === null) {
          updateSlashSession(null);
          updateSelectedIndex(0);
        } else if (
          documentChanged ||
          mappedSlashSession.from !== currentSlashSession.from ||
          mappedSlashSession.to !== currentSlashSession.to
        ) {
          updateSlashSession(mappedSlashSession);
          updateSelectedIndex(0);
        }
      }

      const currentInternalLinkSession = internalLinkSessionRef.current;
      if (currentInternalLinkSession !== null) {
        const mappedInternalLinkSession = transactions.reduce<InternalLinkSession>(
          (session, currentTransaction) => ({
            from: currentTransaction.mapping.map(session.from, -1),
            to: currentTransaction.mapping.map(session.to, 1),
          }),
          currentInternalLinkSession,
        );
        const nextInternalLinkQuery = composingRef.current
          ? internalLinkTextInRange(updatedEditor, mappedInternalLinkSession)
          : internalLinkQuery(updatedEditor, mappedInternalLinkSession);
        if (nextInternalLinkQuery === null) {
          updateInternalLinkSession(null);
          updateInternalLinkSelectedIndex(0);
        } else if (
          documentChanged ||
          mappedInternalLinkSession.from !== currentInternalLinkSession.from ||
          mappedInternalLinkSession.to !== currentInternalLinkSession.to
        ) {
          updateInternalLinkSession(mappedInternalLinkSession);
          updateInternalLinkSelectedIndex(0);
        }
      }
      if (
        pendingCompositionTriggerRef.current &&
        !composingRef.current &&
        documentChanged &&
        slashSessionRef.current === null &&
        internalLinkSessionRef.current === null
      ) {
        pendingCompositionTriggerRef.current = false;
        const detected = detectComposedMenuTrigger(updatedEditor);
        if (detected?.kind === 'slash') {
          updateSelectedIndex(0);
          updateSlashSession(detected.session);
        } else if (detected?.kind === 'internalLink') {
          updateInternalLinkSelectedIndex(0);
          updateInternalLinkSession(detected.session);
        }
      }
    },
  });

  const activeEditor = editorRef.current;
  const currentSlashQuery = activeEditor && slashSession !== null ? slashQuery(activeEditor, slashSession) : null;
  const filteredItems = useMemo(
    () => filterSlashItems(currentSlashQuery ?? '').filter(item => hasAskAgent || item.id !== 'ask-ai'),
    [currentSlashQuery, hasAskAgent],
  );
  const safeSelectedIndex = filteredItems.length === 0 ? 0 : Math.min(selectedIndex, filteredItems.length - 1);
  const slashMenuOpen = editable && slashSession !== null && currentSlashQuery !== null;

  const currentInternalLinkQuery =
    activeEditor && internalLinkSession !== null ? internalLinkQuery(activeEditor, internalLinkSession) : null;
  const filteredInternalLinkItems = useMemo(
    () => filterInternalLinkItems(internalLinkItems, currentInternalLinkQuery ?? ''),
    [currentInternalLinkQuery, internalLinkItems],
  );
  const safeInternalLinkSelectedIndex =
    filteredInternalLinkItems.length === 0
      ? 0
      : Math.min(internalLinkSelectedIndex, filteredInternalLinkItems.length - 1);
  const internalLinkMenuOpen = editable && internalLinkSession !== null && currentInternalLinkQuery !== null;

  useEffect(() => {
    const currentEditor = editorRef.current;
    if (!currentEditor) return;
    const editorElement = currentEditor.view.dom;
    const selectedSlashItem = slashMenuOpen ? filteredItems[safeSelectedIndex] : undefined;
    const selectedInternalLinkItem = internalLinkMenuOpen
      ? filteredInternalLinkItems[safeInternalLinkSelectedIndex]
      : undefined;
    if (!slashMenuOpen && !internalLinkMenuOpen) {
      editorElement.removeAttribute('aria-controls');
      editorElement.removeAttribute('aria-activedescendant');
      return;
    }

    editorElement.setAttribute('aria-controls', internalLinkMenuOpen ? 'internal-link-menu' : 'slash-menu');
    if (selectedInternalLinkItem !== undefined) {
      editorElement.setAttribute('aria-activedescendant', `internal-link-item-${selectedInternalLinkItem.documentId}`);
    } else if (selectedSlashItem !== undefined) {
      editorElement.setAttribute('aria-activedescendant', `slash-item-${selectedSlashItem.id}`);
    } else {
      editorElement.removeAttribute('aria-activedescendant');
    }

    return () => {
      editorElement.removeAttribute('aria-controls');
      editorElement.removeAttribute('aria-activedescendant');
    };
  }, [
    editorRef,
    filteredInternalLinkItems,
    filteredItems,
    internalLinkMenuOpen,
    safeInternalLinkSelectedIndex,
    safeSelectedIndex,
    slashMenuOpen,
  ]);

  const closeSlashSession = () => {
    updateSlashSession(null);
    updateSelectedIndex(0);
  };

  const resetMenuSessions = useCallback(() => {
    updateSlashSession(null);
    updateSelectedIndex(0);
    updateInternalLinkSession(null);
    updateInternalLinkSelectedIndex(0);
  }, []);

  const selectSlashItem = (item: SlashItem, trigger?: HTMLElement) => {
    const currentEditor = editorRef.current;
    const session = slashSessionRef.current;
    if (!currentEditor || session === null || composingRef.current || !currentEditor.isEditable) {
      return;
    }
    if (
      runSlashCommand(
        currentEditor,
        item.id,
        session,
        requestAsset,
        captured => {
          void openHtml({ slash: captured, ...(trigger ? { trigger } : {}) });
        },
        askAgentRef.current ? requestAiFromSlash : undefined,
      )
    ) {
      closeSlashSession();
    }
  };

  const selectSlashAiIntent = (runIntent: () => void) => {
    const currentEditor = editorRef.current;
    const session = slashSessionRef.current;
    if (!currentEditor || session === null || composingRef.current || !currentEditor.isEditable) {
      return;
    }
    if (runSlashCommand(currentEditor, 'ask-ai', session, requestAsset, () => {}, runIntent)) {
      closeSlashSession();
    }
  };

  const selectInternalLinkItem = (item: InternalLinkItem) => {
    const currentEditor = editorRef.current;
    const session = internalLinkSessionRef.current;
    if (!currentEditor || session === null || composingRef.current || !currentEditor.isEditable) {
      return;
    }
    if (insertInternalLink(currentEditor, item, session)) {
      updateInternalLinkSession(null);
      updateInternalLinkSelectedIndex(0);
    }
  };

  return {
    slashSession,
    currentSlashQuery,
    filteredItems,
    safeSelectedIndex,
    slashMenuOpen,
    internalLinkSession,
    currentInternalLinkQuery,
    filteredInternalLinkItems,
    safeInternalLinkSelectedIndex,
    internalLinkMenuOpen,
    menuHandlersRef: handlersRef,
    resetMenuSessions,
    selectSlashItem,
    selectSlashAiIntent,
    selectInternalLinkItem,
  };
}

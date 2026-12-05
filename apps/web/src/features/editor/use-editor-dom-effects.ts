import { BlockTarget } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { revealDetails } from '@dontskb/editor/browser/reveal-details';
import type { Editor } from '@tiptap/react';
import { type RefObject, useEffect, useRef } from 'react';

export function useEditorFocusOnReady(editor: Editor, editable: boolean, focusOnReady: boolean) {
  const didFocusOnReady = useRef(false);
  useEffect(() => {
    if (!focusOnReady || !editable || didFocusOnReady.current) return;
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed || !editor.isEditable || document.querySelector('dialog[open], [aria-modal="true"]'))
        return;
      didFocusOnReady.current = true;
      // The writer may have already placed the cursor or started naming the page.
      if (editor.isFocused || document.activeElement?.matches('input, textarea, [contenteditable="true"]')) return;
      editor.commands.focus('start', { scrollIntoView: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, editable, focusOnReady]);
}

export function useEditorBlockTarget({
  editor,
  targetBlockId,
  blockNavigationToken,
  onBlockTargetMissingRef,
}: {
  editor: Editor;
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  onBlockTargetMissingRef: RefObject<((missing: boolean) => void) | undefined>;
}) {
  useEffect(() => {
    const storage = editor.storage.blockTarget;
    const clearTarget = () => {
      if (storage.targetBlockId === targetBlockId) {
        storage.targetBlockId = null;
        editor.commands.updateDecorations(BlockTarget.name);
      }
    };

    storage.targetBlockId = null;
    editor.commands.updateDecorations(BlockTarget.name);
    if (targetBlockId === undefined) {
      onBlockTargetMissingRef.current?.(false);
      return undefined;
    }

    const target = editor.view.dom.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(targetBlockId)}"]`);
    if (target === null) {
      onBlockTargetMissingRef.current?.(true);
      return clearTarget;
    }

    onBlockTargetMissingRef.current?.(false);
    revealDetails(target);
    // Commit removal before reapplying the same animation during a repeated navigation.
    void target.offsetWidth;
    storage.targetBlockId = targetBlockId;
    editor.commands.updateDecorations(BlockTarget.name);
    target.scrollIntoView({ block: /^H[1-6]$/.test(target.tagName) ? 'start' : 'center' });
    target.addEventListener('animationend', clearTarget, { once: true });
    const fallback = globalThis.setTimeout(clearTarget, 1_600);
    return () => {
      globalThis.clearTimeout(fallback);
      target.removeEventListener('animationend', clearTarget);
      clearTarget();
    };
  }, [editor, targetBlockId, blockNavigationToken, onBlockTargetMissingRef]);
}

export function useEditorRestoredFlash(editor: Editor, documentId?: string) {
  useEffect(() => {
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let highlighted: HTMLElement | undefined;
    const clear = () => {
      highlighted?.classList.remove('document-restored-flash');
      highlighted = undefined;
      if (timer !== undefined) clearTimeout(timer);
    };
    const restored = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail?.documentId !== documentId) return;
      cancelAnimationFrame(frame);
      clear();
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        if (editor.view.dom.closest('dialog, [role="dialog"]')) return;
        const scrollRegion = editor.view.dom.closest('.workspace-main');
        const bounds = scrollRegion?.getBoundingClientRect();
        const header = scrollRegion?.querySelector('.workspace-topbar')?.getBoundingClientRect();
        const top = Math.max(0, bounds?.top ?? 0, header?.bottom ?? 0);
        const bottom = Math.min(innerHeight, bounds?.bottom ?? innerHeight);
        highlighted = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(':scope > [data-blockid]')).find(
          block => {
            const rect = block.getBoundingClientRect();
            return rect.bottom > top && rect.top < bottom;
          },
        );
        // Visual feedback only: restoration must retain scroll, focus and editor selection.
        highlighted?.classList.add('document-restored-flash');
        timer = setTimeout(clear, 1500);
      });
    };
    window.addEventListener('dontskb:document-restored', restored);
    return () => {
      window.removeEventListener('dontskb:document-restored', restored);
      cancelAnimationFrame(frame);
      clear();
    };
  }, [editor, documentId]);
}

export function useEditorFindShortcut(editor: Editor, isComposing: () => boolean, openFind: () => void) {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!editor?.isEditable || editor.isDestroyed || isImeComposing(event) || isComposing()) return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'f' &&
        editor.view.hasFocus()
      ) {
        event.preventDefault();
        openFind();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [editor, isComposing, openFind]);
}

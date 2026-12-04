import { type RefObject, useEffect } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { useWorkspaceShortcuts } from '../shell/shared-shell';
import type { ShellLayoutAction } from '../shell/shell-layout-state';

export function useWorkspaceShellKeyboard({
  shellRef,
  documentLayout,
  focusMode,
  createPageEnabled,
  agentPanelEnabled = true,
  disabled = false,
  onCreatePage,
  onSearch,
  onShortcuts,
  dispatch,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  documentLayout: boolean;
  focusMode: boolean;
  createPageEnabled: boolean;
  agentPanelEnabled?: boolean | undefined;
  disabled?: boolean | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  onSearch: () => void;
  onShortcuts: () => void;
  dispatch: (action: ShellLayoutAction) => void;
}) {
  useEffect(() => {
    if (!documentLayout || disabled) return;
    const onFocusKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
        if (document.querySelector('[role="dialog"], dialog[open]')) return;
        event.preventDefault();
        event.stopPropagation();
        dispatch({ type: 'toggleFocusMode' });
        return;
      }
      if (event.key === 'Escape' && focusMode && !event.defaultPrevented) {
        if (
          document.querySelector(
            '[role="dialog"], dialog[open], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
          )
        ) {
          return;
        }
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
          return;
        }
        event.preventDefault();
        dispatch({ type: 'setFocusMode', active: false });
      }
    };
    window.addEventListener('keydown', onFocusKeyDown, true);
    return () => window.removeEventListener('keydown', onFocusKeyDown, true);
  }, [documentLayout, disabled, focusMode, dispatch]);

  useWorkspaceShortcuts({
    disabled,
    agentPanelEnabled,
    detailsEnabled: documentLayout,
    dispatch,
    onSearch,
    onCreatePage: createPageEnabled && onCreatePage ? () => onCreatePage(null) : undefined,
    onShortcuts,
    dialogSelector: '[role="dialog"], [aria-modal="true"], dialog[open]',
  });

  useEffect(() => {
    if (disabled) return;
    const cycleRegions = (event: KeyboardEvent) => {
      if (
        event.key !== 'F6' ||
        isImeComposing(event) ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        document.querySelector('[role="dialog"], dialog[open]')
      )
        return;
      const regions = Array.from(
        shellRef.current?.querySelectorAll<HTMLElement>('[data-shell-sidebar], main, [role="complementary"]') ?? [],
      ).filter(
        region =>
          !region.closest('[inert], [aria-hidden="true"]') &&
          !(region.matches('main') && region.closest('[role="complementary"]')),
      );
      const index = regions.findIndex(region => region.contains(document.activeElement));
      const next = regions[(index + (event.shiftKey ? -1 : 1) + regions.length) % regions.length];
      const target = next?.matches('main')
        ? (next.querySelector<HTMLElement>('.document-title-input:not(:disabled):not([readonly])') ??
          next.querySelector<HTMLElement>('.editor-slot [role="textbox"]:not([contenteditable="false"])') ??
          next.querySelector<HTMLElement>('article'))
        : (next?.querySelector<HTMLElement>('[aria-label="搜索或执行命令"]') ??
          next?.querySelector<HTMLElement>('button:not(:disabled), textarea:not(:disabled), [tabindex="0"]'));
      if (target) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', cycleRegions);
    return () => window.removeEventListener('keydown', cycleRegions);
  }, [shellRef, disabled]);
}

import { isImeComposing } from '@dontskb/editor/browser/ime';
import { useEffect } from 'react';

export interface ShellShortcutHandlers {
  onCommandPalette?: () => void;
  onCreatePage?: () => void;
  onAgent?: () => void;
  onDetails?: () => void;
  onToggleSidebar?: () => void;
  onShortcutHelp?: () => void;
}

export function useShellShortcuts(handlers: ShellShortcutHandlers): void {
  const { onCommandPalette, onCreatePage, onAgent, onDetails, onToggleSidebar, onShortcutHelp } = handlers;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposing(event) || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey) {
        if (!event.shiftKey && event.code === 'KeyN' && onCreatePage) {
          event.preventDefault();
          onCreatePage();
        }
        return;
      }
      const key = event.key.toLowerCase();
      const handler = event.shiftKey
        ? key === 'i'
          ? onDetails
          : undefined
        : (
            { k: onCommandPalette, j: onAgent, '\\': onToggleSidebar, '/': onShortcutHelp } as Record<
              string,
              (() => void) | undefined
            >
          )[key];
      if (!handler) return;
      event.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCommandPalette, onCreatePage, onAgent, onDetails, onToggleSidebar, onShortcutHelp]);
}

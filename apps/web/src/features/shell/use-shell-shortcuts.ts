import { isImeComposing } from '../../ui/ime';
import { useEffect } from 'react';

export interface ShellShortcutHandlers {
  onCommandPalette?: () => void;
  onAgent?: () => void;
  onDetails?: () => void;
  onToggleSidebar?: () => void;
  onShortcutHelp?: () => void;
}

export function useShellShortcuts(handlers: ShellShortcutHandlers): void {
  const { onCommandPalette, onAgent, onDetails, onToggleSidebar, onShortcutHelp } = handlers;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || !(event.metaKey || event.ctrlKey) || event.altKey) return;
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
  }, [onCommandPalette, onAgent, onDetails, onToggleSidebar, onShortcutHelp]);
}

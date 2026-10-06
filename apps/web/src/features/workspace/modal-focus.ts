import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

const focusableSelector = [
  'button:not(:disabled)',
  'input:not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'a[href]',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function containModalFocus(event: ReactKeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab' || event.nativeEvent.isComposing) return;
  const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    element => !element.hidden && element.getAttribute('aria-hidden') !== 'true',
  );
  if (focusable.length === 0) {
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    return;
  }
  const first = focusable[0]!;
  const last = focusable.at(-1)!;
  const active = document.activeElement;
  if (event.shiftKey && (active === event.currentTarget || active === first || !event.currentTarget.contains(active))) {
    event.preventDefault();
    last.focus({ preventScroll: true });
  } else if (
    !event.shiftKey &&
    (active === event.currentTarget || active === last || !event.currentTarget.contains(active))
  ) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}

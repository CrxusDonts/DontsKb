import type { Editor } from '@tiptap/react';
/** Expand ancestors before selection/scroll, retaining the input that initiated navigation. */
export function revealDetails(element: Element): void {
  const ancestors: HTMLElement[] = [];
  let current = element.closest<HTMLElement>('[data-type="details"]');
  while (current) {
    ancestors.unshift(current);
    current = current.parentElement?.closest<HTMLElement>('[data-type="details"]') ?? null;
  }
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  for (const details of ancestors)
    if (!details.classList.contains('is-open')) details.querySelector<HTMLButtonElement>(':scope > button')?.click();
  active?.focus({ preventScroll: true });
  if (ancestors.length && active)
    requestAnimationFrame(() => {
      if (active.isConnected && document.activeElement?.closest('.document-editor-content'))
        active.focus({ preventScroll: true });
    });
}
export function revealDetailsAt(editor: Editor, position: number): void {
  const dom = editor.view.domAtPos(position).node;
  const element = dom instanceof Element ? dom : dom.parentElement;
  if (element) revealDetails(element);
}

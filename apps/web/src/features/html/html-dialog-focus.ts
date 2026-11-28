let htmlDialogTrigger: HTMLElement | null = null;
/** Called by insertion entry points before opening; Safari pointer clicks may not focus buttons. */
export function rememberHtmlDialogTrigger(element: HTMLElement): void {
  htmlDialogTrigger = element.closest('details')?.querySelector<HTMLElement>('summary') ?? element;
}
export function takeTrigger(): HTMLElement | null {
  const target = htmlDialogTrigger;
  htmlDialogTrigger = null;
  return target?.isConnected ? target : document.activeElement instanceof HTMLElement ? document.activeElement : null;
}
export function restoreFocus(target: HTMLElement | null): void {
  window.setTimeout(
    () =>
      window.requestAnimationFrame(() => {
        if (target?.isConnected && !document.querySelector('[role=dialog][data-state=open]'))
          target.focus({ preventScroll: true });
      }),
    0,
  );
}

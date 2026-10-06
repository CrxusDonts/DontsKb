import './confirm-action.css';

let pending: HTMLDialogElement | undefined;

/** Native dialog supplies top-layer focus trapping; all visible content uses our design tokens. */
export function confirmAction(
  message: string,
  {
    title = '有修改尚未保存',
    confirmLabel = '仍然离开',
    cancelLabel = '继续编辑',
    signal,
  }: {
    title?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    signal?: AbortSignal | undefined;
  } = {},
): Promise<boolean> {
  if (pending || signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    pending = dialog;
    dialog.className =
      'brand-confirm box-border m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-solid border-subtle bg-raised p-6 font-ui text-foreground shadow-[var(--shadow-overlay)]';
    dialog.setAttribute('aria-labelledby', 'brand-confirm-title');
    dialog.setAttribute('aria-describedby', 'brand-confirm-message');
    const heading = document.createElement('h2');
    heading.id = 'brand-confirm-title';
    heading.className = 'mt-0 mb-3 text-xl font-semibold tracking-tight';
    heading.textContent = title;
    const description = document.createElement('p');
    description.id = 'brand-confirm-message';
    description.className = 'm-0 text-sm leading-7 text-muted';
    description.textContent = message;
    const actions = document.createElement('div');
    actions.className =
      'brand-confirm-actions mt-6 flex flex-wrap justify-end gap-2 border-0 border-t border-solid border-subtle pt-4';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className =
      'box-border min-h-11 rounded-lg border border-solid border-transparent bg-accent px-4 py-2 text-sm font-medium text-accent-contrast transition-colors hover:bg-accent-hover';
    cancel.textContent = cancelLabel;
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.textContent = confirmLabel;
    accept.className =
      'brand-confirm-danger box-border min-h-11 rounded-lg border border-solid border-[var(--status-danger-border)] bg-[var(--status-danger-surface)] px-4 py-2 text-sm font-medium text-danger transition-colors hover:bg-hover';
    let finished = false;
    const finish = (accepted: boolean) => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener('abort', abort);
      dialog.close();
      dialog.remove();
      pending = undefined;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
      resolve(accepted);
    };
    const abort = () => finish(false);
    cancel.onclick = () => finish(false);
    accept.onclick = () => finish(true);
    dialog.oncancel = event => {
      event.preventDefault();
      finish(false);
    };
    dialog.onclick = event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (
        event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom
      )
        finish(false);
    };
    dialog.onclose = () => finish(false);
    actions.append(cancel, accept);
    dialog.append(heading, description, actions);
    document.body.append(dialog);
    signal?.addEventListener('abort', abort, { once: true });
    dialog.showModal();
    cancel.focus();
  });
}

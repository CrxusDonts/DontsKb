import './confirm-action.css';

let pending: HTMLDialogElement | undefined;

/** Native dialog supplies top-layer focus trapping; all visible content uses our design tokens. */
export function confirmAction(
  message: string,
  {
    title = '确认离开',
    confirmLabel = '放弃并离开',
    signal,
  }: {
    title?: string;
    confirmLabel?: string;
    signal?: AbortSignal | undefined;
  } = {},
): Promise<boolean> {
  if (pending || signal?.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    pending = dialog;
    dialog.className = 'brand-confirm';
    dialog.setAttribute('aria-labelledby', 'brand-confirm-title');
    dialog.setAttribute('aria-describedby', 'brand-confirm-message');
    const heading = document.createElement('h2');
    heading.id = 'brand-confirm-title';
    heading.textContent = title;
    const description = document.createElement('p');
    description.id = 'brand-confirm-message';
    description.textContent = message;
    const actions = document.createElement('div');
    actions.className = 'brand-confirm-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '继续编辑';
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.textContent = confirmLabel;
    accept.className = 'brand-confirm-danger';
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
    dialog.onclose = () => finish(false);
    actions.append(cancel, accept);
    dialog.append(heading, description, actions);
    document.body.append(dialog);
    signal?.addEventListener('abort', abort, { once: true });
    dialog.showModal();
    cancel.focus();
  });
}

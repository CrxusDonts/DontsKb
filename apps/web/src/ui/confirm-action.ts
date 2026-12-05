import { buttonVariants as buttonClassName } from '@dontskb/ui/kit/button';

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
      'brand-confirm kb-reading-sheet [--kb-elevation:var(--kb-shadow-overlay)] fixed m-auto box-border max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-kb-hero-panel p-6 font-kb-ui text-kb-ink backdrop:bg-(--kb-scrim) backdrop:backdrop-blur-(--kb-blur-scrim) w-[min(28rem,calc(100vw-2rem))]';
    dialog.setAttribute('aria-labelledby', 'brand-confirm-title');
    dialog.setAttribute('aria-describedby', 'brand-confirm-message');
    const heading = document.createElement('h2');
    heading.id = 'brand-confirm-title';
    heading.className = 'mt-0 mb-3 text-[17px] font-semibold tracking-[-0.01em]';
    heading.textContent = title;
    const description = document.createElement('p');
    description.id = 'brand-confirm-message';
    description.className = 'm-0 text-sm leading-7 text-kb-ink-2';
    description.textContent = message;
    const actions = document.createElement('div');
    actions.className =
      'brand-confirm-actions mt-6 flex flex-wrap justify-end gap-2 border-0 border-t-[0.5px] border-solid border-kb-hairline pt-4';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = buttonClassName({ variant: 'primary', className: 'min-h-11' });
    cancel.textContent = cancelLabel;
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.textContent = confirmLabel;
    accept.className = buttonClassName({ variant: 'danger', className: 'min-h-11' });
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

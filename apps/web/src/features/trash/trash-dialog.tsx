import { Button } from '@dontskb/ui/kit/button';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DialogSurface } from '../../ui/dialog';
import { containModalFocus } from '../workspace/modal-focus';
import { TrashBrowser, TrashDialogBusyContext, type TrashDialogApi, type CaptureTrashApi } from './trash-browser';

export { trashQueryKey } from './trash-browser';
export type { TrashApi } from './trash-api';
export type { TrashDialogApi } from './trash-browser';
export type CaptureTrashDialogApi = CaptureTrashApi;

export function TrashDialog({
  open,
  api,
  captureApi,
  onClose,
}: {
  open: boolean;
  api?: TrashDialogApi;
  captureApi?: CaptureTrashDialogApi;
  onClose: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const restoring = useRef(false);
  const [busy, setBusy] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    closeButton.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || restoring.current) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
      <DialogSurface
        className="document-dialog trash-dialog flex h-[min(88dvh,46rem)] w-full max-w-[1040px] flex-col overflow-hidden rounded-2xl border surface-modal p-6 text-foreground outline-none max-sm:h-[calc(100dvh-1rem)] max-sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-dialog-title"
        tabIndex={-1}
        onKeyDown={event => {
          if (restoring.current && event.key === 'Tab' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
          } else containModalFocus(event);
        }}
      >
        <div className="mb-5 flex shrink-0 items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-kb-fg-muted">可恢复内容</div>
            <h2 id="trash-dialog-title" className="m-0 mt-1 text-xl font-semibold">
              回收站
            </h2>
          </div>
          <Button
            ref={closeButton}
            variant="ghost"
            className="size-8 px-0"
            aria-label="关闭回收站"
            disabled={busy}
            onClick={onClose}
          >
            <X size={19} aria-hidden="true" />
          </Button>
        </div>
        <TrashDialogBusyContext.Provider
          value={value => {
            restoring.current = value;
            setBusy(value);
          }}
        >
          <TrashBrowser {...(api ? { api } : {})} {...(captureApi ? { captureApi } : {})} />
        </TrashDialogBusyContext.Provider>
      </DialogSurface>
    </div>
  );
}

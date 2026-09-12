import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { containModalFocus } from '../workspace/modal-focus';

interface CurrentDocumentTrashActionProps {
  title: string;
  beforeTrash: () => Promise<void>;
  trash: () => Promise<void>;
}

function message(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : '无法将页面移入回收站，请重试。';
}

export function CurrentDocumentTrashAction({ title, beforeTrash, trash }: CurrentDocumentTrashActionProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuItem = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const menuId = useId();
  const dialogTitleId = useId();
  const busyRef = useRef(false);

  useEffect(() => {
    if (!menuOpen) return;
    menuItem.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      setMenuOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [menuOpen]);

  useEffect(() => {
    if (!confirmOpen) return;
    confirmButton.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || busyRef.current) return;
      event.preventDefault();
      setConfirmOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [confirmOpen]);

  const close = () => {
    if (busyRef.current) return;
    setConfirmOpen(false);
    setError(null);
    trigger.current?.focus({ preventScroll: true });
  };

  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    dialog.current?.focus({ preventScroll: true });
    setBusy(true);
    setError(null);
    try {
      await beforeTrash();
      await trash();
      setConfirmOpen(false);
      trigger.current?.focus({ preventScroll: true });
    } catch (caught) {
      setError(message(caught));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="page-action">
      <button
        ref={trigger}
        className="icon-button"
        type="button"
        aria-label="页面操作"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        onClick={() => setMenuOpen(value => !value)}
      >
        <DotsThreeIcon aria-hidden="true" size={20} weight="bold" />
      </button>
      {!menuOpen ? null : (
        <div
          id={menuId}
          className="page-action-popover"
          role="menu"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
          }}
          onMouseDown={event => {
            if (event.button !== 0) return;
            const button = event.target instanceof Element ? event.target.closest('button') : null;
            if (!(button instanceof HTMLButtonElement) || button.disabled) return;
            event.preventDefault();
            button.focus({ preventScroll: true });
          }}
        >
          <button
            ref={menuItem}
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setConfirmOpen(true);
              setError(null);
            }}
          >
            <TrashIcon aria-hidden="true" size={16} />
            移入回收站
          </button>
        </div>
      )}
      {!confirmOpen ? null : (
        <div className="document-dialog-backdrop">
          <section
            ref={dialog}
            className="document-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            tabIndex={-1}
            onKeyDown={containModalFocus}
          >
            <div className="document-dialog-kicker">可恢复操作</div>
            <h2 id={dialogTitleId}>将页面移入回收站</h2>
            <p>“{title}”及其当前子页面会一起移入回收站。内容、历史、标签和附件都会保留。</p>
            {error === null ? null : (
              <p className="dialog-error" role="alert">
                {error}
              </p>
            )}
            <div className="document-dialog-actions">
              <button type="button" disabled={busy} onClick={close}>
                取消
              </button>
              <button
                ref={confirmButton}
                className="danger-button"
                type="button"
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? '正在移入…' : '确认移入回收站'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

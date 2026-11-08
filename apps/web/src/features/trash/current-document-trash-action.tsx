import { Ellipsis as DotsThreeIcon, Trash2 as TrashIcon } from 'lucide-react';
import { Button as KitButton } from '@dontskb/ui/kit/button';
import { Trash2 } from 'lucide-react';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { documentPageMenuItemClass, PageActionSlotContext, PageActionTrigger } from '../shell/page-action-slot';
import { Button } from '../../ui/button';
import { DialogSurface } from '../../ui/dialog';
import { MenuItem, MenuSurface } from '../../ui/menu';
import { containModalFocus } from '../workspace/modal-focus';

interface CurrentDocumentTrashActionProps {
  inline?: boolean;
  title: string;
  beforeTrash: () => Promise<void>;
  trash: () => Promise<void>;
}

function message(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : '无法将页面移入回收站，请重试。';
}

export function CurrentDocumentTrashAction({
  title,
  beforeTrash,
  trash,
  inline = false,
}: CurrentDocumentTrashActionProps) {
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
  const actionSlot = useContext(PageActionSlotContext);
  const returnFocus = () => (actionSlot ? actionSlot.returnFocus() : trigger.current?.focus({ preventScroll: true }));

  useEffect(() => {
    if (!menuOpen) return;
    menuItem.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      setMenuOpen(false);
      returnFocus();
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
      returnFocus();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [confirmOpen]);

  const close = () => {
    if (busyRef.current) return;
    setConfirmOpen(false);
    setError(null);
    returnFocus();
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
      returnFocus();
    } catch (caught) {
      setError(message(caught));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="page-action relative">
      {inline ? (
        <PageActionTrigger destructive>
          <KitButton
            ref={trigger}
            variant="ghost"
            className={`${documentPageMenuItemClass} text-kb-danger`}
            onClick={() => {
              setConfirmOpen(true);
              setError(null);
            }}
          >
            <Trash2 aria-hidden="true" />
            移入回收站
          </KitButton>
        </PageActionTrigger>
      ) : (
        <Button
          ref={trigger}
          variant="ghost"
          size="icon"
          className="icon-button size-9"
          type="button"
          aria-label="页面操作"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          onClick={() => setMenuOpen(value => !value)}
        >
          <DotsThreeIcon aria-hidden="true" size={20} />
        </Button>
      )}
      {!menuOpen ? null : (
        <MenuSurface
          id={menuId}
          className="page-action-popover absolute right-0 top-[calc(100%+0.5rem)] z-30 grid min-w-44 rounded-xl border border-solid border-subtle bg-raised p-1.5 shadow-[var(--shadow-float)] [&>button]:justify-start [&>button]:border-transparent [&>button]:bg-transparent [&>button]:text-sm"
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
          <MenuItem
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
          </MenuItem>
        </MenuSurface>
      )}
      {!confirmOpen ? null : (
        <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
          <DialogSurface
            ref={dialog}
            className="document-dialog w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-2xl border border-solid border-subtle bg-raised p-6 text-foreground shadow-[var(--shadow-overlay)] outline-none max-sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            tabIndex={-1}
            onKeyDown={containModalFocus}
          >
            <div className="document-dialog-kicker text-xs font-medium text-subtle">可恢复操作</div>
            <h2 id={dialogTitleId} className="mt-2 mb-3 text-xl font-semibold tracking-tight">
              将页面移入回收站
            </h2>
            <p className="my-3 break-words text-sm leading-7 text-muted">
              “{title}
              ”会移入回收站，内容、历史、标签和附件都会保留。直接子页面会移到工作区顶层，其后代结构保留。恢复此页面后，它也会位于顶层。已发布的博客版本需要在设置
              → 博客中单独撤回。
            </p>
            {error === null ? null : (
              <p className="dialog-error my-3 text-sm leading-6 text-danger" role="alert">
                {error}
              </p>
            )}
            <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-subtle pt-4">
              <Button type="button" disabled={busy} onClick={close}>
                取消
              </Button>
              <Button
                ref={confirmButton}
                variant="danger"
                className="danger-button"
                type="button"
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? '正在移入…' : '确认移入回收站'}
              </Button>
            </div>
          </DialogSurface>
        </div>
      )}
    </div>
  );
}

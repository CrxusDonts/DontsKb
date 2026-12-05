import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Ellipsis as DotsThreeIcon, Trash2, Trash2 as TrashIcon } from 'lucide-react';
import { useContext, useId, useRef, useState } from 'react';
import { documentPageMenuItemClass, PageActionSlotContext, PageActionTrigger } from '../shell/page-action-slot';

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
  const confirmButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const dialogTitleId = useId();
  const busyRef = useRef(false);
  const actionSlot = useContext(PageActionSlotContext);
  const returnFocus = () => (actionSlot ? actionSlot.returnFocus() : trigger.current?.focus({ preventScroll: true }));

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
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <div className="page-action relative">
        {inline ? (
          <PageActionTrigger destructive>
            <Button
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
            </Button>
          </PageActionTrigger>
        ) : (
          <TooltipProvider>
            <Tooltip content="页面操作">
              <DropdownMenuTrigger asChild>
                <IconButton
                  ref={trigger}
                  variant="ghost"
                  label="页面操作"
                  icon={<DotsThreeIcon aria-hidden="true" size={18} />}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-controls={menuOpen ? menuId : undefined}
                />
              </DropdownMenuTrigger>
            </Tooltip>
          </TooltipProvider>
        )}
        {!menuOpen ? null : (
          <DropdownMenuContent
            id={menuId}
            align="end"
            onEscapeKeyDown={event => {
              if (event.isComposing) event.preventDefault();
            }}
          >
            <DropdownMenuItem
              tone="danger"
              onSelect={() => {
                setMenuOpen(false);
                setConfirmOpen(true);
                setError(null);
              }}
            >
              <TrashIcon aria-hidden="true" size={16} />
              移入回收站
            </DropdownMenuItem>
          </DropdownMenuContent>
        )}
        <Dialog
          open={confirmOpen}
          onOpenChange={next => {
            if (!next) close();
          }}
        >
          <DialogContent
            ref={dialog}
            size="sm"
            className="document-dialog max-w-[440px] max-sm:p-5"
            showCloseButton={false}
            aria-describedby={undefined}
            onOpenAutoFocus={event => {
              event.preventDefault();
              confirmButton.current?.focus();
            }}
            onCloseAutoFocus={event => {
              event.preventDefault();
              returnFocus();
            }}
            onEscapeKeyDown={event => {
              if (event.isComposing || busyRef.current) event.preventDefault();
            }}
            onInteractOutside={event => {
              if (busyRef.current) event.preventDefault();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            tabIndex={-1}
          >
            <div className="document-dialog-kicker text-xs font-medium text-kb-fg-faint">可恢复操作</div>
            <DialogTitle id={dialogTitleId} className="mt-2 mb-3 text-xl font-semibold tracking-tight">
              将页面移入回收站
            </DialogTitle>
            <p className="my-3 break-words text-sm leading-7 text-kb-fg-muted">
              “{title}
              ”会移入回收站，内容、历史、标签和附件都会保留。直接子页面会移到工作区顶层，其后代结构保留。恢复此页面后，它也会位于顶层。已发布的博客版本需要在设置
              → 博客中单独撤回。
            </p>
            {error === null ? null : (
              <p className="dialog-error my-3 text-sm leading-6 text-kb-danger" role="alert">
                {error}
              </p>
            )}
            <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t-[0.5px] border-kb-hairline pt-4">
              <Button type="button" variant="secondary" disabled={busy} onClick={close}>
                取消
              </Button>
              <Button
                ref={confirmButton}
                variant="danger"
                className="danger-button"
                type="button"
                busy={busy}
                aria-label={busy ? '正在移入…' : undefined}
                onClick={() => void submit()}
              >
                确认移入回收站
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </DropdownMenu>
  );
}

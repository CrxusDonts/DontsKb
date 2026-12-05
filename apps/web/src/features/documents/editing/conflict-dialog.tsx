import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import type { ReactNode } from 'react';

interface ConflictDialogProps {
  busy?: boolean;
  error?: string | undefined;
  title?: string | undefined;
  message?: string | undefined;
  comparison?: ReactNode;
  onKeepCopy: () => void;
  onUseServer: () => void;
  onLater: () => void;
}

export function ConflictDialog({
  busy = false,
  error,
  title = '保存冲突',
  message = '原页面保留服务器内容。你可以将本机修改另存为新页面，或放弃这份草稿并使用服务器版本。稍后处理会保留本机草稿。',
  comparison,
  onKeepCopy,
  onUseServer,
  onLater,
}: ConflictDialogProps) {
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onLater();
      }}
    >
      <DialogContent
        size="xl"
        className="conflict-dialog flex max-h-[86dvh] flex-col gap-4 rounded-kb-hero-panel kb-reading-sheet max-md:h-dvh max-md:max-h-dvh max-md:w-screen max-md:rounded-none [&>[data-slot=dialog-close]]:hidden"
        onEscapeKeyDown={event => {
          if (busy || isImeComposing(event)) event.preventDefault();
        }}
        onPointerDownOutside={event => event.preventDefault()}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <DialogTitle className="text-xl font-semibold text-kb-ink">{title}</DialogTitle>
        <DialogDescription className="rounded-kb-tile border-[0.5px] border-kb-amber/25 bg-kb-warning-tint px-4 py-3 leading-7 text-kb-ink">
          {message}
        </DialogDescription>
        <div className="min-h-0 overflow-auto">
          {comparison}
          {error === undefined ? null : (
            <p className="my-3 text-sm leading-6 text-kb-danger" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="document-dialog-actions flex shrink-0 flex-wrap justify-end gap-2 border-t-[0.5px] border-kb-hairline pt-4 [&>button]:h-auto [&>button]:min-h-8 [&>button]:whitespace-normal [&>button]:py-2">
          <Button variant="primary" type="button" disabled={busy} onClick={onKeepCopy} autoFocus>
            将本机修改另存为新页面
          </Button>
          <Button type="button" disabled={busy} onClick={onUseServer}>
            放弃本机草稿，使用服务器版本
          </Button>
          <Button type="button" disabled={busy} onClick={onLater}>
            稍后处理
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

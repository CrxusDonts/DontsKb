import './document-review.css';
import { DialogSurface } from '../../ui/dialog';
import type { ReactNode } from 'react';
import { Button } from '../../ui/button';
import { containModalFocus } from '../workspace/modal-focus';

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
    <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
      <DialogSurface
        className="document-dialog conflict-dialog w-full max-w-[1100px] max-h-[88dvh] overflow-y-auto rounded-2xl border border-subtle bg-raised p-6 text-foreground shadow-[var(--shadow-overlay)] max-sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-dialog-title"
        onKeyDown={containModalFocus}
      >
        <div className="document-dialog-kicker text-xs font-medium text-subtle">需要选择版本</div>
        <h2 id="conflict-dialog-title" className="mt-2 mb-3 text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <p className="conflict-summary my-3 text-sm leading-7 text-muted">{message}</p>
        {comparison}
        {error === undefined ? null : (
          <p className="my-3 text-sm leading-6 text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-subtle pt-4">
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
      </DialogSurface>
    </div>
  );
}

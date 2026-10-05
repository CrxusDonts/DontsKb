import { Button } from '../../ui/button';

interface ConflictDialogProps {
  busy?: boolean;
  error?: string | undefined;
  title?: string | undefined;
  message?: string | undefined;
  onKeepCopy: () => void;
  onUseServer: () => void;
  onLater: () => void;
}

export function ConflictDialog({
  busy = false,
  error,
  title = '保存冲突',
  message = '服务器上的内容已发生变化。本地草稿会保留，DontsKb 不会自动合并结构化内容。',
  onKeepCopy,
  onUseServer,
  onLater,
}: ConflictDialogProps) {
  return (
    <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
      <section
        className="document-dialog w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-2xl border border-subtle bg-raised p-6 text-foreground shadow-[var(--shadow-overlay)] max-sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-dialog-title"
      >
        <div className="document-dialog-kicker text-xs font-medium text-subtle">需要选择版本</div>
        <h2 id="conflict-dialog-title" className="mt-2 mb-3 text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <p className="my-3 text-sm leading-7 text-muted">{message}</p>
        {error === undefined ? null : (
          <p className="my-3 text-sm leading-6 text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-subtle pt-4">
          <Button variant="primary" type="button" disabled={busy} onClick={onKeepCopy} autoFocus>
            保留为副本
          </Button>
          <Button type="button" disabled={busy} onClick={onUseServer}>
            使用服务器版本
          </Button>
          <Button type="button" disabled={busy} onClick={onLater}>
            稍后处理
          </Button>
        </div>
      </section>
    </div>
  );
}

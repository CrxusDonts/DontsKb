import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import type { ReactNode } from 'react';
import { containModalFocus } from '../workspace/modal-focus';
import type { DocumentDraft, UnsupportedDraftContentVersionError } from './editing/draft-store';
import type { SaveStatus } from './editing/save-controller';

export function resolveDocumentSaveDescription({
  hasConflict,
  status,
  hasUnprotectedChanges,
}: {
  hasConflict: boolean;
  status: SaveStatus;
  hasUnprotectedChanges: boolean;
}): string {
  if (hasConflict) return '服务器上有更新版本，请选择如何保留修改。';
  if (status === 'storage-error') return '本地草稿保存失败，修改仍在当前页面中，请重试后再离开。';
  if (status === 'offline') {
    return hasUnprotectedChanges
      ? '修改尚未完整保存，请保持页面打开并重试。'
      : '修改已保存在本机，暂未同步到服务器。请检查网络后重试。';
  }
  if (status === 'saved') return '修改已保存到服务器。';
  return '正在保存修改…';
}

export function DocumentRecoverySessionSelect({
  recoveryDrafts,
  recoveryDraft,
  fallbackTitle,
  onSelect,
}: {
  recoveryDrafts: readonly DocumentDraft[];
  recoveryDraft: DocumentDraft | null;
  fallbackTitle: string;
  onSelect: (draftRevision: string) => void;
}) {
  if (recoveryDrafts.length <= 1 || recoveryDraft === null) return null;
  return (
    <div className="mt-3 grid gap-1.5 text-xs font-medium text-kb-fg-muted">
      <label htmlFor="recovery-draft-session">待恢复的编辑会话</label>
      <Select value={recoveryDraft.draftRevision} onValueChange={onSelect}>
        <SelectTrigger id="recovery-draft-session" aria-label="待恢复的编辑会话" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {recoveryDrafts.map(draft => (
            <SelectItem key={draft.draftRevision} value={draft.draftRevision}>
              {draft.title ?? fallbackTitle} · {new Date(draft.updatedAt).toLocaleString()} ·{' '}
              {draft.sessionId?.slice(0, 8) ?? '旧草稿'}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function DocumentLocalDraftError({
  unsupportedDraftError,
  onRetryDraftRead,
  onContinueWithServer,
}: {
  unsupportedDraftError?: UnsupportedDraftContentVersionError | undefined;
  onRetryDraftRead: () => void;
  onContinueWithServer: () => void;
}) {
  return (
    <section
      className="document-local-error mt-4 grid justify-items-start gap-3 rounded-kb-tile kb-glass-panel p-4 text-kb-ink-2 [&_p]:m-0"
      role="alert"
    >
      <p>
        {unsupportedDraftError === undefined
          ? '本地草稿不可用。你可以重试读取，或明确选择继续编辑服务器版本。'
          : `这份本地草稿使用了较新的内容版本（${unsupportedDraftError.contentSchemaVersion}），当前版本无法安全打开或编辑。草稿原始数据仍保留在本机；请升级 DontsKb 后重试。`}
      </p>
      <div className="document-dialog-actions mt-4 flex flex-wrap gap-2">
        <Button type="button" onClick={onRetryDraftRead}>
          重试读取草稿
        </Button>
        {unsupportedDraftError === undefined ? (
          <Button type="button" onClick={onContinueWithServer}>
            继续编辑
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export function RecoveryDialog({
  onRestore,
  onUseServer,
  busy,
  error,
  comparison,
}: {
  comparison: ReactNode;
  onRestore: () => void;
  onUseServer: () => void;
  busy: boolean;
  error: string | undefined;
}) {
  return (
    <Dialog open>
      <DialogContent
        onEscapeKeyDown={event => event.preventDefault()}
        onPointerDownOutside={event => event.preventDefault()}
        className="document-dialog max-w-lg max-h-[88dvh] rounded-kb-hero-panel kb-reading-sheet max-sm:p-5 [&>[data-slot=dialog-close]]:hidden"
        role="dialog"
        aria-modal="true"
        onKeyDown={containModalFocus}
      >
        <div className="document-dialog-kicker text-xs font-semibold text-kb-ink-2">未确认的本地修改</div>
        <DialogTitle className="mt-2 mb-3 text-xl font-semibold tracking-tight text-kb-ink">发现本地草稿</DialogTitle>
        <DialogDescription className="my-3 text-sm leading-7 text-kb-ink-2">
          继续编辑会载入本机草稿，随后按保存状态同步；使用服务器版本会放弃这份本机草稿。
        </DialogDescription>
        {comparison}
        {error === undefined ? null : (
          <p className="my-3 text-sm leading-6 text-kb-danger" role="alert">
            {error}
          </p>
        )}
        <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t-[0.5px] border-kb-hairline pt-4">
          <Button variant="primary" type="button" disabled={busy} onClick={onRestore} autoFocus>
            继续编辑本机草稿
          </Button>
          <Button type="button" disabled={busy} onClick={onUseServer}>
            放弃本机草稿，使用服务器版本
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { Check } from 'lucide-react';
import type { SaveStatus } from '../documents/editing/save-controller';

const SAVE_STATUS_LABELS: Record<SaveStatus, string> = {
  saved: '已保存',
  dirty: '保存中…',
  saving: '保存中…',
  offline: '尚未同步',
  conflict: '冲突',
  'storage-error': '保存失败',
};

export function WorkspaceSaveIndicator({
  saveStatus,
  saveStatusDescription,
  onSaveStatusClick,
}: {
  saveStatus: SaveStatus;
  saveStatusDescription?: string | undefined;
  onSaveStatusClick?: (() => void) | undefined;
}) {
  const saveLabel = SAVE_STATUS_LABELS[saveStatus];
  return (
    <Tooltip content={saveStatusDescription ?? (saveStatus === 'saved' ? '修改已保存到服务器' : saveLabel)}>
      <span
        aria-label="保存状态"
        aria-live="polite"
        data-save-status={saveStatus}
        className="inline-flex items-center gap-1.5"
      >
        {saveStatus === 'offline' || saveStatus === 'conflict' || saveStatus === 'storage-error' ? (
          <Badge tone={saveStatus === 'storage-error' ? 'danger' : 'warning'}>
            {(saveStatus === 'conflict' || saveStatus === 'offline') && onSaveStatusClick ? (
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 text-inherit hover:underline"
                onClick={onSaveStatusClick}
              >
                {saveLabel}
              </button>
            ) : (
              saveLabel
            )}
          </Badge>
        ) : (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[12px] leading-none font-medium transition-colors',
              saveStatus === 'saved' ? 'text-kb-ink-2' : 'bg-kb-accent-soft/75 text-kb-accent-fg',
            )}
          >
            {saveStatus === 'saved' ? (
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-kb-success/85" />
            ) : saveStatus === 'saving' ? (
              <Spinner className="size-3.5 shrink-0 text-kb-amber" />
            ) : (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-kb-amber motion-safe:animate-pulse"
              />
            )}
            <span className="max-sm:sr-only">{saveLabel}</span>
          </span>
        )}
        {saveStatus === 'storage-error' && onSaveStatusClick && (
          <Button size="sm" variant="ghost" onClick={onSaveStatusClick}>
            重试
          </Button>
        )}
      </span>
    </Tooltip>
  );
}

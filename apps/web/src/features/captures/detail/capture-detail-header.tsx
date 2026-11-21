import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FilePlus2,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { CaptureCard, CaptureDetail } from '../capture-api';
import { captureKindLabels } from '../listing/capture-copy';

export function CaptureDetailHeader({
  detail,
  hostname,
  trashed,
  items,
  currentIndex,
  prevItem,
  nextItem,
  actionBusy,
  agentOpen,
  hasAgentAction,
  copiedMarkdown,
  onSelectId,
  onTogglePin,
  onToggleArchive,
  onToggleAgent,
  onRestore,
  onOpenDeleteConfirm,
  onPromoteToDocument,
  onRefreshSnapshot,
  onReEnrich,
  onCopyMarkdown,
  onTrash,
  onClose,
}: {
  detail: CaptureDetail | undefined;
  hostname: string | null;
  trashed: boolean;
  items: readonly CaptureCard[];
  currentIndex: number;
  prevItem: CaptureCard | undefined;
  nextItem: CaptureCard | undefined;
  actionBusy: boolean;
  agentOpen: boolean;
  hasAgentAction: boolean;
  copiedMarkdown: boolean;
  onSelectId?: ((id: string) => void) | undefined;
  onTogglePin: () => void;
  onToggleArchive: () => void;
  onToggleAgent: () => void;
  onRestore: () => void;
  onOpenDeleteConfirm: () => void;
  onPromoteToDocument: () => void;
  onRefreshSnapshot: () => void;
  onReEnrich: () => void;
  onCopyMarkdown: () => void;
  onTrash: () => void;
  onClose: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-kb-line px-3 sm:gap-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        {detail && (
          <span className="shrink-0 whitespace-nowrap rounded-full bg-kb-subtle px-2.5 py-0.5 text-[11.5px] font-medium text-kb-fg-muted">
            {captureKindLabels[detail.kind]}
          </span>
        )}
        {items.length > 1 && onSelectId && (
          <div className="flex shrink-0 items-center gap-0.5 text-kb-fg-muted">
            <IconButton
              size="sm"
              label="上一张卡片 (K)"
              disabled={!prevItem}
              onClick={() => prevItem && onSelectId(prevItem.id)}
              icon={<ChevronLeft size={16} aria-hidden />}
            />
            <span className="shrink-0 whitespace-nowrap px-1 text-[11.5px] tabular-nums text-kb-fg-faint">
              {currentIndex >= 0 ? `${currentIndex + 1} / ${items.length}` : ''}
            </span>
            <IconButton
              size="sm"
              label="下一张卡片 (J)"
              disabled={!nextItem}
              onClick={() => nextItem && onSelectId(nextItem.id)}
              icon={<ChevronRight size={16} aria-hidden />}
            />
          </div>
        )}
        {detail?.sourceUrl && (
          <a
            href={detail.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="hidden min-w-0 items-center gap-1 rounded-kb-control px-2 py-1 text-[12px] text-kb-fg-muted transition-colors hover:bg-kb-subtle hover:text-kb-primary sm:inline-flex"
          >
            <span className="max-w-[200px] truncate">{hostname || detail.sourceUrl}</span>
            <ExternalLink size={12} className="shrink-0" aria-hidden />
          </a>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <TooltipProvider delayDuration={300}>
          {detail && !trashed && (
            <>
              <Tooltip content={detail.pinned ? '取消星标' : '星标置顶'}>
                <Button
                  size="sm"
                  variant={detail.pinned ? 'secondary' : 'ghost'}
                  disabled={actionBusy}
                  onClick={onTogglePin}
                  className={`shrink-0 whitespace-nowrap ${detail.pinned ? 'text-kb-primary' : ''}`}
                >
                  <Star size={14} className={detail.pinned ? 'fill-current' : ''} aria-hidden />
                  <span className="hidden sm:inline">{detail.pinned ? '已星标' : '星标'}</span>
                </Button>
              </Tooltip>

              <Tooltip content={detail.archived ? '取消归档' : '归档'}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={actionBusy}
                  onClick={onToggleArchive}
                  className="shrink-0 whitespace-nowrap"
                >
                  {detail.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
                  <span className="hidden sm:inline">{detail.archived ? '取消归档' : '归档'}</span>
                </Button>
              </Tooltip>

              {hasAgentAction && (
                <Tooltip content={agentOpen ? '收起 Agent' : '问问 Agent'} shortcut="⌘J">
                  <Button
                    size="sm"
                    variant={agentOpen ? 'primary' : 'secondary'}
                    aria-label="问问 Agent"
                    aria-expanded={agentOpen}
                    aria-keyshortcuts="Meta+J Control+J"
                    onClick={onToggleAgent}
                    className="shrink-0 whitespace-nowrap"
                  >
                    <Bot size={14} aria-hidden />
                    <span aria-hidden="true" className="hidden sm:inline">
                      问问 Agent
                    </span>
                    <span aria-hidden="true" className="sm:hidden">
                      Agent
                    </span>
                    <Kbd
                      aria-hidden="true"
                      className={
                        agentOpen
                          ? 'hidden bg-kb-surface/20 text-kb-on-primary sm:inline-flex'
                          : 'hidden text-[10px] sm:inline-flex'
                      }
                    >
                      ⌘J
                    </Kbd>
                  </Button>
                </Tooltip>
              )}
            </>
          )}

          {detail && trashed && (
            <>
              <Button size="sm" variant="secondary" disabled={actionBusy} onClick={onRestore}>
                <ArchiveRestore size={14} aria-hidden />
                <span>恢复</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={actionBusy}
                onClick={onOpenDeleteConfirm}
                className="text-kb-danger hover:bg-kb-danger-tint hover:text-kb-danger"
              >
                <Trash2 size={14} aria-hidden />
                <span>永久删除</span>
              </Button>
            </>
          )}

          {detail && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" label="更多操作" icon={<MoreHorizontal size={16} aria-hidden />} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!trashed && (
                  <DropdownMenuItem disabled={actionBusy} onSelect={onPromoteToDocument}>
                    <FilePlus2 aria-hidden />
                    <span>一键转为知识库文章</span>
                  </DropdownMenuItem>
                )}
                {!trashed && detail.sourceUrl && (
                  <DropdownMenuItem disabled={actionBusy} onSelect={onRefreshSnapshot}>
                    <RefreshCw aria-hidden />
                    <span>重新抓取快照</span>
                  </DropdownMenuItem>
                )}
                {!trashed && (
                  <DropdownMenuItem disabled={actionBusy} onSelect={onReEnrich}>
                    <Sparkles aria-hidden />
                    <span>重新 AI 理解</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={onCopyMarkdown}>
                  {copiedMarkdown ? <Check aria-hidden /> : <Copy aria-hidden />}
                  <span>{copiedMarkdown ? '已复制 Markdown' : '复制 Markdown'}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {!trashed ? (
                  <DropdownMenuItem tone="danger" disabled={actionBusy} onSelect={onTrash}>
                    <Trash2 aria-hidden />
                    <span>移入回收站</span>
                  </DropdownMenuItem>
                ) : (
                  <>
                    <DropdownMenuItem disabled={actionBusy} onSelect={onRestore}>
                      <ArchiveRestore aria-hidden />
                      <span>恢复卡片</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem tone="danger" disabled={actionBusy} onSelect={onOpenDeleteConfirm}>
                      <Trash2 aria-hidden />
                      <span>永久删除</span>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Tooltip content="关闭 (Esc)">
            <IconButton size="sm" label="关闭" onClick={onClose} icon={<X size={16} aria-hidden />} />
          </Tooltip>
        </TooltipProvider>
      </div>
    </header>
  );
}

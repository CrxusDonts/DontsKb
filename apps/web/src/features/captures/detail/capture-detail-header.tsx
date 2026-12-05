import { Badge } from '@dontskb/ui/kit/badge';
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
  ArrowLeft,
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
    <header className="flex h-13 shrink-0 items-center justify-between gap-1.5 border-b-[0.5px] border-kb-hairline bg-transparent px-3 sm:gap-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <Button
          size="sm"
          variant="glass"
          aria-label="返回"
          onClick={onClose}
          className="h-8 shrink-0 gap-1 px-2.5 text-[13px] text-kb-ink md:hidden"
        >
          <ArrowLeft size={16} aria-hidden />
          <span>返回</span>
        </Button>
        {detail && (
          <Badge tone="neutral" className="hidden md:inline-flex">
            {captureKindLabels[detail.kind]}
          </Badge>
        )}
        {items.length > 1 && onSelectId && (
          <>
            <span className="kb-tabular shrink-0 whitespace-nowrap text-[12px] text-kb-ink-3 md:hidden">
              {currentIndex >= 0 ? `${currentIndex + 1}/${items.length}` : ''}
            </span>
            <div className="hidden shrink-0 items-center gap-0.5 text-kb-ink-2 md:flex">
              <IconButton
                size="sm"
                variant="glass"
                label="上一张卡片 (K)"
                disabled={!prevItem}
                onClick={() => prevItem && onSelectId(prevItem.id)}
                icon={<ChevronLeft size={16} aria-hidden />}
              />
              <span className="kb-tabular shrink-0 whitespace-nowrap px-1.5 text-[12px] text-kb-ink-3">
                {currentIndex >= 0 ? `${currentIndex + 1} / ${items.length}` : ''}
              </span>
              <IconButton
                size="sm"
                variant="glass"
                label="下一张卡片 (J)"
                disabled={!nextItem}
                onClick={() => nextItem && onSelectId(nextItem.id)}
                icon={<ChevronRight size={16} aria-hidden />}
              />
            </div>
          </>
        )}
        {detail?.kind !== 'link' && detail?.sourceUrl && (
          <a
            href={detail.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="hidden min-w-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12px] text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-amber md:inline-flex"
          >
            <span className="max-w-[200px] truncate">{hostname || detail.sourceUrl}</span>
            <ExternalLink size={12} className="shrink-0" aria-hidden />
          </a>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <TooltipProvider delayDuration={300}>
          {detail && !trashed && (
            <>
              <Tooltip content={detail.pinned ? '取消星标' : '星标置顶'}>
                <Button
                  size="sm"
                  variant={detail.pinned ? 'secondary' : 'ghost'}
                  aria-label={detail.pinned ? '已星标' : '星标'}
                  disabled={actionBusy}
                  onClick={onTogglePin}
                  className={`shrink-0 whitespace-nowrap max-md:size-8 max-md:px-0 ${detail.pinned ? 'border-kb-amber/25 bg-kb-accent-soft text-kb-amber hover:bg-kb-accent-soft/80' : ''}`}
                >
                  <Star size={14} className={detail.pinned ? 'fill-current' : ''} aria-hidden />
                  <span className="hidden md:inline">{detail.pinned ? '已星标' : '星标'}</span>
                </Button>
              </Tooltip>

              <Tooltip content={detail.archived ? '取消归档' : '归档'}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={actionBusy}
                  onClick={onToggleArchive}
                  className="hidden shrink-0 whitespace-nowrap md:inline-flex"
                >
                  {detail.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
                  <span>{detail.archived ? '取消归档' : '归档'}</span>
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
                    className="shrink-0 whitespace-nowrap max-md:px-2.5"
                  >
                    <Sparkles size={14} aria-hidden />
                    <span aria-hidden="true" className="hidden md:inline">
                      问问 Agent
                    </span>
                    <span aria-hidden="true" className="md:hidden">
                      Agent
                    </span>
                    <Kbd
                      aria-hidden="true"
                      className={
                        agentOpen
                          ? 'hidden border-kb-on-glow/20 bg-kb-on-glow/12 text-kb-on-glow md:inline-flex'
                          : 'hidden text-[10px] md:inline-flex'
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
                variant="danger"
                disabled={actionBusy}
                onClick={onOpenDeleteConfirm}
                className="hidden sm:inline-flex"
              >
                <Trash2 size={14} aria-hidden />
                <span>永久删除</span>
              </Button>
            </>
          )}

          {detail && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  variant="glass"
                  size="sm"
                  label="更多操作"
                  icon={<MoreHorizontal size={16} aria-hidden />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {items.length > 1 && onSelectId && (
                  <>
                    <DropdownMenuItem
                      disabled={!prevItem}
                      onSelect={() => prevItem && onSelectId(prevItem.id)}
                      className="md:hidden"
                    >
                      <ChevronLeft aria-hidden />
                      <span>上一张卡片</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!nextItem}
                      onSelect={() => nextItem && onSelectId(nextItem.id)}
                      className="md:hidden"
                    >
                      <ChevronRight aria-hidden />
                      <span>下一张卡片</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="md:hidden" />
                  </>
                )}
                {!trashed && (
                  <DropdownMenuItem disabled={actionBusy} onSelect={onToggleArchive} className="md:hidden">
                    {detail.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                    <span>{detail.archived ? '取消归档' : '归档'}</span>
                  </DropdownMenuItem>
                )}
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
                    <span>重新生成 AI 摘要</span>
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
            <IconButton
              variant="glass"
              size="sm"
              label="关闭"
              onClick={onClose}
              className="hidden md:inline-flex"
              icon={<X size={16} aria-hidden />}
            />
          </Tooltip>
        </TooltipProvider>
      </div>
    </header>
  );
}

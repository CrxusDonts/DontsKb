import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FilePlus2,
  Maximize2,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { CaptureCard, CaptureDetail } from '../capture-api';

export function CaptureSplitPaneHeader({
  showAgentView,
  detail,
  trashed,
  statusToneClass,
  statusText,
  itemsLength,
  currentIndex,
  prevItem,
  nextItem,
  hasSelectId,
  actionBusy,
  copiedMarkdown,
  onSelectId,
  onToggleAgent,
  onTogglePin,
  onExpandDialog,
  onPromoteToDocument,
  onRefreshSnapshot,
  onReEnrich,
  onCopyMarkdown,
  onTrash,
  onRestore,
  onRequestPermanentDelete,
  onClose,
}: {
  showAgentView: boolean;
  detail: CaptureDetail | undefined;
  trashed: boolean;
  statusToneClass: string;
  statusText: string;
  itemsLength: number;
  currentIndex: number;
  prevItem: CaptureCard | null | undefined;
  nextItem: CaptureCard | null | undefined;
  hasSelectId: boolean;
  actionBusy: boolean;
  copiedMarkdown: boolean;
  onSelectId: (id: string) => void;
  onToggleAgent?: ((detail: CaptureDetail) => void) | undefined;
  onTogglePin: () => void;
  onExpandDialog?: (() => void) | undefined;
  onPromoteToDocument: () => void;
  onRefreshSnapshot: () => void;
  onReEnrich: () => void;
  onCopyMarkdown: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onRequestPermanentDelete: () => void;
  onClose: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline bg-transparent pr-3 pl-4">
      <div className="flex min-w-0 items-center gap-2 text-[12px] text-kb-ink-2">
        {showAgentView && detail ? (
          <Button
            size="sm"
            variant="ghost"
            className="-ml-1.5 px-2 text-kb-ink"
            onClick={() => onToggleAgent?.(detail)}
          >
            <ArrowLeft size={13} aria-hidden />
            <span>返回收集详情</span>
          </Button>
        ) : (
          <>
            <span className={`size-1.5 shrink-0 rounded-full ${statusToneClass}`} aria-hidden />
            <span className="truncate">{statusText}</span>
          </>
        )}
        {!showAgentView && itemsLength > 1 && hasSelectId && (
          <div className="ml-1 flex shrink-0 items-center gap-0.5">
            <IconButton
              size="sm"
              label="上一张卡片 (K)"
              disabled={!prevItem}
              onClick={() => prevItem && onSelectId(prevItem.id)}
              icon={<ChevronLeft size={14} aria-hidden />}
            />
            <span className="kb-tabular text-[11.5px] text-kb-ink-3">
              {currentIndex >= 0 ? `${currentIndex + 1}/${itemsLength}` : ''}
            </span>
            <IconButton
              size="sm"
              label="下一张卡片 (J)"
              disabled={!nextItem}
              onClick={() => nextItem && onSelectId(nextItem.id)}
              icon={<ChevronRight size={14} aria-hidden />}
            />
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {detail && !trashed && (
          <Tooltip content={detail.pinned ? '取消星标' : '星标'}>
            <IconButton
              size="sm"
              variant={detail.pinned ? 'ghost' : 'glass'}
              label={detail.pinned ? '已星标' : '星标'}
              disabled={actionBusy}
              onClick={onTogglePin}
              className={detail.pinned ? 'bg-kb-accent-soft text-kb-amber hover:bg-kb-accent-soft/80' : ''}
              icon={<Star size={14} className={detail.pinned ? 'fill-current' : ''} aria-hidden />}
            />
          </Tooltip>
        )}

        {onExpandDialog && (
          <Tooltip content="弹窗展开阅读">
            <IconButton
              size="sm"
              variant="glass"
              label="弹窗展开阅读"
              onClick={onExpandDialog}
              icon={<Maximize2 size={14} aria-hidden />}
            />
          </Tooltip>
        )}

        {detail && (
          <DropdownMenu>
            <Tooltip content="更多操作">
              <span className="inline-flex">
                <DropdownMenuTrigger asChild>
                  <IconButton
                    size="sm"
                    variant="glass"
                    label="更多操作"
                    icon={<MoreHorizontal size={15} aria-hidden />}
                  />
                </DropdownMenuTrigger>
              </span>
            </Tooltip>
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
                  <DropdownMenuItem tone="danger" disabled={actionBusy} onSelect={onRequestPermanentDelete}>
                    <Trash2 aria-hidden />
                    <span>永久删除</span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Tooltip content="关闭 (Esc)">
          <IconButton size="sm" variant="glass" label="关闭" onClick={onClose} icon={<X size={15} aria-hidden />} />
        </Tooltip>
      </div>
    </header>
  );
}

export function CaptureSplitPaneFooter({
  detail,
  trashed,
  agentOpen,
  actionBusy,
  copiedMarkdown,
  agentHandler,
  onCopyMarkdown,
  onPromoteToDocument,
  onToggleArchive,
  onTrash,
  onRestore,
  onRequestPermanentDelete,
}: {
  detail: CaptureDetail;
  trashed: boolean;
  agentOpen: boolean;
  actionBusy: boolean;
  copiedMarkdown: boolean;
  agentHandler?: ((detail: CaptureDetail) => void) | undefined;
  onCopyMarkdown: () => void;
  onPromoteToDocument: () => void;
  onToggleArchive: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onRequestPermanentDelete: () => void;
}) {
  return (
    <footer className="flex shrink-0 items-center gap-1.5 border-t-[0.5px] border-kb-hairline bg-transparent px-4 py-3">
      {!trashed ? (
        <>
          {agentHandler && (
            <Tooltip content="用 Agent 整理" shortcut="⌘J">
              <Button
                size="sm"
                variant="primary"
                aria-label="问问 Agent"
                aria-expanded={agentOpen}
                aria-keyshortcuts="Meta+J Control+J"
                onClick={() => agentHandler(detail)}
              >
                <Sparkles size={13} aria-hidden />
                <span aria-hidden="true">整理</span>
                <Kbd aria-hidden="true" className="border-kb-on-glow/20 bg-kb-on-glow/12 text-[10px] text-kb-on-glow">
                  ⌘J
                </Kbd>
              </Button>
            </Tooltip>
          )}

          <Tooltip content={copiedMarkdown ? '已复制 Markdown' : '复制 Markdown'}>
            <IconButton
              size="sm"
              variant="glass"
              label={copiedMarkdown ? '已复制 Markdown' : '复制 Markdown'}
              onClick={onCopyMarkdown}
              icon={copiedMarkdown ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            />
          </Tooltip>

          <Tooltip content="转为正式页面">
            <IconButton
              size="sm"
              variant="glass"
              label="转为正式页面"
              disabled={actionBusy}
              onClick={onPromoteToDocument}
              icon={<FilePlus2 size={14} aria-hidden />}
            />
          </Tooltip>

          <div className="ml-auto flex items-center gap-1">
            <Tooltip content={detail.archived ? '取消归档' : '归档'}>
              <IconButton
                size="sm"
                variant="glass"
                label={detail.archived ? '取消归档' : '归档'}
                disabled={actionBusy}
                onClick={onToggleArchive}
                icon={detail.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
              />
            </Tooltip>
            <Tooltip content="移入回收站">
              <IconButton
                size="sm"
                variant="glass"
                label="移入回收站"
                disabled={actionBusy}
                onClick={onTrash}
                className="hover:text-kb-danger"
                icon={<Trash2 size={14} aria-hidden />}
              />
            </Tooltip>
          </div>
        </>
      ) : (
        <>
          <Button size="sm" variant="secondary" disabled={actionBusy} onClick={onRestore}>
            <ArchiveRestore size={14} aria-hidden />
            <span>恢复</span>
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={actionBusy}
            onClick={onRequestPermanentDelete}
            className="ml-auto"
          >
            <Trash2 size={14} aria-hidden />
            <span>永久删除</span>
          </Button>
        </>
      )}
    </footer>
  );
}

import { cn } from '@dontskb/ui/kit/cn';
import { Eye, FileText, Inbox, Paperclip, Plus } from 'lucide-react';
import {
  ConversationCompactionPopover,
  type ConversationCompactionPopoverProps,
} from '../conversation/conversation-compaction-popover';
import { Button } from '../cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../cuelark/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { AgentInternalLink } from '../navigation';
import { AgentApprovalControl, type ApprovalMode } from './agent-approval-control';
import { resolveModelSettingsHref } from './agent-draft-storage';
import { type AgentModelChoice, AgentModelControl } from './agent-model-control';

export type ComposerCompactionControl = Omit<
  ConversationCompactionPopoverProps,
  'buttonSize' | 'popoverSide' | 'hidePercentOnNarrow' | 'onPrefillCompact'
> & {
  scopeKey: string;
};

export function ComposerToolbar({
  frozenInput,
  readOnly,
  onToggleReadOnly,
  hasWorkflow,
  filesFull,
  canUpload,
  maxInputAssets,
  full,
  canSearchPages,
  canSearchCaptures,
  pickerOpen,
  canSupplement,
  sendDisabled,
  running,
  hasSendTarget,
  approvalControl,
  modelChoice,
  modelName,
  compactionControl,
  compactingLocal = false,
  onPrefillCompact,
  onSelectLocalFiles,
  onOpenPicker,
  onSupplement,
}: {
  frozenInput: boolean;
  readOnly?: boolean;
  onToggleReadOnly?: (() => void) | undefined;
  hasWorkflow: boolean;
  filesFull: boolean;
  canUpload: boolean;
  maxInputAssets: number;
  full: boolean;
  canSearchPages: boolean;
  canSearchCaptures: boolean;
  pickerOpen: boolean;
  canSupplement: boolean;
  sendDisabled: boolean;
  running: boolean;
  hasSendTarget: boolean;
  approvalControl?:
    | {
        mode: ApprovalMode;
        onChange: (next: ApprovalMode) => void | Promise<unknown>;
        busy?: boolean | undefined;
        error?: string | null | undefined;
      }
    | undefined;
  modelChoice?: AgentModelChoice | undefined;
  modelName?: string | undefined;
  compactionControl?: ComposerCompactionControl | undefined;
  compactingLocal?: boolean | undefined;
  onPrefillCompact?: (() => void) | undefined;
  onSelectLocalFiles: () => void;
  onOpenPicker: (kind: 'page' | 'capture') => void;
  onSupplement: () => void;
}) {
  const narrowCompact = running && hasSendTarget;
  return (
    <>
      <div className="flex shrink-0 items-center gap-1">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="添加附件"
                  className="size-7 shrink-0 rounded-full border-0 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
                  disabled={frozenInput}
                >
                  <Plus aria-hidden />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>添加附件</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={event => {
              if (pickerOpen) event.preventDefault();
            }}
          >
            <DropdownMenuItem disabled={hasWorkflow || filesFull || !canUpload} onSelect={onSelectLocalFiles}>
              <Paperclip aria-hidden />
              上传本地文件
              {filesFull && <small className="ml-auto text-kb-fg-muted">最多 {maxInputAssets} 个</small>}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={hasWorkflow || full || !canSearchPages} onSelect={() => onOpenPicker('page')}>
              <FileText aria-hidden />
              添加页面{full && <small className="ml-auto text-kb-fg-muted">最多 5 个</small>}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={hasWorkflow || full || !canSearchCaptures}
              onSelect={() => onOpenPicker('capture')}
            >
              <Inbox aria-hidden />
              添加收集卡片{full && <small className="ml-auto text-kb-fg-muted">最多 5 个</small>}
            </DropdownMenuItem>
            {onToggleReadOnly && (
              <DropdownMenuItem disabled={frozenInput} onSelect={onToggleReadOnly}>
                <Eye aria-hidden />
                {readOnly ? '取消本次只读' : '本次只读'}
                <small className="ml-auto pl-3 text-kb-fg-muted">仅查询和回答</small>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {readOnly && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed
            aria-label="取消本次只读"
            title="本次只读，不能修改、发布或执行命令。补充到当前任务后，该任务将保持只读。"
            disabled={frozenInput}
            onClick={onToggleReadOnly}
          >
            <Eye aria-hidden />
            只读
          </Button>
        )}
      </div>
      <div className="ml-auto flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-1">
        {canSupplement && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={readOnly ? '补充并将当前任务改为只读' : '补充到当前任务'}
            className="h-7 shrink-0 px-2"
            disabled={sendDisabled}
            onClick={onSupplement}
          >
            <span className="@min-[420px]:hidden" aria-hidden>
              {readOnly ? '改为只读' : '补充当前'}
            </span>
            <span className="hidden @min-[420px]:inline" aria-hidden>
              {readOnly ? '补充并改为只读' : '补充到当前任务'}
            </span>
          </Button>
        )}
        {approvalControl && !readOnly && (
          <AgentApprovalControl
            mode={approvalControl.mode}
            onChange={approvalControl.onChange}
            disabled={frozenInput}
            busy={approvalControl.busy}
            error={approvalControl.error}
            compact={narrowCompact}
          />
        )}
        {modelChoice ? (
          <AgentModelControl choice={modelChoice} disabled={frozenInput} align="end" compact={narrowCompact} />
        ) : (
          modelName && (
            <Tooltip>
              <TooltipTrigger asChild>
                <AgentInternalLink
                  href={resolveModelSettingsHref()}
                  aria-label="配置模型服务"
                  title="配置模型服务"
                  className={cn(
                    "relative inline-flex h-7 min-w-0 shrink max-w-36 items-center truncate rounded-full bg-transparent px-2 text-xs text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
                    narrowCompact
                      ? '@max-[420px]:max-w-[92px] @max-[360px]:max-w-[76px]'
                      : '@max-[420px]:max-w-[120px] @max-[360px]:max-w-[100px]',
                  )}
                >
                  {modelName}
                </AgentInternalLink>
              </TooltipTrigger>
              <TooltipContent>配置模型服务</TooltipContent>
            </Tooltip>
          )
        )}
        {compactionControl && (
          <ConversationCompactionPopover
            key={compactionControl.scopeKey}
            tasks={compactionControl.tasks}
            messages={compactionControl.messages}
            hasSnapshot={compactionControl.hasSnapshot}
            compacting={compactionControl.compacting || compactingLocal}
            autoCompacting={compactionControl.autoCompacting}
            contextUsage={compactionControl.contextUsage}
            sessionUsage={compactionControl.sessionUsage}
            onCompact={compactionControl.onCompact}
            onPrefillCompact={onPrefillCompact}
            buttonSize="icon-sm"
            popoverSide="top"
            hidePercentOnNarrow={narrowCompact}
          />
        )}
      </div>
    </>
  );
}

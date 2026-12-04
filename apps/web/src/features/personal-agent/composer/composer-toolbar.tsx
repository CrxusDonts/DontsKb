import { cn } from '@dontskb/ui/kit/cn';
import { FileText, Inbox, Paperclip, Plus } from 'lucide-react';
import { Button } from '../cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../cuelark/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { AgentInternalLink } from '../navigation';
import { AgentApprovalControl, type ApprovalMode } from './agent-approval-control';
import { resolveModelSettingsHref } from './agent-draft-storage';
import { type AgentModelChoice, AgentModelControl } from './agent-model-control';

export function ComposerToolbar({
  frozenInput,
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
  onSelectLocalFiles,
  onOpenPicker,
  onSupplement,
}: {
  frozenInput: boolean;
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
  onSelectLocalFiles: () => void;
  onOpenPicker: (kind: 'page' | 'capture') => void;
  onSupplement: () => void;
}) {
  return (
    <>
      <div className="flex min-w-0 items-center gap-1">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="添加附件"
                  className="size-7 rounded-full border-0 bg-kb-subtle/80 text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg"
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
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 @max-[380px]:gap-1">
        {canSupplement && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="补充到当前任务"
            disabled={sendDisabled}
            onClick={onSupplement}
          >
            <span className="@min-[420px]:hidden" aria-hidden>
              补充当前
            </span>
            <span className="hidden @min-[420px]:inline" aria-hidden>
              补充到当前任务
            </span>
          </Button>
        )}
        {approvalControl && (
          <AgentApprovalControl
            mode={approvalControl.mode}
            onChange={approvalControl.onChange}
            disabled={frozenInput}
            busy={approvalControl.busy}
            error={approvalControl.error}
            compact={running && hasSendTarget}
          />
        )}
        {modelChoice ? (
          <AgentModelControl
            choice={modelChoice}
            disabled={frozenInput}
            align="end"
            compact={running && hasSendTarget}
          />
        ) : (
          modelName && (
            <Tooltip>
              <TooltipTrigger asChild>
                <AgentInternalLink
                  href={resolveModelSettingsHref()}
                  aria-label="配置模型服务"
                  title="配置模型服务"
                  className={cn(
                    'inline-flex h-7 max-w-36 items-center truncate rounded-full bg-kb-subtle/80 px-2.5 text-xs text-kb-fg-muted no-underline transition-colors hover:bg-kb-subtle hover:text-kb-fg',
                    running && hasSendTarget && '@max-[420px]:max-w-20',
                  )}
                >
                  {modelName}
                </AgentInternalLink>
              </TooltipTrigger>
              <TooltipContent>配置模型服务</TooltipContent>
            </Tooltip>
          )
        )}
      </div>
    </>
  );
}

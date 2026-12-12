import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Ban, Check, FilePenLine, LocateFixed, X } from 'lucide-react';
import { Button } from '../cuelark/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../cuelark/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { type AgentDelegatedTask, delegatedRoleLabel } from '../messages/delegated-task-meta';
import { itemIconForFile, proposalTabLabel } from './workspace-pane-header';
import {
  selectWorkspaceOutput,
  type WorkspaceOutputItem,
  type WorkspaceSelection,
  type WorkspaceTaskData,
} from './workspace-types';

type AgentProposal = BackendComponents['schemas']['AgentProposal'];

export function WorkspacePaneContextStrip({
  compact,
  showOutputSwitcher,
  showSubagentSwitcher,
  showTaskSwitcher,
  current,
  tasks,
  docProposals,
  outputs,
  delegatedTasks,
  selection,
  activeReviewProposalId,
  showingReview,
  selectedOutput,
  selectedSubagent,
  onSelectItem,
  onOpenProposalReview,
  onSelectTask,
  onLocateTask,
}: {
  compact: boolean;
  showOutputSwitcher: boolean;
  showSubagentSwitcher: boolean;
  showTaskSwitcher: boolean;
  current: WorkspaceTaskData | null;
  tasks: WorkspaceTaskData[];
  docProposals: AgentProposal[];
  outputs: WorkspaceOutputItem[];
  delegatedTasks: AgentDelegatedTask[];
  selection: WorkspaceSelection | null;
  activeReviewProposalId: string | null;
  showingReview: boolean;
  selectedOutput: WorkspaceOutputItem | null;
  selectedSubagent: AgentDelegatedTask | null;
  onSelectItem: (selection: WorkspaceSelection) => void;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
  onSelectTask: (taskId: string) => void;
  onLocateTask?: ((taskId: string) => void) | undefined;
}) {
  return (
    <div
      data-canvas-context-strip
      className="flex min-h-9 min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b-[0.5px] border-kb-hairline bg-transparent px-4 @[480px]:flex-nowrap"
    >
      {!compact && showOutputSwitcher && (
        <div
          role="tablist"
          aria-label="产物列表"
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1"
        >
          {docProposals.map(proposal => {
            const active =
              activeReviewProposalId === proposal.id ||
              (selection?.kind === 'proposal' && selection.id === proposal.id);
            return (
              <button
                key={`proposal:${proposal.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onSelectItem({ kind: 'proposal', id: proposal.id });
                  onOpenProposalReview?.(proposal.id);
                }}
                className={cn(
                  'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 text-[11.5px] transition-colors pointer-coarse:min-h-10',
                  active
                    ? 'bg-kb-well font-semibold text-kb-ink'
                    : 'bg-transparent text-kb-ink-2 hover:bg-kb-well/60 hover:text-kb-ink',
                )}
              >
                <FilePenLine aria-hidden className={cn('size-3 shrink-0', active && 'text-kb-amber')} />
                <span className="max-w-36 truncate">{proposalTabLabel(proposal, docProposals.length)}</span>
              </button>
            );
          })}
          {outputs.map(output => {
            const Icon = itemIconForFile(output.fileName, output.contentType);
            const active = !showingReview && selectedOutput?.id === output.id;
            return (
              <button
                key={`output:${output.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectItem(selectWorkspaceOutput(output.taskId, output))}
                className={cn(
                  'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 text-[11.5px] transition-colors pointer-coarse:min-h-10',
                  active
                    ? 'bg-kb-well font-semibold text-kb-ink'
                    : 'bg-transparent text-kb-ink-2 hover:bg-kb-well/60 hover:text-kb-ink',
                )}
              >
                <Icon aria-hidden className="size-3 shrink-0" />
                <span className="max-w-36 truncate">{output.title || output.fileName}</span>
                {typeof output.version === 'number' && output.version > 1 && (
                  <span className="kb-tabular shrink-0 text-[10.5px] opacity-75">v{output.version}</span>
                )}
                {output.deliveryStatus === 'draft' && (
                  <span className="shrink-0 text-[10.5px] text-kb-warning">草稿</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {!compact && showSubagentSwitcher && current && (
        <div
          role="tablist"
          aria-label="同批子任务"
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1"
        >
          {delegatedTasks.map((item, idx) => {
            const active = selectedSubagent?.id === item.id;
            const isFailed = item.status === 'failed';
            const isRunning = item.status === 'running';
            const isDone = item.status === 'succeeded';
            const role = delegatedRoleLabel(item);
            return (
              <button
                key={`subagent:${item.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectItem({ kind: 'subagent', taskId: current.taskId, childId: item.id })}
                className={cn(
                  'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 text-[11.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber pointer-coarse:min-h-10',
                  active
                    ? isFailed
                      ? 'bg-kb-danger-tint font-semibold text-kb-danger'
                      : 'bg-kb-well font-semibold text-kb-ink'
                    : 'bg-transparent text-kb-ink-2 hover:bg-kb-well/60 hover:text-kb-ink',
                )}
              >
                <span className="kb-tabular font-mono text-[10.5px] opacity-70">{idx + 1}</span>
                <span className="max-w-28 truncate">{role}</span>
                {isRunning && (
                  <span aria-hidden className="relative inline-flex size-1.5 shrink-0 text-kb-amber">
                    <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-55 motion-reduce:hidden" />
                    <span className="relative size-1.5 rounded-full bg-current" />
                  </span>
                )}
                {isDone && <Check aria-hidden className="size-3 shrink-0 text-kb-success" />}
                {isFailed && <X aria-hidden className="size-3 shrink-0 text-kb-danger" />}
                {item.status === 'cancelled' && <Ban aria-hidden className="size-3 shrink-0 text-kb-ink-3" />}
              </button>
            );
          })}
        </div>
      )}

      {showTaskSwitcher && current ? (
        <div
          className={cn(
            'flex min-w-0 items-center gap-1 py-1',
            showOutputSwitcher || showSubagentSwitcher ? 'ml-auto shrink-0' : 'w-full',
          )}
        >
          <Select value={current.taskId} onValueChange={onSelectTask}>
            <SelectTrigger
              aria-label="切换任务"
              size="sm"
              className={cn(
                'h-6 min-w-0 gap-1 rounded-full border-0 bg-kb-well px-2.5 text-[11.5px] shadow-none [&>[data-slot=select-value]]:block [&>[data-slot=select-value]]:min-w-0 [&>[data-slot=select-value]]:truncate',
                showOutputSwitcher || showSubagentSwitcher ? 'max-w-36 @[520px]:max-w-44' : 'max-w-full flex-1',
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" className="max-w-80">
              {tasks
                .filter(task => !!task.taskId)
                .map((task, idx) => {
                  const summary = (task.goal ?? '').trim();
                  return (
                    <SelectItem key={task.taskId} value={task.taskId} title={summary}>
                      #{idx + 1} {summary.length > 44 ? `${summary.slice(0, 44)}…` : summary || '未命名任务'}
                    </SelectItem>
                  );
                })}
            </SelectContent>
          </Select>
          {onLocateTask && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="定位到对话"
                  className="size-6 [&_svg]:size-3.5"
                  onClick={() => onLocateTask(current.taskId)}
                >
                  <LocateFixed aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>定位到对话</TooltipContent>
            </Tooltip>
          )}
        </div>
      ) : (
        !compact &&
        showSubagentSwitcher &&
        onLocateTask &&
        current && (
          <Button
            size="xs"
            variant="ghost"
            aria-label="定位到对话"
            className="ml-auto shrink-0 gap-1 text-[11.5px] text-kb-fg-muted hover:text-kb-fg"
            onClick={() => onLocateTask(current.taskId)}
          >
            <LocateFixed aria-hidden className="size-3.5" />
            定位到对话
          </Button>
        )
      )}
    </div>
  );
}

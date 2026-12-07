import { cn } from '@dontskb/ui/kit/cn';
import { DisclosureBody } from '@dontskb/ui/kit/disclosure-body';
import {
  Activity,
  AlertCircle,
  Ban,
  Blocks,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePenLine,
  Layers,
  Plug,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  delegatedErrorShortLabel,
  formatDelegatedDuration,
  resolveDelegatedDisplayTitle,
  useLiveElapsedMs,
} from '../messages/delegated-task-meta';
import type {
  ConversationOverviewSummary,
  OverviewOutputsTarget,
  OverviewReviewTarget,
  OverviewSubagentEntry,
} from './overview-summary';

const DEFAULT_VISIBLE_SUBAGENTS = 6;

export function BreathingAmberDot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('relative inline-flex size-1.5 shrink-0 text-kb-amber', className)}>
      <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
      <span className="relative size-1.5 rounded-full bg-current" />
    </span>
  );
}

function OverviewSubagentRow({
  entry,
  active,
  compact,
  onSelect,
}: {
  entry: OverviewSubagentEntry;
  active: boolean;
  compact: boolean;
  onSelect: () => void;
}) {
  const { child, isTimeout } = entry;
  const running = child.status === 'running';
  const succeeded = child.status === 'succeeded';
  const failed = child.status === 'failed';
  const cancelled = child.status === 'cancelled';

  const elapsedMs = useLiveElapsedMs(running, child.startedAt, child.durationMs);
  const durationLabel = formatDelegatedDuration(elapsedMs, { live: running && Boolean(child.startedAt) });
  const displayTitle = resolveDelegatedDisplayTitle(child);

  let trailingText = '';
  if (running) {
    if (
      typeof child.iterationCount === 'number' &&
      (child.iterationCount > 0 || typeof child.maxIterations === 'number')
    ) {
      trailingText = `${child.iterationCount}${child.maxIterations ? `/${child.maxIterations}` : ''} 轮`;
    } else {
      trailingText = durationLabel || '运行中';
    }
  } else if (succeeded) {
    trailingText = durationLabel || '已完成';
  } else if (isTimeout) {
    trailingText = '超时';
  } else if (failed) {
    trailingText = delegatedErrorShortLabel(child.errorCode);
  } else if (cancelled) {
    trailingText = '已取消';
  }

  return (
    <button
      type="button"
      title={displayTitle}
      onClick={onSelect}
      className={cn(
        'flex w-full min-w-0 max-w-full cursor-pointer items-center gap-2.5 rounded-kb-ribbon border-0 text-left transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring',
        compact ? 'min-h-[48px] px-4 py-2 text-[14px]' : 'min-h-[36px] px-3 py-1.5 text-[13px]',
        active ? 'bg-kb-well font-semibold text-kb-ink' : 'bg-transparent text-kb-ink hover:bg-kb-well/65',
      )}
    >
      <span className="inline-flex size-[15px] shrink-0 items-center justify-center">
        {running && <BreathingAmberDot className="size-2" />}
        {succeeded && <CheckCircle2 aria-hidden className="size-[15px] text-kb-success" />}
        {isTimeout && <Clock aria-hidden className="size-[15px] text-kb-danger" />}
        {failed && !isTimeout && <AlertCircle aria-hidden className="size-[15px] text-kb-danger" />}
        {cancelled && <Ban aria-hidden className="size-[15px] text-kb-ink-3" />}
      </span>
      <span className="min-w-0 flex-1 truncate">{displayTitle}</span>
      <span
        className={cn(
          'kb-tabular shrink-0 text-[11px]',
          running
            ? 'font-medium text-kb-amber'
            : failed
              ? 'font-medium text-kb-danger'
              : cancelled
                ? 'text-kb-ink-3'
                : 'text-kb-ink-2',
        )}
      >
        {trailingText}
      </span>
    </button>
  );
}

export function OverviewHubContent({
  summary,
  workspaceOpen,
  compact,
  hideHeader = false,
  activeSubagent,
  skillsOpen,
  onToggleSkills,
  subagentsExpanded,
  onToggleSubagents,
  showAllSubagents,
  onShowAllSubagents,
  closeAndRun,
  onOpenReview,
  onOpenOutputsOrFiles,
  onOpenTerminal,
  onOpenTrace,
  onOpenSubagent,
  onOpenSkills,
  onOpenConnections,
  onOpenSchedules,
  onOpenSettings,
  onCloseWorkspace,
}: {
  summary: ConversationOverviewSummary;
  workspaceOpen: boolean;
  compact: boolean;
  hideHeader?: boolean | undefined;
  activeSubagent: { taskId: string; childId: string } | null;
  skillsOpen: boolean;
  onToggleSkills: () => void;
  subagentsExpanded: boolean;
  onToggleSubagents: () => void;
  showAllSubagents: boolean;
  onShowAllSubagents: () => void;
  closeAndRun: (fn: () => void) => void;
  onOpenReview: (target: OverviewReviewTarget) => void;
  onOpenOutputsOrFiles: (target: OverviewOutputsTarget) => void;
  onOpenTerminal: (taskId: string) => void;
  onOpenTrace: (taskId: string) => void;
  onOpenSubagent: (taskId: string, childId: string) => void;
  onOpenSkills: () => void;
  onOpenConnections: () => void;
  onOpenSchedules: () => void;
  onOpenSettings: () => void;
  onCloseWorkspace?: (() => void) | undefined;
}) {
  const iconSizeClass = compact ? 'size-[18px]' : 'size-4';
  const rowBaseClass = cn(
    'flex w-full min-w-0 max-w-full cursor-pointer items-center gap-2.5 rounded-kb-ribbon border-0 text-left transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring disabled:cursor-default disabled:opacity-55',
    compact ? 'min-h-[54px] px-4 py-2 text-[14.5px]' : 'min-h-[40px] px-3 py-1.5 text-[13.5px]',
  );

  const skillsHint = [
    summary.approvalMode === 'bypass' ? 'Bypass' : null,
    summary.schedulesCount > 0 ? `${summary.schedulesCount} 定时` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const visibleSubagents = showAllSubagents
    ? summary.subagents.entries
    : summary.subagents.entries.slice(0, DEFAULT_VISIBLE_SUBAGENTS);
  const hiddenSubagentCount = Math.max(0, summary.subagents.total - visibleSubagents.length);

  return (
    <div className={cn('grid min-w-0 max-w-full grid-cols-1 overflow-hidden', compact ? 'px-1 pb-3' : '')}>
      {/* Header */}
      {!hideHeader && (
        <div
          className={cn(
            'flex min-w-0 items-center justify-between gap-2',
            compact ? 'px-4 pt-2 pb-1.5' : 'px-3 pt-1.5 pb-1',
          )}
        >
          <span className="text-[13px] font-semibold text-kb-ink-2">概览</span>
          {workspaceOpen && onCloseWorkspace && (
            <button
              type="button"
              onClick={() => closeAndRun(onCloseWorkspace)}
              className="cursor-pointer rounded-full border-0 bg-transparent px-2 py-0.5 text-[12px] font-medium text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
            >
              收起工作区
            </button>
          )}
        </div>
      )}

      {/* 5 Main Rows */}
      <div className="grid min-w-0 max-w-full grid-cols-1 gap-0.5">
        {/* Row 1: 审阅与变更 */}
        <button
          type="button"
          disabled={!summary.review.target}
          onClick={() => {
            const target = summary.review.target;
            if (target) closeAndRun(() => onOpenReview(target));
          }}
          className={cn(
            rowBaseClass,
            summary.review.isCurrent
              ? 'bg-kb-accent-soft/55 text-kb-ink hover:bg-kb-accent-soft/80'
              : 'bg-transparent text-kb-ink hover:bg-kb-well/65',
          )}
        >
          <FilePenLine
            aria-hidden
            className={cn(iconSizeClass, 'shrink-0', summary.review.isCurrent ? 'text-kb-amber' : 'text-kb-ink-2')}
          />
          <span className="min-w-0 flex-1 truncate font-medium">审阅与变更</span>
          <span className="kb-tabular flex shrink-0 items-center gap-1 text-[12px]">
            <span
              className={cn(
                summary.review.isCurrent
                  ? 'font-semibold text-kb-amber'
                  : summary.review.target
                    ? 'text-kb-ink-2'
                    : 'text-kb-ink-3',
              )}
            >
              {summary.review.primaryLabel}
            </span>
            {summary.review.secondaryLabel && <span className="text-kb-ink-2">{summary.review.secondaryLabel}</span>}
          </span>
        </button>

        {/* Row 2: 产物与文件 */}
        <button
          type="button"
          disabled={!summary.outputsAndFiles.target}
          onClick={() => {
            const target = summary.outputsAndFiles.target;
            if (target) closeAndRun(() => onOpenOutputsOrFiles(target));
          }}
          className={cn(rowBaseClass, 'bg-transparent text-kb-ink hover:bg-kb-well/65')}
        >
          <Layers aria-hidden className={cn(iconSizeClass, 'shrink-0 text-kb-ink-2')} />
          <span className="min-w-0 flex-1 truncate font-medium">产物与文件</span>
          <span
            className={cn(
              'kb-tabular shrink-0 text-[12px]',
              summary.outputsAndFiles.target ? 'text-kb-ink-2' : 'text-kb-ink-3',
            )}
          >
            {summary.outputsAndFiles.trailingLabel}
          </span>
        </button>

        {/* Row 3: 终端 */}
        <button
          type="button"
          disabled={!summary.terminal.targetTaskId}
          onClick={() => {
            const taskId = summary.terminal.targetTaskId;
            if (taskId) closeAndRun(() => onOpenTerminal(taskId));
          }}
          className={cn(rowBaseClass, 'bg-transparent text-kb-ink hover:bg-kb-well/65')}
        >
          <Terminal aria-hidden className={cn(iconSizeClass, 'shrink-0 text-kb-ink-2')} />
          <span className="min-w-0 flex-1 truncate font-medium">终端</span>
          <span
            className={cn(
              'kb-tabular inline-flex shrink-0 items-center gap-1.5 text-[12px]',
              summary.terminal.runningCommandCount > 0
                ? 'font-medium text-kb-amber'
                : summary.terminal.targetTaskId
                  ? 'text-kb-ink-2'
                  : 'text-kb-ink-3',
            )}
          >
            {summary.terminal.runningCommandCount > 0 && <BreathingAmberDot />}
            <span>{summary.terminal.trailingLabel}</span>
          </span>
        </button>

        {/* Row 4: 执行轨迹 */}
        <button
          type="button"
          disabled={!summary.trace.targetTaskId}
          onClick={() => {
            const taskId = summary.trace.targetTaskId;
            if (taskId) closeAndRun(() => onOpenTrace(taskId));
          }}
          className={cn(rowBaseClass, 'bg-transparent text-kb-ink hover:bg-kb-well/65')}
        >
          <Activity aria-hidden className={cn(iconSizeClass, 'shrink-0 text-kb-ink-2')} />
          <span className="min-w-0 flex-1 truncate font-medium">执行轨迹</span>
          <span
            className={cn(
              'kb-tabular inline-flex shrink-0 items-center gap-1.5 text-[12px]',
              summary.trace.hasRunningTask
                ? 'font-medium text-kb-amber'
                : summary.trace.targetTaskId
                  ? 'text-kb-ink-2'
                  : 'text-kb-ink-3',
            )}
          >
            {summary.trace.hasRunningTask && <BreathingAmberDot />}
            <span>{summary.trace.trailingLabel}</span>
          </span>
        </button>

        {/* Row 5: 技能与连接 > (Inline DisclosureBody, zero nested popover) */}
        <div className="grid min-w-0 max-w-full grid-cols-1">
          <button
            type="button"
            aria-expanded={skillsOpen}
            onClick={onToggleSkills}
            className={cn(rowBaseClass, 'bg-transparent text-kb-ink hover:bg-kb-well/65')}
          >
            <Blocks aria-hidden className={cn(iconSizeClass, 'shrink-0 text-kb-ink-2')} />
            <span className="min-w-0 flex-1 truncate font-medium">技能与连接</span>
            {skillsHint && <span className="kb-tabular shrink-0 text-[11.5px] text-kb-ink-2">{skillsHint}</span>}
            <ChevronRight
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-kb-ink-3 transition-transform duration-(--kb-dur-fast)',
                skillsOpen && 'rotate-90',
              )}
            />
          </button>
          <DisclosureBody open={skillsOpen}>
            <div className="ms-3 grid min-w-0 max-w-full grid-cols-1 gap-0.5 border-s-[0.5px] border-kb-hairline py-1 ps-2">
              {[
                {
                  key: 'skills',
                  label: '技能管理',
                  Icon: Sparkles,
                  onClick: () => closeAndRun(onOpenSkills),
                  trailing: undefined as string | undefined,
                },
                {
                  key: 'connections',
                  label: 'MCP 连接与授权',
                  Icon: Plug,
                  onClick: () => closeAndRun(onOpenConnections),
                  trailing: undefined as string | undefined,
                },
                {
                  key: 'schedules',
                  label: '定时任务',
                  Icon: CalendarClock,
                  onClick: () => closeAndRun(onOpenSchedules),
                  trailing: summary.schedulesCount > 0 ? `${summary.schedulesCount}` : undefined,
                },
                {
                  key: 'settings',
                  label: '全部 Agent 设置',
                  Icon: SlidersHorizontal,
                  onClick: () => closeAndRun(onOpenSettings),
                  trailing: undefined as string | undefined,
                },
              ].map(({ key, label, Icon, onClick, trailing }) => (
                <button
                  key={key}
                  type="button"
                  onClick={onClick}
                  className={cn(
                    'flex w-full min-w-0 max-w-full cursor-pointer items-center gap-2.5 rounded-kb-ribbon border-0 bg-transparent text-left text-kb-ink transition-colors duration-(--kb-dur-fast) hover:bg-kb-well/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring',
                    compact ? 'min-h-[48px] px-3 py-1.5 text-[14px]' : 'min-h-[34px] px-2.5 py-1 text-[13px]',
                  )}
                >
                  <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {trailing && <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-2">{trailing}</span>}
                </button>
              ))}
            </div>
          </DisclosureBody>
        </div>
      </div>

      {/* Hairline Divider + Collapsible Subagents Directory */}
      {summary.subagents.total > 0 && (
        <div className="grid min-w-0 max-w-full grid-cols-1">
          <div aria-hidden className="my-1.5 h-[0.5px] bg-kb-hairline" />
          <button
            type="button"
            aria-expanded={subagentsExpanded}
            onClick={onToggleSubagents}
            className={cn(
              'flex w-full min-w-0 max-w-full cursor-pointer items-center justify-between gap-2 rounded-kb-ribbon border-0 bg-transparent text-left transition-colors hover:bg-kb-well/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring',
              compact ? 'min-h-11 px-4 py-1.5' : 'min-h-8 px-3 py-1',
            )}
          >
            <span className="text-[13px] font-semibold text-kb-ink">子智能体</span>
            <span className="kb-tabular inline-flex shrink-0 items-center gap-1 text-[12px] text-kb-ink-2">
              <span>{summary.subagents.total}</span>
              <ChevronDown
                aria-hidden
                className={cn(
                  'size-3.5 transition-transform duration-(--kb-dur-fast)',
                  !subagentsExpanded && '-rotate-90',
                )}
              />
            </span>
          </button>
          <DisclosureBody open={subagentsExpanded}>
            <div
              className={cn(
                'grid min-w-0 max-w-full grid-cols-1 gap-0.5 pt-0.5',
                showAllSubagents && 'max-h-[300px] overflow-x-hidden overflow-y-auto',
              )}
            >
              {visibleSubagents.map(entry => (
                <OverviewSubagentRow
                  key={`${entry.taskId}:${entry.child.id}`}
                  entry={entry}
                  compact={compact}
                  active={
                    Boolean(activeSubagent) &&
                    activeSubagent?.taskId === entry.taskId &&
                    activeSubagent?.childId === entry.child.id
                  }
                  onSelect={() => closeAndRun(() => onOpenSubagent(entry.taskId, entry.child.id))}
                />
              ))}
              {hiddenSubagentCount > 0 && (
                <button
                  type="button"
                  onClick={onShowAllSubagents}
                  className={cn(
                    'w-full min-w-0 cursor-pointer rounded-kb-ribbon border-0 bg-transparent text-center text-[12px] font-medium text-kb-ink-2 transition-colors hover:bg-kb-well/65 hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring',
                    compact ? 'min-h-11 px-4 py-2' : 'min-h-8 px-3 py-1.5',
                  )}
                >
                  展开其余 {hiddenSubagentCount} 个子智能体
                </button>
              )}
            </div>
          </DisclosureBody>
        </div>
      )}
    </div>
  );
}

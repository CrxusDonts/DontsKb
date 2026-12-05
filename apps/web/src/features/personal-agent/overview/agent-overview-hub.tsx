import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '../cuelark/popover';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../cuelark/sheet';
import { BreathingAmberDot, OverviewHubContent } from './overview-hub-content';
import type { ConversationOverviewSummary, OverviewOutputsTarget, OverviewReviewTarget } from './overview-summary';

export interface AgentOverviewHubProps {
  summary: ConversationOverviewSummary;
  workspaceOpen: boolean;
  compact?: boolean | undefined;
  companion?: boolean | undefined;
  activeSubagent?: { taskId: string; childId: string } | null | undefined;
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
}

export function AgentOverviewHub({
  summary,
  workspaceOpen,
  compact = false,
  companion = false,
  activeSubagent = null,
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
}: AgentOverviewHubProps) {
  const [open, setOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [subagentsExpanded, setSubagentsExpanded] = useState(true);
  const [showAllSubagents, setShowAllSubagents] = useState(false);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setSkillsOpen(false);
    }
  };

  const hasAttention = summary.pendingTotal > 0 || summary.runningCount > 0;
  const overviewState: 'idle-empty' | 'idle' | 'attention' | 'active' = !summary.hasTasks
    ? open || workspaceOpen
      ? 'active'
      : 'idle-empty'
    : hasAttention
      ? 'attention'
      : open || workspaceOpen
        ? 'active'
        : 'idle';

  const triggerAriaLabel =
    summary.pendingTotal > 0
      ? `概览，${summary.pendingTotal} 项待确认`
      : summary.runningCount > 0
        ? `概览，${summary.runningCount} 运行中`
        : '概览';

  const closeAndRun = (fn: () => void) => {
    handleOpenChange(false);
    fn();
  };

  const triggerButton = (
    <button
      type="button"
      data-slot="agent-overview-trigger"
      data-overview-state={overviewState}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={triggerAriaLabel}
      className={cn(
        'relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full text-xs transition-all duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring',
        compact ? 'min-h-11 px-3.5' : companion ? 'h-7 px-2.5' : 'h-8 px-3',
        open
          ? 'kb-glass-chrome font-semibold text-kb-ink ring-1 ring-kb-amber/30'
          : summary.pendingTotal > 0
            ? 'kb-glass-chrome font-semibold text-kb-ink ring-1 ring-kb-amber/35'
            : workspaceOpen
              ? 'bg-kb-well font-semibold text-kb-ink hover:bg-kb-well/80'
              : overviewState === 'idle-empty'
                ? 'kb-glass-chrome text-kb-ink-2 hover:text-kb-ink'
                : 'kb-glass-chrome text-kb-ink hover:bg-kb-well/60',
      )}
    >
      {summary.pendingTotal > 0 ? (
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-kb-amber" />
      ) : summary.runningCount > 0 ? (
        <BreathingAmberDot />
      ) : (
        <LayoutGrid
          aria-hidden
          className={cn('size-3.5 shrink-0', open || workspaceOpen ? 'text-kb-amber' : 'text-kb-ink-2')}
        />
      )}
      <span className={cn('kb-tabular whitespace-nowrap', companion && '@max-[300px]:sr-only')}>
        {summary.pendingTotal > 0
          ? `概览 · ${summary.pendingTotal}`
          : summary.runningCount > 0 && !compact && !companion
            ? `概览 · ${summary.runningCount} 运行中`
            : '概览'}
      </span>
      <ChevronDown
        aria-hidden
        className={cn(
          'size-3 shrink-0 text-kb-ink-2 transition-transform duration-(--kb-dur-fast)',
          open && 'rotate-180',
          companion && '@max-[300px]:hidden',
        )}
      />
    </button>
  );

  const hubContent = (
    <OverviewHubContent
      summary={summary}
      workspaceOpen={workspaceOpen}
      compact={compact}
      activeSubagent={activeSubagent}
      skillsOpen={skillsOpen}
      onToggleSkills={() => setSkillsOpen(value => !value)}
      subagentsExpanded={subagentsExpanded}
      onToggleSubagents={() => setSubagentsExpanded(value => !value)}
      showAllSubagents={showAllSubagents}
      onShowAllSubagents={() => setShowAllSubagents(true)}
      closeAndRun={closeAndRun}
      onOpenReview={onOpenReview}
      onOpenOutputsOrFiles={onOpenOutputsOrFiles}
      onOpenTerminal={onOpenTerminal}
      onOpenTrace={onOpenTrace}
      onOpenSubagent={onOpenSubagent}
      onOpenSkills={onOpenSkills}
      onOpenConnections={onOpenConnections}
      onOpenSchedules={onOpenSchedules}
      onOpenSettings={onOpenSettings}
      onCloseWorkspace={onCloseWorkspace}
    />
  );

  if (compact) {
    return (
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetTrigger asChild>{triggerButton}</SheetTrigger>
        <SheetContent
          side="bottom"
          showClose={false}
          aria-describedby={undefined}
          onEscapeKeyDown={event => {
            if (isImeComposing(event)) event.preventDefault();
          }}
          className="cuelark-agent max-h-[78dvh] gap-0 overflow-hidden rounded-t-kb-hero-panel border-t-[0.5px] border-kb-hairline px-0 pt-3 pb-[env(safe-area-inset-bottom)]"
        >
          <SheetTitle className="sr-only">概览</SheetTitle>
          <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
            {hubContent}
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label="概览"
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        className={cn(
          'kb-glass-chrome rounded-kb-panel p-2 shadow-kb-overlay max-h-[min(78dvh,640px)] overflow-x-hidden overflow-y-auto overscroll-contain',
          companion ? 'w-[min(300px,calc(100vw-24px))]' : 'w-[320px] max-w-[calc(100vw-24px)]',
        )}
      >
        {hubContent}
      </PopoverContent>
    </Popover>
  );
}

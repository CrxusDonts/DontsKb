import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Code2,
  File,
  FileCode2,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  GitFork,
  Globe,
  Image as ImageIcon,
  Layers,
  Terminal,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { Badge } from '../cuelark/badge';
import { Button } from '../cuelark/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../cuelark/dropdown-menu';
import {
  type AgentDelegatedTask,
  delegatedRoleLabel,
  resolveDelegatedDisplayTitle,
} from '../messages/delegated-task-meta';
import type { PersonalTask } from '../runtime/task-stream';
import { detectPreviewKind } from './previewers/file-loader';
import {
  selectWorkspaceOutput,
  type WorkspaceFileEntry,
  type WorkspaceMaterialItem,
  type WorkspaceOutputItem,
  type WorkspaceOutputSelection,
  type WorkspaceSelection,
  type WorkspaceTab,
} from './workspace-types';

type AgentProposal = BackendComponents['schemas']['AgentProposal'];

export const sandboxPillLabels: Record<string, string> = {
  creating: '启动沙箱中',
  running: '沙箱运行中',
  idle: '沙箱热保持',
  closing: '释放中',
  failed: '沙箱失败',
  unknown: '状态待核实',
};

const proposalStatusLabels: Record<string, string> = {
  pending: '待确认',
  applied: '已应用',
  rejected: '已拒绝',
  expired: '已过期',
  conflicted: '冲突',
  executing: '执行中',
  unknown: '待核实',
  cancelled: '已取消',
};

export function proposalTabLabel(proposal: AgentProposal, count: number) {
  const title = proposal.summary || '文章提案';
  return count > 1 ? `${proposalStatusLabels[proposal.status] ?? proposal.status} · ${title}` : title;
}

export function itemIconForFile(fileName: string, contentType?: string | null) {
  const kind = detectPreviewKind(fileName, contentType);
  if (kind === 'html') return Globe;
  if (kind === 'image' || kind === 'svg') return ImageIcon;
  if (kind === 'csv') return FileSpreadsheet;
  if (kind === 'markdown') return FileText;
  if (kind === 'code') return FileCode2;
  return Code2;
}

export interface WorkspaceTabMeta {
  value: WorkspaceTab;
  shortLabel: string;
  countSuffix?: string | undefined;
  label: string;
  running?: boolean | undefined;
}

export function deriveWorkspaceVisibleTabs({
  outputCount,
  outputsLength,
  docProposalsLength,
  showingReview,
  selectionKind,
  fileItemCount,
  delegatedCount,
  hasRunningDelegated,
  commandCount,
  activeTab,
  sandboxStatus,
  rawTask,
  rawTaskToolCount,
  running,
}: {
  outputCount: number;
  outputsLength: number;
  docProposalsLength: number;
  showingReview: boolean;
  selectionKind: WorkspaceSelection['kind'] | undefined;
  fileItemCount: number;
  delegatedCount: number;
  hasRunningDelegated: boolean;
  commandCount: number;
  activeTab: WorkspaceTab;
  sandboxStatus: string | undefined;
  rawTask: PersonalTask | null;
  rawTaskToolCount: number;
  running: boolean;
}): WorkspaceTabMeta[] {
  const list: WorkspaceTabMeta[] = [];
  const hasOutputsSection = outputCount > 0 || showingReview || selectionKind === 'output';
  const hasFilesSection = fileItemCount > 0 || activeTab === 'files';
  const hasSubagentsSection = delegatedCount > 0 || activeTab === 'subagents' || selectionKind === 'subagent';
  const hasTraceSection =
    activeTab === 'trace' ||
    (rawTask !== null &&
      (rawTaskToolCount > 0 || delegatedCount > 0 || (rawTask.modelRequests ?? 0) > 0 || rawTask.materials.length > 0));
  const hasTerminalSection =
    commandCount > 0 ||
    activeTab === 'terminal' ||
    (sandboxStatus !== undefined && sandboxStatus !== 'not_started' && !hasOutputsSection && !hasFilesSection);

  if (hasOutputsSection || (!hasFilesSection && !hasSubagentsSection && !hasTraceSection && !hasTerminalSection)) {
    const shortLabel = outputsLength === 0 && docProposalsLength > 0 ? '审阅' : '产物';
    const count = outputsLength === 0 && docProposalsLength > 0 ? docProposalsLength : outputCount;
    const countSuffix = count > 0 ? ` (${count})` : undefined;
    list.push({ value: 'outputs', shortLabel, countSuffix, label: `${shortLabel}${countSuffix ?? ''}` });
  }
  if (hasFilesSection) {
    const countSuffix = fileItemCount > 0 ? ` (${fileItemCount})` : undefined;
    list.push({ value: 'files', shortLabel: '文件', countSuffix, label: `文件${countSuffix ?? ''}` });
  }
  if (hasSubagentsSection) {
    const countSuffix = delegatedCount > 0 ? ` (${delegatedCount})` : undefined;
    list.push({
      value: 'subagents',
      shortLabel: '子任务',
      countSuffix,
      label: `子任务${countSuffix ?? ''}`,
      running: hasRunningDelegated,
    });
  }
  if (hasTraceSection) {
    list.push({ value: 'trace', shortLabel: '执行过程', label: '执行过程', running });
  }
  if (hasTerminalSection) {
    const countSuffix = commandCount > 0 ? ` (${commandCount})` : undefined;
    list.push({ value: 'terminal', shortLabel: '终端', countSuffix, label: `终端${countSuffix ?? ''}` });
  }
  return list;
}

export function WorkspacePaneTitle({
  compact,
  showingReview,
  effectiveTab,
  activeProposal,
  selectedOutput,
  missingOutput,
  docProposalsLength,
  selectedMaterial,
  selectedFile,
  selectedSubagent,
  running,
}: {
  compact: boolean;
  showingReview: boolean;
  effectiveTab: WorkspaceTab;
  activeProposal: AgentProposal | null;
  selectedOutput: WorkspaceOutputItem | null;
  missingOutput: WorkspaceOutputSelection | undefined;
  docProposalsLength: number;
  selectedMaterial: WorkspaceMaterialItem | null;
  selectedFile: WorkspaceFileEntry | null;
  selectedSubagent: AgentDelegatedTask | null;
  running: boolean;
}) {
  const HeaderIcon = showingReview
    ? FilePenLine
    : effectiveTab === 'outputs'
      ? selectedOutput
        ? itemIconForFile(selectedOutput.fileName, selectedOutput.contentType)
        : Layers
      : effectiveTab === 'files'
        ? selectedFile
          ? itemIconForFile(selectedFile.fileName, selectedFile.contentType)
          : File
        : effectiveTab === 'subagents'
          ? selectedSubagent?.status === 'failed'
            ? AlertCircle
            : selectedSubagent?.status === 'succeeded'
              ? CheckCircle2
              : GitFork
          : effectiveTab === 'trace'
            ? Activity
            : Terminal;

  const headerTitle = showingReview
    ? activeProposal?.summary || '变更审阅'
    : effectiveTab === 'outputs'
      ? selectedOutput?.title ||
        selectedOutput?.fileName ||
        (!missingOutput && docProposalsLength > 0 ? '变更审阅' : '产物预览')
      : effectiveTab === 'files'
        ? selectedMaterial?.title || selectedFile?.fileName || '文件'
        : effectiveTab === 'subagents'
          ? selectedSubagent
            ? resolveDelegatedDisplayTitle(selectedSubagent)
            : '子任务'
          : effectiveTab === 'trace'
            ? '执行过程'
            : '终端输出';

  const headerTitleTooltip = showingReview
    ? headerTitle
    : effectiveTab === 'outputs'
      ? selectedOutput?.workspacePath || headerTitle
      : effectiveTab === 'files'
        ? selectedFile?.path || headerTitle
        : headerTitle;

  const headerSize =
    !showingReview && effectiveTab === 'outputs' && selectedOutput
      ? formatAssetSize(selectedOutput.size)
      : !showingReview && effectiveTab === 'files' && selectedFile
        ? formatAssetSize(selectedFile.size)
        : null;

  return (
    <div className={cn('flex min-w-[100px] flex-1 items-center gap-1.5', compact && 'min-w-0')}>
      <HeaderIcon
        aria-hidden
        className={cn(
          'size-3.5 shrink-0',
          showingReview
            ? 'text-kb-amber'
            : effectiveTab === 'subagents' && selectedSubagent?.status === 'failed'
              ? 'text-kb-danger'
              : effectiveTab === 'subagents' && selectedSubagent?.status === 'succeeded'
                ? 'text-kb-success'
                : 'text-kb-ink-2',
        )}
      />
      <span
        className="min-w-0 truncate text-[13.5px] font-semibold tracking-[-0.005em] text-kb-ink"
        title={headerTitleTooltip}
      >
        {headerTitle}
      </span>
      {!showingReview && effectiveTab === 'subagents' && selectedSubagent?.status === 'running' && (
        <Badge size="sm" variant="success" className="shrink-0">
          执行中
        </Badge>
      )}
      {!showingReview &&
        effectiveTab === 'outputs' &&
        selectedOutput &&
        typeof selectedOutput.version === 'number' &&
        selectedOutput.version >= 1 && (
          <span className="kb-tabular inline-flex h-5 shrink-0 items-center rounded-full bg-kb-well px-2 text-[11px] font-medium text-kb-ink-2">
            v{selectedOutput.version}
          </span>
        )}
      {!showingReview && effectiveTab === 'outputs' && selectedOutput?.deliveryStatus === 'draft' && (
        <Badge className="h-5 shrink-0 px-1.5 text-[11px]" variant="warning">
          草稿
        </Badge>
      )}
      {showingReview && activeProposal && (
        <Badge
          className="h-5 shrink-0 px-1.5 text-[11px]"
          variant={
            activeProposal.status === 'pending'
              ? 'warning'
              : activeProposal.status === 'applied'
                ? 'success'
                : 'neutral'
          }
        >
          {proposalStatusLabels[activeProposal.status] ?? activeProposal.status}
        </Badge>
      )}
      {headerSize && (
        <span className="hidden shrink-0 text-[11.5px] tabular-nums text-kb-fg-faint @[600px]:inline">
          {headerSize}
        </span>
      )}
      {running && effectiveTab !== 'subagents' && (
        <span
          role="status"
          aria-label="执行中"
          className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-kb-amber"
        >
          <Spinner />
          <span className="hidden @[600px]:inline">执行中</span>
        </span>
      )}
    </div>
  );
}

export function WorkspacePaneCompactBar({
  modeToggle,
  showOutputSwitcher,
  showSubagentSwitcher,
  showTabsRow,
  currentTaskId,
  delegatedTasks,
  selectedSubagentIndex,
  docProposals,
  outputs,
  visibleTabs,
  onTabChange,
  onSelectItem,
  onOpenProposalReview,
}: {
  modeToggle: ReactNode;
  showOutputSwitcher: boolean;
  showSubagentSwitcher: boolean;
  showTabsRow: boolean;
  currentTaskId: string | undefined;
  delegatedTasks: AgentDelegatedTask[];
  selectedSubagentIndex: number;
  docProposals: AgentProposal[];
  outputs: WorkspaceOutputItem[];
  visibleTabs: WorkspaceTabMeta[];
  onTabChange: (tab: WorkspaceTab) => void;
  onSelectItem: (selection: WorkspaceSelection) => void;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
}) {
  const otherCompactTabs = visibleTabs.filter(tab => tab.value !== 'outputs' && tab.value !== 'subagents');
  const hasCompactProposals = docProposals.length > 0;
  const hasCompactOutputs = outputs.length > 0;
  const hasCompactSubagents = Boolean(currentTaskId && delegatedTasks.length > 0);
  const hasCompactOtherTabs = otherCompactTabs.length > 0;

  return (
    <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline px-3">
      {modeToggle}
      {showSubagentSwitcher && delegatedTasks.length > 1 && currentTaskId && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" className="min-h-11 font-mono text-xs tabular-nums">
              {selectedSubagentIndex + 1} / {delegatedTasks.length}
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-h-[65dvh] max-w-[90vw] overflow-y-auto [&_[role=menuitem]]:min-h-11"
          >
            {delegatedTasks.map((item, idx) => (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => {
                  onTabChange('subagents');
                  onSelectItem({ kind: 'subagent', taskId: currentTaskId, childId: item.id });
                }}
              >
                <span className="font-mono text-xs tabular-nums text-kb-fg-faint">{idx + 1}.</span>
                <span className="truncate">{delegatedRoleLabel(item)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {(showOutputSwitcher || showSubagentSwitcher || showTabsRow) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" className="ml-auto min-h-11">
              浏览文件与视图
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-[65dvh] max-w-[90vw] overflow-y-auto [&_[role=menuitem]]:min-h-11"
          >
            {hasCompactProposals && (
              <>
                <DropdownMenuLabel>文章提案</DropdownMenuLabel>
                {docProposals.map(proposal => (
                  <DropdownMenuItem key={proposal.id} onSelect={() => onOpenProposalReview?.(proposal.id)}>
                    <FilePenLine aria-hidden />
                    {proposalTabLabel(proposal, docProposals.length)}
                  </DropdownMenuItem>
                ))}
              </>
            )}
            {hasCompactOutputs && (
              <>
                {hasCompactProposals && <DropdownMenuSeparator />}
                <DropdownMenuLabel>产物</DropdownMenuLabel>
                {outputs.map(output => (
                  <DropdownMenuItem
                    key={output.id}
                    onSelect={() => {
                      onTabChange('outputs');
                      onSelectItem(selectWorkspaceOutput(output.taskId, output));
                    }}
                  >
                    <File aria-hidden />
                    {output.title || output.fileName} {output.version ? `v${output.version}` : ''}
                  </DropdownMenuItem>
                ))}
              </>
            )}
            {hasCompactSubagents && currentTaskId && (
              <>
                {(hasCompactProposals || hasCompactOutputs) && <DropdownMenuSeparator />}
                <DropdownMenuLabel>子任务</DropdownMenuLabel>
                {delegatedTasks.map((item, idx) => (
                  <DropdownMenuItem
                    key={`subagent-menu:${item.id}`}
                    onSelect={() => {
                      onTabChange('subagents');
                      onSelectItem({ kind: 'subagent', taskId: currentTaskId, childId: item.id });
                    }}
                  >
                    <GitFork aria-hidden />
                    {idx + 1} · {delegatedRoleLabel(item)}
                  </DropdownMenuItem>
                ))}
              </>
            )}
            {hasCompactOtherTabs && (
              <>
                {(hasCompactProposals || hasCompactOutputs || hasCompactSubagents) && <DropdownMenuSeparator />}
                <DropdownMenuLabel>工作区视图</DropdownMenuLabel>
                {otherCompactTabs.map(tab => (
                  <DropdownMenuItem key={tab.value} onSelect={() => onTabChange(tab.value)}>
                    {tab.value === 'files' ? (
                      <File aria-hidden />
                    ) : tab.value === 'trace' ? (
                      <Activity aria-hidden />
                    ) : (
                      <Terminal aria-hidden />
                    )}
                    {tab.label}
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

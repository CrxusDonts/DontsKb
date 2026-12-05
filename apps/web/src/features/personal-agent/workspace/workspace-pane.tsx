import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import {
  Activity,
  AlertCircle,
  Ban,
  Check,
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
  LocateFixed,
  Terminal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { InlineNotice } from '../../../ui/inline-notice';
import { Artifact } from '../cuelark/artifact';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../cuelark/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../cuelark/tabs';
import { ToggleGroup, ToggleGroupItem } from '../cuelark/toggle-group';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../cuelark/tooltip';
import {
  type AgentDelegatedTaskMaterial,
  delegatedRoleLabel,
  resolveDelegatedDisplayTitle,
} from '../messages/delegated-task-meta';
import type { ExecutionApi } from '../messages/execution-item';
import type { PersonalAgentApi } from '../personal-agent-api';
import { FilesTab, matchWorkspaceFile, TerminalTab } from './files-terminal-tab';
import { OutputActionBar } from './output-action-bar';
import { OutputsTab } from './outputs-tab';
import { detectPreviewKind, supportsPreviewSourceToggle } from './previewers/file-loader';
import type { PreviewLoadedPayload } from './previewers/preview-router';
import { SubagentsTab } from './subagents-tab';
import { TraceTab } from './trace-tab';
import type {
  ArtifactViewMode,
  WorkspaceMaterialItem,
  WorkspaceOutputItem,
  WorkspaceSelection,
  WorkspaceTab,
  WorkspaceTaskData,
} from './workspace-types';
import { matchesWorkspaceOutput, selectWorkspaceOutput } from './workspace-types';

const sandboxPillLabels: Record<string, string> = {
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
  cancelled: '已拒绝',
};

function itemIconForFile(fileName: string, contentType?: string | null) {
  const kind = detectPreviewKind(fileName, contentType);
  if (kind === 'html') return Globe;
  if (kind === 'image' || kind === 'svg') return ImageIcon;
  if (kind === 'csv') return FileSpreadsheet;
  if (kind === 'markdown') return FileText;
  if (kind === 'code') return FileCode2;
  return Code2;
}

export interface WorkspacePaneProps {
  compact?: boolean;
  tasks: WorkspaceTaskData[];
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onLocateTask?: ((taskId: string) => void) | undefined;
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  selection: WorkspaceSelection | null;
  onSelectItem: (selection: WorkspaceSelection) => void;
  activeReviewProposalId: string | null;
  reviewPortalRef: (node: HTMLDivElement | null) => void;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
  onClose: () => void;
  loadingWorkspace?: boolean | undefined;
  retryWorkspace?: (() => void) | undefined;
  internetEnabled?: boolean | undefined;
  approvalMode?: 'default' | 'bypass' | undefined;
  approvalScope?: string | undefined;
  executionApi?: ExecutionApi | undefined;
  onOpenWorkspaceFile?: ((taskId: string, filePath: string) => void) | undefined;
  readMaterial?: PersonalAgentApi['material'] | undefined;
  readDelegatedTaskDetail?: PersonalAgentApi['delegatedTaskDetail'] | undefined;
  onCancelDelegatedTask?: ((taskId: string, childId: string) => Promise<unknown>) | undefined;
  onPrefillDelegatedPrompt?: ((prompt: string, mode: 'retry' | 'adjust' | 'followup') => void) | undefined;
  onArticleAction?: ((mode: 'create' | 'insert', output: WorkspaceOutputItem) => void) | undefined;
  onModifyOutput?: ((output: WorkspaceOutputItem, rework?: boolean) => void) | undefined;
}

export function WorkspacePane({
  compact = false,
  tasks,
  selectedTaskId,
  onSelectTask,
  onLocateTask,
  activeTab,
  onTabChange,
  selection,
  onSelectItem,
  activeReviewProposalId,
  reviewPortalRef,
  onOpenProposalReview,
  onClose,
  loadingWorkspace,
  retryWorkspace,
  internetEnabled,
  approvalMode = 'default',
  approvalScope,
  executionApi,
  onOpenWorkspaceFile,
  readMaterial,
  readDelegatedTaskDetail,
  onCancelDelegatedTask,
  onPrefillDelegatedPrompt,
  onArticleAction,
  onModifyOutput,
}: WorkspacePaneProps) {
  const [viewModes, setViewModes] = useState<Record<string, ArtifactViewMode>>({});
  const [loadedOutput, setLoadedOutput] = useState<{ assetId: string; payload: PreviewLoadedPayload | null }>({
    assetId: '',
    payload: null,
  });
  const [loadedFile, setLoadedFile] = useState<{ key: string; payload: PreviewLoadedPayload | null }>({
    key: '',
    payload: null,
  });
  const [extraMaterialsByTask, setExtraMaterialsByTask] = useState<Record<string, WorkspaceMaterialItem[]>>({});
  const [rememberedFileSelections, setRememberedFileSelections] = useState<
    Record<string, Extract<WorkspaceSelection, { kind: 'file' | 'material' }>>
  >({});
  const [rememberedSubagents, setRememberedSubagents] = useState<Record<string, string>>({});

  const current =
    (selectedTaskId ? tasks.find(task => task.taskId === selectedTaskId) : undefined) ??
    (selection?.kind === 'output' ? null : (tasks.at(-1) ?? null));

  const outputs = current?.outputs ?? [];
  const docProposals = useMemo(
    () => (current?.proposals ?? []).filter(item => item.kind === 'document_edit' || item.kind === 'document_create'),
    [current?.proposals],
  );
  const files = current?.files ?? [];
  const materials = useMemo(() => {
    const base = current?.materials ?? [];
    const extras = current?.taskId ? (extraMaterialsByTask[current.taskId] ?? []) : [];
    if (!extras.length) return base;
    const seen = new Set(base.map(item => item.id));
    return [...base, ...extras.filter(item => !seen.has(item.id))];
  }, [current?.materials, current?.taskId, extraMaterialsByTask]);
  const commands = current?.commands ?? [];
  const delegatedTasks = current?.delegatedTasks ?? [];

  const outputCount = outputs.length + docProposals.length;
  const fileItemCount = files.length + materials.length;
  const commandCount = commands.length;
  const delegatedCount = delegatedTasks.length;
  const hasRunningDelegated = delegatedTasks.some(item => item.status === 'running');
  const workspaceFileCount = files.length;
  const sourceFileCount = files.filter(file => file.role === 'source').length;
  const running = current?.status === 'running' || current?.status === 'stopping';
  const sandboxStatus = current?.sandbox?.status;
  const sandboxLabel = sandboxStatus ? sandboxPillLabels[sandboxStatus] : undefined;
  const networkAllowed = current?.sandbox?.allowInternet ?? internetEnabled;

  const showingReview = !!activeReviewProposalId;

  const rawTask = current?.rawTask ?? null;
  const rawTaskToolCount = rawTask ? (rawTask.executionUsage?.toolAttempts ?? rawTask.toolCalls ?? 0) : 0;

  const visibleTabs = useMemo(() => {
    const list: {
      value: WorkspaceTab;
      shortLabel: string;
      countSuffix?: string | undefined;
      label: string;
      running?: boolean | undefined;
    }[] = [];
    const hasOutputsSection = outputCount > 0 || showingReview || selection?.kind === 'output';
    const hasFilesSection = fileItemCount > 0 || activeTab === 'files';
    const hasSubagentsSection = delegatedCount > 0 || activeTab === 'subagents' || selection?.kind === 'subagent';
    const hasTraceSection =
      activeTab === 'trace' ||
      (rawTask !== null &&
        (rawTaskToolCount > 0 ||
          delegatedCount > 0 ||
          (rawTask.modelRequests ?? 0) > 0 ||
          rawTask.materials.length > 0));
    const hasTerminalSection =
      commandCount > 0 ||
      activeTab === 'terminal' ||
      (sandboxStatus !== undefined && sandboxStatus !== 'not_started' && !hasOutputsSection && !hasFilesSection);

    if (hasOutputsSection || (!hasFilesSection && !hasSubagentsSection && !hasTraceSection && !hasTerminalSection)) {
      const shortLabel = outputs.length === 0 && docProposals.length > 0 ? '审阅' : '产物';
      const count = outputs.length === 0 && docProposals.length > 0 ? docProposals.length : outputCount;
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
  }, [
    outputCount,
    selection?.kind,
    showingReview,
    fileItemCount,
    commandCount,
    delegatedCount,
    hasRunningDelegated,
    activeTab,
    sandboxStatus,
    outputs.length,
    docProposals.length,
    rawTask,
    rawTaskToolCount,
    running,
  ]);

  const effectiveTab: WorkspaceTab = visibleTabs.some(tab => tab.value === activeTab)
    ? activeTab
    : (visibleTabs[0]?.value ?? 'outputs');

  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<WorkspaceTab>>(() => new Set([effectiveTab]));
  useEffect(() => {
    setVisitedTabs(prev => (prev.has(effectiveTab) ? prev : new Set([...prev, effectiveTab])));
  }, [effectiveTab]);
  const hasVisitedTab = (tab: WorkspaceTab) => tab === effectiveTab || visitedTabs.has(tab);

  useEffect(() => {
    const taskId = current?.taskId;
    if (!taskId) return;
    if (selection?.kind === 'file' || selection?.kind === 'material') {
      setRememberedFileSelections(prev => (prev[taskId] === selection ? prev : { ...prev, [taskId]: selection }));
    } else if (selection?.kind === 'subagent' && selection.taskId === taskId) {
      setRememberedSubagents(prev =>
        prev[taskId] === selection.childId ? prev : { ...prev, [taskId]: selection.childId },
      );
    }
  }, [current?.taskId, selection]);

  const selectedOutput =
    selection?.kind === 'output'
      ? (outputs.find(item => matchesWorkspaceOutput(selection, item.taskId, item)) ?? null)
      : !showingReview
        ? (outputs[0] ?? null)
        : null;

  const missingOutput = selection?.kind === 'output' && !selectedOutput ? selection : undefined;

  const activeProposal = activeReviewProposalId
    ? (docProposals.find(item => item.id === activeReviewProposalId) ?? null)
    : null;

  const fileTabSelection =
    selection?.kind === 'file' || selection?.kind === 'material'
      ? selection
      : current?.taskId
        ? rememberedFileSelections[current.taskId]
        : undefined;

  const selectedMaterial =
    fileTabSelection?.kind === 'material'
      ? (materials.find(item => item.id === fileTabSelection.id) ?? null)
      : files.length === 0 && fileTabSelection?.kind !== 'file'
        ? (materials[0] ?? null)
        : null;

  const selectedFile =
    !selectedMaterial && fileTabSelection?.kind !== 'material'
      ? (matchWorkspaceFile(files, fileTabSelection?.kind === 'file' ? fileTabSelection.path : undefined) ?? null)
      : null;

  const rememberedSubagentId =
    selection?.kind === 'subagent' && selection.taskId === current?.taskId
      ? selection.childId
      : current?.taskId
        ? rememberedSubagents[current.taskId]
        : undefined;

  const selectedSubagent =
    delegatedTasks.length > 0
      ? ((rememberedSubagentId ? delegatedTasks.find(item => item.id === rememberedSubagentId) : undefined) ??
        delegatedTasks[0] ??
        null)
      : null;

  const selectedSubagentIndex = selectedSubagent
    ? Math.max(
        0,
        delegatedTasks.findIndex(item => item.id === selectedSubagent.id),
      )
    : 0;

  const outputViewKey = `output:${selectedOutput?.id ?? ''}`;
  const fileViewKey = selectedMaterial ? `material:${selectedMaterial.id}` : `file:${selectedFile?.path ?? ''}`;
  const activeItemKey = showingReview
    ? `review:${activeReviewProposalId}`
    : effectiveTab === 'outputs'
      ? outputViewKey
      : effectiveTab === 'files'
        ? fileViewKey
        : effectiveTab === 'subagents'
          ? `subagent:${selectedSubagent?.id ?? ''}`
          : effectiveTab === 'trace'
            ? `trace:${current?.taskId ?? ''}`
            : 'terminal';

  const setViewModeForKey = (key: string, mode: ArtifactViewMode) => {
    setViewModes(prev => (prev[key] === mode ? prev : { ...prev, [key]: mode }));
  };
  const viewMode: ArtifactViewMode = viewModes[activeItemKey] ?? 'preview';
  const setViewMode = (mode: ArtifactViewMode) => setViewModeForKey(activeItemKey, mode);
  const outputViewMode: ArtifactViewMode = viewModes[outputViewKey] ?? 'preview';
  const fileViewMode: ArtifactViewMode = viewModes[fileViewKey] ?? 'preview';

  const canToggleMode = showingReview
    ? false
    : effectiveTab === 'outputs' && selectedOutput
      ? supportsPreviewSourceToggle(selectedOutput.fileName, selectedOutput.contentType)
      : effectiveTab === 'files' && selectedFile?.assetId
        ? supportsPreviewSourceToggle(selectedFile.fileName, selectedFile.contentType)
        : false;

  const sectionAriaLabel = showingReview
    ? '变更审阅'
    : effectiveTab === 'outputs'
      ? '产物预览'
      : effectiveTab === 'subagents'
        ? '子任务详情'
        : effectiveTab === 'trace'
          ? '执行过程'
          : '文件与终端';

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
        (!missingOutput && docProposals.length > 0 ? '变更审阅' : '产物预览')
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

  const showOutputSwitcher = effectiveTab === 'outputs' && (outputCount > 1 || (!!missingOutput && outputs.length > 0));
  const showSubagentSwitcher = effectiveTab === 'subagents' && delegatedTasks.length > 0;
  const showTabsRow = visibleTabs.length > 1;
  const showTaskSwitcher = tasks.length >= 2 && !!current?.taskId;
  const showContextStrip = showOutputSwitcher || showSubagentSwitcher || showTaskSwitcher;

  const handleOpenDelegatedMaterial = (material: AgentDelegatedTaskMaterial) => {
    if (current?.taskId && !materials.some(item => item.id === material.id)) {
      const fallback: WorkspaceMaterialItem = {
        id: material.id,
        title: material.title,
        documentId: material.documentId ?? null,
        captureId: material.captureId ?? null,
        revision: material.revision,
        characters: material.characters ?? 0,
        byteSize: 0,
      };
      setExtraMaterialsByTask(prev => ({
        ...prev,
        [current.taskId]: [...(prev[current.taskId] ?? []).filter(item => item.id !== material.id), fallback],
      }));
    }
    onTabChange('files');
    onSelectItem({ kind: 'material', id: material.id });
  };

  const downloadableFile =
    !showingReview && effectiveTab === 'files' && selectedFile?.assetId
      ? {
          id: `file:${selectedFile.path}`,
          assetId: selectedFile.assetId,
          fileName: selectedFile.fileName,
          contentType: selectedFile.contentType || 'application/octet-stream',
          size: selectedFile.size,
          sha256: selectedFile.sha256,
          workspacePath: selectedFile.path,
        }
      : null;

  const modeToggle = canToggleMode && (
    <div className={cn('shrink-0', compact && '[&_button]:min-h-11')}>
      <ToggleGroup
        type="single"
        aria-label="预览模式"
        size="sm"
        value={viewMode}
        onValueChange={value => {
          if (value === 'preview' || value === 'source') setViewMode(value);
        }}
      >
        <ToggleGroupItem value="preview" className="whitespace-nowrap">
          预览
        </ToggleGroupItem>
        <ToggleGroupItem value="source" className="whitespace-nowrap">
          源码
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );

  const otherCompactTabs = visibleTabs.filter(tab => tab.value !== 'outputs' && tab.value !== 'subagents');
  const hasCompactProposals = docProposals.length > 0;
  const hasCompactOutputs = outputs.length > 0;
  const hasCompactSubagents = Boolean(current && delegatedTasks.length > 0);
  const hasCompactOtherTabs = otherCompactTabs.length > 0;

  return (
    <TooltipProvider>
      <Tabs
        value={effectiveTab}
        onValueChange={value => onTabChange(value as WorkspaceTab)}
        className="cuelark-agent flex min-h-0 min-w-0 flex-1 flex-col gap-0"
      >
        <Artifact
          aria-label={sectionAriaLabel}
          compact={compact}
          data-agent-workspace-pane
          onClose={onClose}
          className={cn('@container h-full min-w-0 w-full flex-1', compact && 'rounded-none border-0')}
          title={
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
          }
          actions={
            <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
              {!compact && modeToggle}
              {!compact && showTabsRow && (
                <TabsList
                  aria-label="右侧视图"
                  variant="segmented"
                  className="h-7 shrink-0 gap-0.5 rounded-full border-0 bg-kb-well p-[2px]"
                >
                  {visibleTabs.map(tab => (
                    <TabsTrigger
                      key={tab.value}
                      value={tab.value}
                      aria-label={tab.label}
                      className="min-h-6 h-6 whitespace-nowrap rounded-full px-2 text-[11px] font-medium"
                    >
                      <span>
                        {tab.shortLabel}
                        {tab.countSuffix && (
                          <span
                            className={cn(
                              visibleTabs.length >= 4 && tab.value !== effectiveTab && '@max-[560px]:hidden',
                            )}
                          >
                            {tab.countSuffix}
                          </span>
                        )}
                      </span>
                      {tab.running && (
                        <span aria-hidden className="relative inline-flex size-1.5 shrink-0 text-kb-amber">
                          <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
                          <span className="relative size-1.5 rounded-full bg-current" />
                        </span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
              )}

              <div className="flex shrink-0 items-center gap-0">
                {!showingReview && effectiveTab === 'outputs' && selectedOutput && (
                  <OutputActionBar
                    compact={compact}
                    approvalMode={approvalMode}
                    output={selectedOutput}
                    loaded={loadedOutput.assetId === selectedOutput.assetId ? loadedOutput.payload : null}
                    onArticleAction={onArticleAction}
                    onModifyOutput={onModifyOutput}
                  />
                )}
                {downloadableFile && (
                  <OutputActionBar
                    compact={compact}
                    output={downloadableFile}
                    loaded={loadedFile.key === selectedFile?.path ? loadedFile.payload : null}
                  />
                )}
              </div>
            </div>
          }
        >
          {compact && (canToggleMode || showOutputSwitcher || showSubagentSwitcher || showTabsRow) && (
            <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline px-3">
              {modeToggle}
              {showSubagentSwitcher && delegatedTasks.length > 1 && current && (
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
                          onSelectItem({ kind: 'subagent', taskId: current.taskId, childId: item.id });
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
                            {proposal.summary || '文章提案'}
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
                    {hasCompactSubagents && current && (
                      <>
                        {(hasCompactProposals || hasCompactOutputs) && <DropdownMenuSeparator />}
                        <DropdownMenuLabel>子任务</DropdownMenuLabel>
                        {delegatedTasks.map((item, idx) => (
                          <DropdownMenuItem
                            key={`subagent-menu:${item.id}`}
                            onSelect={() => {
                              onTabChange('subagents');
                              onSelectItem({ kind: 'subagent', taskId: current.taskId, childId: item.id });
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
          )}
          {((!compact && showContextStrip) || showTaskSwitcher) && (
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
                        <span className="max-w-36 truncate">{proposal.summary || '文章提案'}</span>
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
                        showOutputSwitcher || showSubagentSwitcher
                          ? 'max-w-36 @[520px]:max-w-44'
                          : 'max-w-full flex-1',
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
          )}

          {(effectiveTab === 'files' || effectiveTab === 'terminal') && retryWorkspace && (
            <InlineNotice
              tone="error"
              action={
                <Button size="sm" variant="ghost" onClick={retryWorkspace}>
                  重新读取工作区
                </Button>
              }
            >
              无法读取任务工作区。
            </InlineNotice>
          )}

          <TabsContent
            value="outputs"
            forceMount
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            <OutputsTab
              selectedOutput={selectedOutput}
              missingSelection={missingOutput}
              docProposals={docProposals}
              showingReview={showingReview}
              reviewPortalRef={reviewPortalRef}
              viewMode={outputViewMode}
              onViewModeChange={mode => setViewModeForKey(outputViewKey, mode)}
              onLoaded={(assetId, payload) => setLoadedOutput({ assetId, payload })}
              onOpenProposalReview={onOpenProposalReview}
              onOpenFilesTab={() => onTabChange('files')}
              workspaceFileCount={workspaceFileCount}
              sourceFileCount={sourceFileCount}
            />
          </TabsContent>

          <TabsContent
            value="files"
            forceMount={hasVisitedTab('files') ? true : undefined}
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            {hasVisitedTab('files') && (!retryWorkspace || fileItemCount > 0) && (
              <FilesTab
                taskId={current?.taskId ?? ''}
                files={files}
                materials={materials}
                loading={loadingWorkspace}
                selectedFile={selectedFile}
                selectedMaterial={selectedMaterial}
                onSelectFile={path => onSelectItem({ kind: 'file', path })}
                onSelectMaterial={id => onSelectItem({ kind: 'material', id })}
                readMaterial={readMaterial}
                viewMode={fileViewMode}
                onViewModeChange={mode => setViewModeForKey(fileViewKey, mode)}
                onLoaded={(key, payload) => setLoadedFile({ key, payload })}
              />
            )}
          </TabsContent>

          <TabsContent
            value="subagents"
            forceMount={hasVisitedTab('subagents') ? true : undefined}
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            {hasVisitedTab('subagents') && (
              <SubagentsTab
                taskId={current?.taskId ?? ''}
                selectedSubagent={selectedSubagent}
                compact={compact}
                readDetail={readDelegatedTaskDetail}
                onCancelDelegatedTask={onCancelDelegatedTask}
                onPrefillPrompt={onPrefillDelegatedPrompt}
                onOpenMaterial={handleOpenDelegatedMaterial}
              />
            )}
          </TabsContent>

          <TabsContent
            value="trace"
            forceMount={hasVisitedTab('trace') ? true : undefined}
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            {hasVisitedTab('trace') && (
              <TraceTab
                task={rawTask}
                active={effectiveTab === 'trace'}
                scope={approvalScope}
                executionApi={executionApi}
                readDelegatedTaskDetail={readDelegatedTaskDetail}
                onSelectSubagent={(taskId, childId) => {
                  onSelectTask(taskId);
                  onTabChange('subagents');
                  onSelectItem({ kind: 'subagent', taskId, childId });
                }}
                onOpenWorkspaceFile={
                  onOpenWorkspaceFile
                    ? (taskId, filePath) => onOpenWorkspaceFile(taskId, filePath)
                    : (_taskId, filePath) => {
                        onTabChange('files');
                        onSelectItem({ kind: 'file', path: filePath });
                      }
                }
                onOpenMaterial={(_taskId, materialId) => {
                  onTabChange('files');
                  onSelectItem({ kind: 'material', id: materialId });
                }}
              />
            )}
          </TabsContent>

          <TabsContent
            value="terminal"
            forceMount={hasVisitedTab('terminal') ? true : undefined}
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            {hasVisitedTab('terminal') && (!retryWorkspace || commandCount > 0) && (
              <TerminalTab
                commands={commands}
                loading={loadingWorkspace}
                sandboxStatus={sandboxStatus}
                sandboxLabel={sandboxLabel}
                networkAllowed={networkAllowed}
              />
            )}
          </TabsContent>
        </Artifact>
      </Tabs>
    </TooltipProvider>
  );
}

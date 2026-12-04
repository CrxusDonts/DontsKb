import { Spinner } from '@dontskb/ui/kit/spinner';
import { matchesWorkspaceOutput, selectWorkspaceOutput } from './workspace-types';
import { cn } from '@dontskb/ui/kit/cn';
import {
  ChevronDown,
  Code2,
  File,
  FileCode2,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  LocateFixed,
  Terminal,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { InlineNotice } from '../../../ui/inline-notice';
import { Artifact } from '../cuelark/artifact';
import { Badge } from '../cuelark/badge';
import { Button } from '../cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../cuelark/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../cuelark/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../cuelark/tabs';
import { ToggleGroup, ToggleGroupItem } from '../cuelark/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import type { PersonalAgentApi } from '../personal-agent-api';
import { FilesTab, matchWorkspaceFile, TerminalTab } from './files-terminal-tab';
import { OutputActionBar } from './output-action-bar';
import { OutputsTab } from './outputs-tab';
import { detectPreviewKind, supportsPreviewSourceToggle } from './previewers/file-loader';
import type { PreviewLoadedPayload } from './previewers/preview-router';
import type {
  ArtifactViewMode,
  WorkspaceOutputItem,
  WorkspaceSelection,
  WorkspaceTab,
  WorkspaceTaskData,
} from './workspace-types';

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
  readMaterial?: PersonalAgentApi['material'] | undefined;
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
  readMaterial,
  onArticleAction,
  onModifyOutput,
}: WorkspacePaneProps) {
  const [viewMode, setViewMode] = useState<ArtifactViewMode>('preview');
  const [loadedOutput, setLoadedOutput] = useState<{ assetId: string; payload: PreviewLoadedPayload | null }>({
    assetId: '',
    payload: null,
  });
  const [loadedFile, setLoadedFile] = useState<{ key: string; payload: PreviewLoadedPayload | null }>({
    key: '',
    payload: null,
  });

  const current =
    (selectedTaskId ? tasks.find(task => task.taskId === selectedTaskId) : undefined) ??
    (selection?.kind === 'output' ? null : (tasks.at(-1) ?? null));

  const outputs = current?.outputs ?? [];
  const docProposals = useMemo(
    () => (current?.proposals ?? []).filter(item => item.kind === 'document_edit' || item.kind === 'document_create'),
    [current?.proposals],
  );
  const files = current?.files ?? [];
  const materials = current?.materials ?? [];
  const commands = current?.commands ?? [];

  const outputCount = outputs.length + docProposals.length;
  const fileItemCount = files.length + materials.length;
  const commandCount = commands.length;
  const workspaceFileCount = files.length;
  const sourceFileCount = files.filter(file => file.role === 'source').length;
  const running = current?.status === 'running' || current?.status === 'stopping';
  const sandboxStatus = current?.sandbox?.status;
  const sandboxLabel = sandboxStatus ? sandboxPillLabels[sandboxStatus] : undefined;
  const networkAllowed = current?.sandbox?.allowInternet ?? internetEnabled;

  const showingReview = !!activeReviewProposalId;

  const visibleTabs = useMemo(() => {
    const list: { value: WorkspaceTab; label: string }[] = [];
    const hasOutputsSection = outputCount > 0 || showingReview || selection?.kind === 'output';
    const hasFilesSection = fileItemCount > 0 || activeTab === 'files';
    const hasTerminalSection =
      commandCount > 0 ||
      activeTab === 'terminal' ||
      (sandboxStatus !== undefined && sandboxStatus !== 'not_started' && !hasOutputsSection && !hasFilesSection);

    if (hasOutputsSection || (!hasFilesSection && !hasTerminalSection)) {
      const label =
        outputs.length === 0 && docProposals.length > 0
          ? `审阅 (${docProposals.length})`
          : `产物${outputCount > 0 ? ` (${outputCount})` : ''}`;
      list.push({ value: 'outputs', label });
    }
    if (hasFilesSection) {
      list.push({ value: 'files', label: `文件${fileItemCount > 0 ? ` (${fileItemCount})` : ''}` });
    }
    if (hasTerminalSection) {
      list.push({ value: 'terminal', label: `终端${commandCount > 0 ? ` (${commandCount})` : ''}` });
    }
    return list;
  }, [
    outputCount,
    selection?.kind,
    showingReview,
    fileItemCount,
    commandCount,
    activeTab,
    sandboxStatus,
    outputs.length,
    docProposals.length,
  ]);

  const effectiveTab: WorkspaceTab = visibleTabs.some(tab => tab.value === activeTab)
    ? activeTab
    : (visibleTabs[0]?.value ?? 'outputs');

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

  const selectedMaterial =
    effectiveTab === 'files'
      ? selection?.kind === 'material'
        ? (materials.find(item => item.id === selection.id) ?? null)
        : files.length === 0 && selection?.kind !== 'file'
          ? (materials[0] ?? null)
          : null
      : null;

  const selectedFile =
    effectiveTab === 'files' && !selectedMaterial && selection?.kind !== 'material'
      ? (matchWorkspaceFile(files, selection?.kind === 'file' ? selection.path : undefined) ?? null)
      : null;

  const activeItemKey = showingReview
    ? `review:${activeReviewProposalId}`
    : effectiveTab === 'outputs'
      ? `output:${selectedOutput?.id ?? ''}`
      : effectiveTab === 'files'
        ? selectedMaterial
          ? `material:${selectedMaterial.id}`
          : `file:${selectedFile?.path ?? ''}`
        : 'terminal';

  useEffect(() => {
    setViewMode('preview');
  }, [activeItemKey]);

  const canToggleMode = showingReview
    ? false
    : effectiveTab === 'outputs' && selectedOutput
      ? supportsPreviewSourceToggle(selectedOutput.fileName, selectedOutput.contentType)
      : effectiveTab === 'files' && selectedFile?.assetId
        ? supportsPreviewSourceToggle(selectedFile.fileName, selectedFile.contentType)
        : false;

  const sectionAriaLabel = showingReview ? '变更审阅' : effectiveTab === 'outputs' ? '产物预览' : '文件与终端';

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
        : Terminal;

  const headerTitle = showingReview
    ? activeProposal?.summary || '变更审阅'
    : effectiveTab === 'outputs'
      ? selectedOutput?.title ||
        selectedOutput?.fileName ||
        (!missingOutput && docProposals.length > 0 ? '变更审阅' : '产物预览')
      : effectiveTab === 'files'
        ? selectedMaterial?.title || selectedFile?.fileName || '文件'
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
  const showTabsRow = visibleTabs.length > 1;
  const showTaskSwitcher = tasks.length >= 2 && !!current?.taskId;
  const showContextStrip = showOutputSwitcher || showTaskSwitcher;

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

  return (
    <>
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
                className={cn('size-3.5 shrink-0', showingReview ? 'text-kb-accent' : 'text-kb-fg-faint')}
              />
              <span
                className="min-w-0 truncate text-[13.5px] font-medium tracking-[-0.005em] text-kb-fg"
                title={headerTitleTooltip}
              >
                {headerTitle}
              </span>
              {!showingReview &&
                effectiveTab === 'outputs' &&
                selectedOutput &&
                typeof selectedOutput.version === 'number' &&
                selectedOutput.version >= 1 && (
                  <span className="inline-flex h-5 shrink-0 items-center rounded-md bg-kb-subtle px-1.5 text-[11px] font-medium tabular-nums text-kb-fg-muted">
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
              {running && (
                <span
                  role="status"
                  aria-label="执行中"
                  className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-kb-accent"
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
                  className="h-7 shrink-0 gap-0.5 rounded-kb-control border-0 bg-kb-subtle/80 p-0.5"
                >
                  {visibleTabs.map(tab => (
                    <TabsTrigger
                      key={tab.value}
                      value={tab.value}
                      className="min-h-6 h-6 whitespace-nowrap px-1.5 text-[11px] font-medium"
                    >
                      {tab.label}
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
          {compact && (canToggleMode || showOutputSwitcher || showTabsRow) && (
            <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
              {modeToggle}
              {(showOutputSwitcher || showTabsRow) && (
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
                    {docProposals.map(proposal => (
                      <DropdownMenuItem key={proposal.id} onSelect={() => onOpenProposalReview?.(proposal.id)}>
                        <FilePenLine aria-hidden />
                        {proposal.summary || '文章提案'}
                      </DropdownMenuItem>
                    ))}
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
                    {visibleTabs
                      .filter(tab => tab.value !== 'outputs')
                      .map(tab => (
                        <DropdownMenuItem key={tab.value} onSelect={() => onTabChange(tab.value)}>
                          {tab.value === 'files' ? <File aria-hidden /> : <Terminal aria-hidden />}
                          {tab.label}
                        </DropdownMenuItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
          {((!compact && showContextStrip) || showTaskSwitcher) && (
            <div
              data-canvas-context-strip
              className="flex min-h-9 min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-kb-line/60 bg-kb-paper px-4 @[480px]:flex-nowrap"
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
                          'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 px-2 text-[11.5px] transition-colors pointer-coarse:min-h-10',
                          active
                            ? 'bg-kb-subtle font-medium text-kb-fg shadow-kb-card'
                            : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg',
                        )}
                      >
                        <FilePenLine aria-hidden className="size-3 shrink-0" />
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
                          'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 px-2 text-[11.5px] transition-colors pointer-coarse:min-h-10',
                          active
                            ? 'bg-kb-subtle font-medium text-kb-fg shadow-kb-card'
                            : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg',
                        )}
                      >
                        <Icon aria-hidden className="size-3 shrink-0" />
                        <span className="max-w-36 truncate">{output.title || output.fileName}</span>
                        {typeof output.version === 'number' && output.version > 1 && (
                          <span className="shrink-0 text-[10.5px] tabular-nums opacity-75">v{output.version}</span>
                        )}
                        {output.deliveryStatus === 'draft' && (
                          <span className="shrink-0 text-[10.5px] text-kb-warning">草稿</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {showTaskSwitcher && current && (
                <div className="ml-auto flex shrink-0 items-center gap-1 py-1">
                  <Select value={current.taskId} onValueChange={onSelectTask}>
                    <SelectTrigger
                      aria-label="切换任务"
                      size="sm"
                      className="h-6 min-w-0 max-w-36 gap-1 rounded-kb-menu-item border-0 bg-kb-subtle/80 px-2 text-[11.5px] shadow-none @[520px]:max-w-44 [&>[data-slot=select-value]]:block [&>[data-slot=select-value]]:min-w-0 [&>[data-slot=select-value]]:truncate"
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
              )}
            </div>
          )}

          {effectiveTab !== 'outputs' && retryWorkspace && (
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
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              onLoaded={(assetId, payload) => setLoadedOutput({ assetId, payload })}
              onOpenProposalReview={onOpenProposalReview}
              onOpenFilesTab={() => onTabChange('files')}
              workspaceFileCount={workspaceFileCount}
              sourceFileCount={sourceFileCount}
            />
          </TabsContent>

          <TabsContent
            value="files"
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            {(!retryWorkspace || fileItemCount > 0) && (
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
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                onLoaded={(key, payload) => setLoadedFile({ key, payload })}
              />
            )}
          </TabsContent>

          <TabsContent
            value="terminal"
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            {(!retryWorkspace || commandCount > 0) && (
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
    </>
  );
}

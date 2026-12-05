import { useEffect, useMemo, useState } from 'react';
import type { AgentDelegatedTaskMaterial } from '../messages/delegated-task-meta';
import { matchWorkspaceFile } from './files-terminal-tab';
import { supportsPreviewSourceToggle } from './previewers/file-loader';
import type { PreviewLoadedPayload } from './previewers/preview-router';
import { deriveWorkspaceVisibleTabs, sandboxPillLabels } from './workspace-pane-header';
import {
  type ArtifactViewMode,
  matchesWorkspaceOutput,
  type WorkspaceMaterialItem,
  type WorkspaceSelection,
  type WorkspaceTab,
  type WorkspaceTaskData,
} from './workspace-types';

export function useWorkspacePaneState({
  tasks,
  selectedTaskId,
  activeTab,
  selection,
  activeReviewProposalId,
  internetEnabled,
  onTabChange,
  onSelectItem,
}: {
  tasks: WorkspaceTaskData[];
  selectedTaskId: string | null;
  activeTab: WorkspaceTab;
  selection: WorkspaceSelection | null;
  activeReviewProposalId: string | null;
  internetEnabled?: boolean | undefined;
  onTabChange: (tab: WorkspaceTab) => void;
  onSelectItem: (selection: WorkspaceSelection) => void;
}) {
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

  const visibleTabs = useMemo(
    () =>
      deriveWorkspaceVisibleTabs({
        outputCount,
        outputsLength: outputs.length,
        docProposalsLength: docProposals.length,
        showingReview,
        selectionKind: selection?.kind,
        fileItemCount,
        delegatedCount,
        hasRunningDelegated,
        commandCount,
        activeTab,
        sandboxStatus,
        rawTask,
        rawTaskToolCount,
        running,
      }),
    [
      outputCount,
      outputs.length,
      docProposals.length,
      showingReview,
      selection?.kind,
      fileItemCount,
      delegatedCount,
      hasRunningDelegated,
      commandCount,
      activeTab,
      sandboxStatus,
      rawTask,
      rawTaskToolCount,
      running,
    ],
  );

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

  return {
    current,
    outputs,
    docProposals,
    files,
    materials,
    commands,
    delegatedTasks,
    fileItemCount,
    commandCount,
    workspaceFileCount,
    sourceFileCount,
    running,
    sandboxStatus,
    sandboxLabel,
    networkAllowed,
    showingReview,
    rawTask,
    visibleTabs,
    effectiveTab,
    hasVisitedTab,
    selectedOutput,
    missingOutput,
    activeProposal,
    selectedMaterial,
    selectedFile,
    selectedSubagent,
    selectedSubagentIndex,
    outputViewKey,
    fileViewKey,
    viewMode,
    setViewMode,
    setViewModeForKey,
    outputViewMode,
    fileViewMode,
    canToggleMode,
    sectionAriaLabel,
    showOutputSwitcher,
    showSubagentSwitcher,
    showTabsRow,
    showTaskSwitcher,
    showContextStrip,
    loadedOutput,
    setLoadedOutput,
    loadedFile,
    setLoadedFile,
    handleOpenDelegatedMaterial,
    downloadableFile,
  };
}

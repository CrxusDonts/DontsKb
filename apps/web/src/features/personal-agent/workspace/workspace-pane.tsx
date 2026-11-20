import { IconButton } from '@dontskb/ui/kit/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { LoaderCircle, LocateFixed, PanelRightClose } from 'lucide-react';
import type { CodeArtifact, CodeArtifactApi } from '../code/code-artifact-api';
import type { PersonalAgentApi } from '../personal-agent-api';
import { FilesTerminalTab } from './files-terminal-tab';
import { InputsTab } from './inputs-tab';
import { OutputsTab } from './outputs-tab';
import type { WorkspaceOutputItem, WorkspaceSelection, WorkspaceTab, WorkspaceTaskData } from './workspace-types';

const sandboxPillLabels: Record<string, string> = {
  creating: '启动沙箱中',
  running: '沙箱运行中',
  idle: '沙箱热保持',
  closing: '释放中',
  failed: '沙箱失败',
  unknown: '状态待核实',
};

export interface WorkspacePaneProps {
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
  internetEnabled?: boolean | undefined;
  readMaterial?: PersonalAgentApi['material'] | undefined;
  codeApi?: CodeArtifactApi | undefined;
  approvalScope?: string | undefined;
  onArticleAction?: ((mode: 'create' | 'insert', output: WorkspaceOutputItem) => void) | undefined;
  onPromoteSkill?: ((output: WorkspaceOutputItem) => Promise<CodeArtifact | null>) | undefined;
}

export function WorkspacePane({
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
  internetEnabled,
  readMaterial,
  codeApi,
  approvalScope,
  onArticleAction,
  onPromoteSkill,
}: WorkspacePaneProps) {
  const current =
    (selectedTaskId ? tasks.find(task => task.taskId === selectedTaskId) : undefined) ?? tasks.at(-1) ?? null;

  const docProposalCount =
    current?.proposals.filter(item => item.kind === 'document_edit' || item.kind === 'document_create').length ?? 0;
  const outputCount = (current?.outputs.length ?? 0) + docProposalCount;
  const inputCount = (current?.inputAssets.length ?? 0) + (current?.materials.length ?? 0);
  const workspaceFileCount = current?.files.length ?? 0;
  const sourceFileCount = current?.files.filter(file => file.role === 'source').length ?? 0;
  const running = current?.status === 'running' || current?.status === 'stopping';
  const sandboxStatus = current?.sandbox?.status;
  const sandboxLabel = sandboxStatus ? sandboxPillLabels[sandboxStatus] : undefined;
  const networkAllowed = current?.sandbox?.allowInternet ?? internetEnabled;

  return (
    <TooltipProvider>
      <section
        aria-label="任务工作台"
        data-agent-workspace-pane
        className="flex h-full min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden bg-kb-surface text-kb-fg"
      >
        <Tabs
          value={activeTab}
          onValueChange={value => onTabChange(value as WorkspaceTab)}
          className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-0"
        >
          <header className="kb-glass shrink-0 border-b border-kb-line">
            <div className="flex min-h-[46px] min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-3 py-1.5">
              <TabsList aria-label="工作台视图" variant="pill" className="shrink-0">
                <TabsTrigger value="outputs" className="px-2.5 text-xs">
                  产物{outputCount > 0 ? ` (${outputCount})` : ''}
                </TabsTrigger>
                <TabsTrigger value="inputs" className="px-2.5 text-xs">
                  输入{inputCount > 0 ? ` (${inputCount})` : ''}
                </TabsTrigger>
                <TabsTrigger value="files" className="px-2.5 text-xs">
                  文件与终端
                </TabsTrigger>
              </TabsList>

              <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1.5">
                {running && (
                  <span role="status" className="inline-flex shrink-0 items-center gap-1 text-xs text-kb-primary">
                    <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
                    <span className="hidden xl:inline">执行中</span>
                  </span>
                )}
                {tasks.length >= 2 && current && current.taskId && (
                  <>
                    <Select value={current.taskId} onValueChange={onSelectTask}>
                      <SelectTrigger
                        aria-label="切换任务"
                        size="sm"
                        className="h-7 min-w-0 max-w-44 gap-1.5 bg-kb-surface/80 px-2.5 text-xs [&>[data-slot=select-value]]:block [&>[data-slot=select-value]]:min-w-0 [&>[data-slot=select-value]]:truncate"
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
                      <Tooltip content="定位到对话">
                        <IconButton
                          size="sm"
                          label="定位到对话"
                          icon={<LocateFixed aria-hidden />}
                          onClick={() => onLocateTask(current.taskId)}
                        />
                      </Tooltip>
                    )}
                  </>
                )}
                <Tooltip content="收起工作台">
                  <IconButton
                    size="sm"
                    label="收起工作台"
                    icon={<PanelRightClose aria-hidden />}
                    onClick={onClose}
                  />
                </Tooltip>
              </div>
            </div>
          </header>

          <TabsContent
            value="outputs"
            forceMount
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            <OutputsTab
              outputs={current?.outputs ?? []}
              proposals={current?.proposals ?? []}
              selection={selection}
              activeReviewProposalId={activeReviewProposalId}
              reviewPortalRef={reviewPortalRef}
              onSelect={onSelectItem}
              onOpenProposalReview={onOpenProposalReview}
              onOpenFilesTab={() => onTabChange('files')}
              workspaceFileCount={workspaceFileCount}
              sourceFileCount={sourceFileCount}
              codeApi={codeApi}
              approvalScope={approvalScope}
              onArticleAction={onArticleAction}
              onPromoteSkill={onPromoteSkill}
            />
          </TabsContent>

          <TabsContent
            value="inputs"
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            <InputsTab
              taskId={current?.taskId ?? ''}
              inputAssets={current?.inputAssets ?? []}
              materials={current?.materials ?? []}
              readMaterial={readMaterial}
            />
          </TabsContent>

          <TabsContent
            value="files"
            className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
          >
            <FilesTerminalTab
              files={current?.files ?? []}
              commands={current?.commands ?? []}
              loading={loadingWorkspace}
              sandboxStatus={sandboxStatus}
              sandboxLabel={sandboxLabel}
              networkAllowed={networkAllowed}
              selectedFilePath={selection?.kind === 'file' ? selection.path : undefined}
              onSelectFile={path => onSelectItem({ kind: 'file', path })}
            />
          </TabsContent>
        </Tabs>
      </section>
    </TooltipProvider>
  );
}

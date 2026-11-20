import { Badge } from '@dontskb/ui/kit/badge';
import { IconButton } from '@dontskb/ui/kit/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Globe, LoaderCircle, PanelRightClose, WifiOff } from 'lucide-react';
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
  const running = current?.status === 'running' || current?.status === 'stopping';
  const sandboxStatus = current?.sandbox?.status;
  const sandboxLabel = sandboxStatus ? sandboxPillLabels[sandboxStatus] : undefined;
  const networkAllowed = current?.sandbox?.allowInternet ?? internetEnabled;

  return (
    <TooltipProvider>
      <section
        aria-label="任务工作台"
        data-agent-workspace-pane
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-kb-surface text-kb-fg"
      >
        <Tabs
          value={activeTab}
          onValueChange={value => onTabChange(value as WorkspaceTab)}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <header className="kb-glass flex min-h-[46px] shrink-0 flex-wrap items-center gap-2 border-b border-kb-line px-3 py-1">
            <TabsList aria-label="工作台视图" variant="pill">
              <TabsTrigger value="outputs">产物{outputCount > 0 ? ` (${outputCount})` : ''}</TabsTrigger>
              <TabsTrigger value="inputs">输入{inputCount > 0 ? ` (${inputCount})` : ''}</TabsTrigger>
              <TabsTrigger value="files">文件与终端</TabsTrigger>
            </TabsList>

            <div className="ml-auto flex min-w-0 items-center gap-1.5">
              {running && (
                <span role="status" className="inline-flex items-center gap-1 text-xs text-kb-primary">
                  <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
                  <span className="hidden xl:inline">执行中</span>
                </span>
              )}
              {!running && sandboxLabel && (
                <Badge tone={sandboxStatus === 'idle' ? 'primary' : sandboxStatus === 'failed' ? 'danger' : 'neutral'}>
                  {sandboxLabel}
                </Badge>
              )}
              {sandboxStatus && sandboxStatus !== 'not_started' && networkAllowed !== undefined && (
                <Tooltip content={networkAllowed ? '沙箱允许访问公网（仍禁止公网入站）' : '沙箱离线隔离，禁止外部联网'}>
                  <Badge tone={networkAllowed ? 'warning' : 'neutral'}>
                    {networkAllowed ? <Globe aria-hidden /> : <WifiOff aria-hidden />}
                    {networkAllowed ? '可联网' : '离线'}
                  </Badge>
                </Tooltip>
              )}
              {tasks.length >= 2 && current && current.taskId && (
                <Select value={current.taskId} onValueChange={onSelectTask}>
                  <SelectTrigger aria-label="切换任务" size="sm" className="max-w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {tasks
                      .filter(task => !!task.taskId)
                      .map((task, idx) => (
                        <SelectItem key={task.taskId} value={task.taskId}>
                          #{idx + 1} {(task.goal ?? '').slice(0, 22)}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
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
          </header>

          <TabsContent value="outputs" forceMount className="flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden">
            <OutputsTab
              outputs={current?.outputs ?? []}
              proposals={current?.proposals ?? []}
              selection={selection}
              activeReviewProposalId={activeReviewProposalId}
              reviewPortalRef={reviewPortalRef}
              onSelect={onSelectItem}
              onOpenProposalReview={onOpenProposalReview}
              codeApi={codeApi}
              approvalScope={approvalScope}
              onArticleAction={onArticleAction}
              onPromoteSkill={onPromoteSkill}
            />
          </TabsContent>

          <TabsContent value="inputs" className="flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden">
            <InputsTab
              taskId={current?.taskId ?? ''}
              inputAssets={current?.inputAssets ?? []}
              materials={current?.materials ?? []}
              readMaterial={readMaterial}
            />
          </TabsContent>

          <TabsContent value="files" className="flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden">
            <FilesTerminalTab
              files={current?.files ?? []}
              commands={current?.commands ?? []}
              loading={loadingWorkspace}
            />
          </TabsContent>
        </Tabs>
      </section>
    </TooltipProvider>
  );
}

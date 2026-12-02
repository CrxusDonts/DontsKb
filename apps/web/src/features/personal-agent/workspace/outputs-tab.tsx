import type { WorkspaceOutputSelection } from './workspace-types';
import { Button } from '../cuelark/button';
import { FilePenLine, FolderOpen, Layers } from 'lucide-react';
import { useContentArrival } from '../../../ui/use-content-arrival';
import { supportsPreviewSourceToggle } from './previewers/file-loader';
import { type PreviewLoadedPayload, PreviewRouter } from './previewers/preview-router';
import type { ArtifactViewMode, WorkspaceOutputItem, WorkspaceProposalItem } from './workspace-types';

export function OutputsTab({
  selectedOutput,
  missingSelection,
  docProposals,
  showingReview,
  reviewPortalRef,
  viewMode,
  onViewModeChange,
  onLoaded,
  onOpenProposalReview,
  onOpenFilesTab,
  workspaceFileCount = 0,
  sourceFileCount = 0,
}: {
  selectedOutput: WorkspaceOutputItem | null;
  missingSelection?: WorkspaceOutputSelection | undefined;
  docProposals: WorkspaceProposalItem[];
  showingReview: boolean;
  reviewPortalRef: (node: HTMLDivElement | null) => void;
  viewMode: ArtifactViewMode;
  onViewModeChange: (mode: ArtifactViewMode) => void;
  onLoaded?: ((assetId: string, payload: PreviewLoadedPayload | null) => void) | undefined;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
  onOpenFilesTab?: (() => void) | undefined;
  workspaceFileCount?: number | undefined;
  sourceFileCount?: number | undefined;
}) {
  const output = useContentArrival(
    !showingReview && selectedOutput ? JSON.stringify([selectedOutput.id, viewMode]) : null,
  );
  const fallbackFileCount = sourceFileCount > 0 ? sourceFileCount : workspaceFileCount;
  const firstProposal = docProposals.find(item => item.status === 'pending') ?? docProposals[0];

  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">
      {/* Always keep the ReviewHost portal container mounted so ProposalViewer can portal into it immediately */}
      <div
        ref={reviewPortalRef}
        className={showingReview ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden' : 'hidden'}
      />

      {!showingReview &&
        (selectedOutput ? (
          <div
            ref={output}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-kb-paper p-3.5 @[520px]:p-4"
          >
            <PreviewRouter
              key={selectedOutput.assetId}
              asset={{
                assetId: selectedOutput.assetId,
                fileName: selectedOutput.fileName,
                contentType: selectedOutput.contentType,
                size: selectedOutput.size,
                sha256: selectedOutput.sha256,
              }}
              title={selectedOutput.title || selectedOutput.fileName}
              viewMode={
                supportsPreviewSourceToggle(selectedOutput.fileName, selectedOutput.contentType) ? viewMode : undefined
              }
              onViewModeChange={onViewModeChange}
              onLoaded={payload => onLoaded?.(selectedOutput.assetId, payload)}
            />
          </div>
        ) : missingSelection ? (
          <div role="status" className="m-auto p-6 text-center text-sm text-muted-foreground">
            <p className="m-0 font-medium text-foreground">此文件版本当前不可用</p>
            <p className="mt-1">当前任务文件中没有选中的 v{missingSelection.version}。</p>
          </div>
        ) : firstProposal ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 bg-kb-paper p-6 text-center">
            <div className="max-w-72 rounded-kb-surface bg-kb-surface p-5 shadow-kb-surface">
              <FilePenLine aria-hidden className="mx-auto mb-2 size-6 text-kb-accent" />
              <p className="m-0 text-[13px] font-medium text-kb-fg">{firstProposal.summary || '文章变更提案'}</p>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
                在右侧审阅完整差异与原生排版后再确认保存。
              </p>
              {onOpenProposalReview && (
                <Button
                  size="sm"
                  variant="primary"
                  className="mt-3"
                  onClick={() => onOpenProposalReview(firstProposal.id)}
                >
                  开始审阅
                </Button>
              )}
            </div>
          </div>
        ) : fallbackFileCount > 0 && onOpenFilesTab ? (
          <div className="flex flex-1 items-center justify-center bg-kb-paper p-6">
            <div className="max-w-72 rounded-kb-surface bg-kb-surface p-5 text-center shadow-kb-surface">
              <FolderOpen aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
              <h3 className="m-0 text-[13px] font-medium text-kb-fg">本次任务暂无交付产物</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
                已将 {fallbackFileCount} 个脚本与过程文件归档至「文件」，可随时按需查阅。
              </p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={onOpenFilesTab}>
                查看脚本与文件
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center bg-kb-paper p-6">
            <div className="max-w-72 rounded-kb-surface bg-kb-surface p-5 text-center shadow-kb-surface">
              <Layers aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
              <h3 className="m-0 text-[13px] font-medium text-kb-fg">本次对话暂无产物预览</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
                当 Agent 生成图表、HTML 页面、表格或文章修改提案时，会在这里自动呈现并支持实时预览。
              </p>
            </div>
          </div>
        ))}
    </div>
  );
}

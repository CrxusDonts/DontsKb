import { FilePenLine, FolderOpen, Layers } from 'lucide-react';
import { useContentArrival } from '../../../ui/use-content-arrival';
import { Button } from '../cuelark/button';
import { supportsPreviewSourceToggle } from './previewers/file-loader';
import { type PreviewLoadedPayload, PreviewRouter } from './previewers/preview-router';
import type {
  ArtifactViewMode,
  WorkspaceOutputItem,
  WorkspaceOutputSelection,
  WorkspaceProposalItem,
} from './workspace-types';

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
  const firstProposal = docProposals.find(item => item.status === 'pending') ?? docProposals.at(-1);
  const pending = firstProposal?.status === 'pending';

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
            className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-transparent p-3.5 @[520px]:p-4"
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
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 bg-transparent p-6 text-center">
            <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6">
              <FilePenLine aria-hidden className="mx-auto mb-2.5 size-6 text-kb-amber" />
              <p className="m-0 text-[13.5px] font-semibold text-kb-ink">{firstProposal.summary || '文章变更提案'}</p>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
                {pending ? '请先检查内容，再决定是否保存。' : '此提案已结束，可回看当时的内容。'}
              </p>
              {onOpenProposalReview && (
                <Button
                  size="sm"
                  variant="primary"
                  className="mt-3.5"
                  onClick={() => onOpenProposalReview(firstProposal.id)}
                >
                  {pending ? '开始审阅' : '回看提案'}
                </Button>
              )}
            </div>
          </div>
        ) : fallbackFileCount > 0 && onOpenFilesTab ? (
          <div className="flex flex-1 items-center justify-center bg-transparent p-6">
            <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6 text-center">
              <FolderOpen aria-hidden className="mx-auto mb-2.5 size-6 text-kb-ink-3" />
              <h3 className="m-0 text-[13.5px] font-semibold text-kb-ink">本次任务暂无交付产物</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
                已将 {fallbackFileCount} 个脚本与过程文件归档至「文件」，可随时按需查阅。
              </p>
              <Button size="sm" variant="secondary" className="mt-3.5" onClick={onOpenFilesTab}>
                查看脚本与文件
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center bg-transparent p-6">
            <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6 text-center">
              <Layers aria-hidden className="mx-auto mb-2.5 size-6 text-kb-ink-3" />
              <h3 className="m-0 text-[13.5px] font-semibold text-kb-ink">本次对话暂无产物预览</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
                当 Agent 生成图表、HTML 页面、表格或文章修改提案时，会在这里自动呈现并支持实时预览。
              </p>
            </div>
          </div>
        ))}
    </div>
  );
}

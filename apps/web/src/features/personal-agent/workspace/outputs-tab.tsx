import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import {
  Code2,
  FileCode2,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
} from 'lucide-react';
import { useState } from 'react';
import { formatAssetSize } from '../../assets/asset-node-view';
import type { CodeArtifact, CodeArtifactApi } from '../code/code-artifact-api';
import { OutputActionBar } from './output-action-bar';
import { detectPreviewKind } from './previewers/file-loader';
import { type PreviewLoadedPayload, PreviewRouter } from './previewers/preview-router';
import type { WorkspaceOutputItem, WorkspaceProposalItem, WorkspaceSelection } from './workspace-types';

function outputIcon(output: WorkspaceOutputItem) {
  const kind = detectPreviewKind(output.fileName, output.contentType);
  if (kind === 'html') return Globe;
  if (kind === 'image' || kind === 'svg') return ImageIcon;
  if (kind === 'csv') return FileSpreadsheet;
  if (kind === 'markdown') return FileText;
  if (kind === 'code') return FileCode2;
  return Code2;
}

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

export function OutputsTab({
  outputs,
  proposals,
  selection,
  activeReviewProposalId,
  reviewPortalRef,
  onSelect,
  onOpenProposalReview,
  onOpenFilesTab,
  workspaceFileCount = 0,
  sourceFileCount = 0,
  codeApi,
  approvalScope,
  onArticleAction,
  onPromoteSkill,
}: {
  outputs: WorkspaceOutputItem[];
  proposals: WorkspaceProposalItem[];
  selection: WorkspaceSelection | null;
  activeReviewProposalId: string | null;
  reviewPortalRef: (node: HTMLDivElement | null) => void;
  onSelect: (next: WorkspaceSelection) => void;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
  onOpenFilesTab?: (() => void) | undefined;
  workspaceFileCount?: number | undefined;
  sourceFileCount?: number | undefined;
  codeApi?: CodeArtifactApi | undefined;
  approvalScope?: string | undefined;
  onArticleAction?: ((mode: 'create' | 'insert', output: WorkspaceOutputItem) => void) | undefined;
  onPromoteSkill?: ((output: WorkspaceOutputItem) => Promise<CodeArtifact | null>) | undefined;
}) {
  const [loaded, setLoaded] = useState<{ id: string; payload: PreviewLoadedPayload | null }>({ id: '', payload: null });

  const docProposals = proposals.filter(
    item => item.kind === 'document_edit' || item.kind === 'document_create',
  );
  const showingReview = !!activeReviewProposalId;

  const selectedOutput =
    selection?.kind === 'output'
      ? outputs.find(item => item.id === selection.id) ?? outputs[0] ?? null
      : !showingReview
        ? outputs[0] ?? null
        : null;

  const showSwitcher = docProposals.length > 0 || outputs.length > 1;
  const fallbackFileCount = sourceFileCount > 0 ? sourceFileCount : workspaceFileCount;

  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">
      {showSwitcher && (
        <div
          role="tablist"
          aria-label="产物列表"
          className="flex min-h-[42px] min-w-0 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-kb-line bg-kb-surface px-3 py-1.5"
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
                  onSelect({ kind: 'proposal', id: proposal.id });
                  onOpenProposalReview?.(proposal.id);
                }}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors pointer-coarse:min-h-11 ${
                  active
                    ? 'border-kb-primary/30 bg-kb-tint font-medium text-kb-tint-fg'
                    : 'border-kb-line bg-kb-subtle text-kb-fg-muted hover:text-kb-fg'
                }`}
              >
                <FilePenLine aria-hidden className="size-3.5 shrink-0" />
                <span className="max-w-44 truncate">{proposal.summary || '文章提案'}</span>
                <Badge tone={proposal.status === 'pending' ? 'warning' : proposal.status === 'applied' ? 'success' : 'neutral'}>
                  {proposalStatusLabels[proposal.status] ?? proposal.status}
                </Badge>
              </button>
            );
          })}
          {outputs.map(output => {
            const Icon = outputIcon(output);
            const active = !showingReview && selectedOutput?.id === output.id;
            return (
              <button
                key={`output:${output.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelect({ kind: 'output', id: output.id })}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors pointer-coarse:min-h-11 ${
                  active
                    ? 'border-kb-primary/30 bg-kb-tint font-medium text-kb-tint-fg'
                    : 'border-kb-line bg-kb-subtle text-kb-fg-muted hover:text-kb-fg'
                }`}
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="max-w-44 truncate">{output.title || output.fileName}</span>
                {output.sourceKind === 'explicit' && <Badge tone="primary">核心</Badge>}
              </button>
            );
          })}
        </div>
      )}

      {/* Always keep the ReviewHost portal container mounted so ProposalViewer can portal into it immediately */}
      <div
        ref={reviewPortalRef}
        className={showingReview ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden' : 'hidden'}
      />

      {!showingReview && (
        selectedOutput ? (
          <>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-kb-subtle/50 px-4 py-3">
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
                headerMeta={
                  <>
                    {!showSwitcher && (
                      <span className="min-w-0 truncate font-medium text-kb-fg" title={selectedOutput.workspacePath}>
                        {selectedOutput.relativePath}
                      </span>
                    )}
                    <span className="shrink-0 tabular-nums text-kb-fg-faint">
                      {formatAssetSize(selectedOutput.size)}
                    </span>
                    {!showSwitcher && selectedOutput.sourceKind === 'explicit' && (
                      <Badge tone="primary">核心</Badge>
                    )}
                  </>
                }
                onLoaded={payload => setLoaded({ id: selectedOutput.id, payload })}
              />
            </div>
            <OutputActionBar
              output={selectedOutput}
              loaded={loaded.id === selectedOutput.id ? loaded.payload : null}
              codeApi={codeApi}
              approvalScope={approvalScope}
              onArticleAction={onArticleAction}
              onPromoteSkill={onPromoteSkill}
            />
          </>
        ) : docProposals.length > 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <FilePenLine aria-hidden className="size-7 text-kb-fg-faint" />
            <p className="m-0 text-sm font-medium text-kb-fg">点击上方文章提案开始审阅</p>
            <p className="m-0 text-xs text-kb-fg-muted">在工作台核对完整差异与原生排版后再确认保存。</p>
          </div>
        ) : fallbackFileCount > 0 && onOpenFilesTab ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <div className="max-w-72 rounded-kb-card border border-kb-line bg-kb-subtle p-5 text-center">
              <FolderOpen aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
              <h3 className="m-0 text-[13px] font-medium text-kb-fg">本次任务暂无交付产物</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
                已将 {fallbackFileCount} 个工作区脚本与过程文件归档至「文件与终端」，可随时按需查阅。
              </p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={onOpenFilesTab}>
                查看工作区脚本与文件
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6">
            <div className="max-w-72 rounded-kb-card border border-kb-line bg-kb-subtle p-5 text-center">
              <Layers aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
              <h3 className="m-0 text-[13px] font-medium text-kb-fg">本次对话暂无任务产物</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
                当 Agent 生成图表、HTML 页面、表格或文章修改提案时，会在这里自动呈现并支持实时预览。
              </p>
            </div>
          </div>
        )
      )}
    </div>
  );
}

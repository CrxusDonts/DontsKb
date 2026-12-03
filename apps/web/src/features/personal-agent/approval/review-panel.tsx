import { Spinner } from '@dontskb/ui/kit/spinner';
import type { BackendComponents } from '@dontskb/api-client';
import { parseDiagramAttributes } from '@dontskb/editor';
import { Button } from '../cuelark/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../cuelark/tabs';
import { useEffect, useMemo, useState } from 'react';
import { assetAccess } from '../../assets/asset-access';
import { ArtifactReports } from '../proposals/artifact-reports';
import { NativeProposalContent, parseNativeProposal } from '../proposals/native-proposal-content';
import { proposalDiffStats } from '../proposals/proposal-diff';
import { DiffStatPills, ProposalDiffView } from '../proposals/proposal-diff-view';

type Detail = BackendComponents['schemas']['AgentProposalDetail'];
type Proposal = Detail['proposal'];
function attachmentIds(value: unknown): string[] {
  const ids = new Set<string>();
  function visit(node: unknown) {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [key, item] of Object.entries(node)) {
      if ((key === 'assetId' || key.endsWith('AssetId')) && typeof item === 'string' && item) ids.add(item);
      else visit(item);
    }
  }
  visit(value);
  return [...ids];
}
function diagramPreviewIds(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const node = value as { type?: unknown; attrs?: unknown; content?: unknown };
  const ids: string[] = [];
  if (node.type === 'diagram') {
    try {
      const { previewAssetId } = parseDiagramAttributes(node.attrs);
      if (previewAssetId) ids.push(previewAssetId);
    } catch {
      // Invalid native content is handled by the normal preview guard.
    }
  }
  if (Array.isArray(node.content)) node.content.forEach(child => ids.push(...diagramPreviewIds(child)));
  return ids;
}
export function ReviewPanel({
  proposal,
  detail,
  status,
  busy,
  onConfirm,
  onReject,
  onAdjust,
  onVerify,
  onClose,
  error,
  onReload,
  diagramBlockId,
}: {
  proposal: Proposal;
  detail: Detail | null;
  status: Proposal['status'];
  busy: boolean;
  onConfirm: () => void;
  onReject: () => void;
  onAdjust?: (() => void) | undefined;
  onVerify: () => void;
  onClose: () => void;
  error: string | null;
  onReload: () => void;
  diagramBlockId?: string | undefined;
}) {
  const [mode, setMode] = useState<'preview' | 'diff'>('preview');
  const [artifactReady, setArtifactReady] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [attachmentCheck, setAttachmentCheck] = useState<{ key: string; status: 'loading' | 'ready' | 'error' }>({
    key: '',
    status: 'loading',
  });
  const [attachmentAttempt, setAttachmentAttempt] = useState(0);
  const native = useMemo(
    () => parseNativeProposal(detail?.afterContent, diagramBlockId),
    [detail?.afterContent, diagramBlockId],
  );
  const beforeDiagram = useMemo(
    () => (diagramBlockId ? parseNativeProposal(detail?.beforeContent, diagramBlockId) : null),
    [detail?.beforeContent, diagramBlockId],
  );
  const attachments = useMemo(
    () => attachmentIds(diagramBlockId ? (native.status === 'valid' ? native.document : null) : detail?.afterContent),
    [detail?.afterContent, diagramBlockId, native],
  );
  const attachmentsKey = JSON.stringify(attachments);
  const attachmentState = attachmentCheck.key === attachmentsKey ? attachmentCheck.status : 'loading';
  useEffect(() => {
    const controller = new AbortController();
    if (!attachments.length) {
      setAttachmentCheck({ key: attachmentsKey, status: 'ready' });
      return () => controller.abort();
    }
    setAttachmentCheck({ key: attachmentsKey, status: 'loading' });
    const probe = async () => {
      for (const id of attachments) await assetAccess.probe(id, controller.signal);
    };
    void probe().then(
      () => {
        if (!controller.signal.aborted) setAttachmentCheck({ key: attachmentsKey, status: 'ready' });
      },
      () => {
        if (!controller.signal.aborted) setAttachmentCheck({ key: attachmentsKey, status: 'error' });
      },
    );
    return () => controller.abort();
  }, [attachments, attachmentsKey, attachmentAttempt]);
  const create = proposal.kind === 'document_create';
  const diffStats = useMemo(() => {
    if (!detail || diagramBlockId) return null;
    const before = create ? '' : `# ${detail.beforeTitle}\n\n${detail.beforeMarkdown}`;
    const after = `# ${detail.afterTitle}\n\n${detail.afterMarkdown}`;
    return proposalDiffStats(before, after);
  }, [detail, create, diagramBlockId]);
  const title = detail
    ? `${create ? '新建' : '修改'}《${create ? detail.afterTitle : detail.beforeTitle}》`
    : proposal.summary;
  return (
    <section aria-label="审阅文章" className="flex min-h-0 min-w-0 flex-1 flex-col bg-kb-paper text-kb-fg">
      <header className="flex shrink-0 items-center gap-2.5 border-b border-kb-line/70 bg-kb-paper px-4 py-2.5">
        <h2 className="m-0 min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</h2>
        <DiffStatPills stats={diffStats} />
        <Button variant="ghost" size="sm" onClick={onClose}>
          返回对话
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {status === 'conflicted' && (
          <p role="alert" className="text-kb-warning">
            文章已更新，此次修改尚未保存。{' '}
            <a className="text-kb-primary underline" href={`/documents/${proposal.targetId}`}>
              查看当前文章
            </a>
          </p>
        )}
        {status === 'executing' && (
          <p role="status" className="flex items-center gap-2 text-kb-fg-muted">
            <Spinner />
            正在处理…
          </p>
        )}
        {status === 'unknown' && (
          <p role="alert" className="text-kb-danger">
            结果尚未确认，原操作已保留。
          </p>
        )}
        {detail ? (
          <>
            {create ? (
              <main aria-label="审阅内容" className="min-w-0">
                <h3 className="m-0 mb-3 text-lg font-semibold">{detail.afterTitle}</h3>
                {native.status === 'valid' ? (
                  <NativeProposalContent
                    content={native.document}
                    label="候选正文预览"
                    onAvailabilityChange={setPreviewReady}
                  />
                ) : native.status === 'invalid' ? (
                  <p role="alert" className="text-kb-danger">
                    完整正文无法显示，请重新生成提案后再确认。
                  </p>
                ) : (
                  <pre className="whitespace-pre-wrap break-words font-kb-ui text-sm leading-7">
                    {detail.afterMarkdown}
                  </pre>
                )}
              </main>
            ) : (
              <Tabs value={mode} onValueChange={value => setMode(value as 'preview' | 'diff')}>
                <TabsList aria-label="审阅视图">
                  <TabsTrigger value="preview">{diagramBlockId ? '修改后' : '正文预览'}</TabsTrigger>
                  <TabsTrigger value="diff">{diagramBlockId ? '原图' : '查看差异'}</TabsTrigger>
                </TabsList>
                <TabsContent value="preview">
                  <main aria-label="审阅内容" className="min-w-0">
                    <h3 className="m-0 mb-3 text-lg font-semibold">{detail.afterTitle}</h3>
                    {native.status === 'valid' ? (
                      <NativeProposalContent
                        content={native.document}
                        label="候选正文预览"
                        onAvailabilityChange={setPreviewReady}
                      />
                    ) : native.status === 'invalid' ? (
                      <p role="alert" className="text-kb-danger">
                        完整正文无法显示，请重新生成提案后再确认。
                      </p>
                    ) : (
                      <pre className="whitespace-pre-wrap break-words font-kb-ui text-sm leading-7">
                        {detail.afterMarkdown}
                      </pre>
                    )}
                  </main>
                </TabsContent>
                <TabsContent value="diff">
                  <main aria-label="审阅内容" className="min-w-0">
                    {diagramBlockId ? (
                      beforeDiagram?.status === 'valid' ? (
                        <NativeProposalContent content={beforeDiagram.document} label="原图预览" />
                      ) : (
                        <p role="alert">原图暂时无法读取。</p>
                      )
                    ) : (
                      <ProposalDiffView
                        before={`# ${detail.beforeTitle}\n\n${detail.beforeMarkdown}`}
                        after={`# ${detail.afterTitle}\n\n${detail.afterMarkdown}`}
                      />
                    )}
                  </main>
                </TabsContent>
              </Tabs>
            )}
            {attachmentState === 'error' && (
              <div role="alert" className="text-kb-danger">
                附件无法读取，请重试。{' '}
                <Button size="sm" variant="ghost" onClick={() => setAttachmentAttempt(value => value + 1)}>
                  重新加载附件
                </Button>
              </div>
            )}
            {attachmentState === 'loading' && attachments.length > 0 && (
              <p role="status">
                <Spinner className="me-1.5 align-middle" />
                正在检查附件…
              </p>
            )}
            {!!detail.warnings.length && (
              <p role="alert" className="text-kb-warning">
                {detail.warnings.map(item => item.desc).join('；')}
              </p>
            )}
            {!!detail.artifacts?.length && (
              <ArtifactReports
                reports={detail.artifacts}
                previewInBody={native.status === 'valid'}
                onAvailabilityChange={setArtifactReady}
                compact
                bodyAssetIds={native.status === 'valid' ? diagramPreviewIds(native.document) : []}
              />
            )}
          </>
        ) : error ? (
          <div role="alert">
            <p>{error}</p>
            <Button size="sm" disabled={busy} onClick={onReload}>
              重新读取
            </Button>
          </div>
        ) : (
          <div role="status" aria-label="正在读取完整提案" className="space-y-2.5 py-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-5/6" />
            <Skeleton className="h-24 w-full rounded-[12px]" />
            <span className="sr-only">正在读取完整提案…</span>
          </div>
        )}
      </div>
      {error && detail && (
        <p role="alert" className="m-0 px-4 pt-3 text-sm text-kb-danger">
          {error}
        </p>
      )}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-kb-line/70 bg-kb-paper px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {onAdjust && (status === 'pending' || status === 'conflicted') && (
            <Button
              variant="ghost"
              size="sm"
              className="text-kb-fg-muted hover:text-kb-fg"
              disabled={busy}
              onClick={onAdjust}
            >
              {status === 'conflicted' ? '重新准备' : '让助手调整…'}
            </Button>
          )}
          {status === 'pending' && detail && (
            <Button
              variant="ghost"
              size="sm"
              className="text-kb-fg-muted hover:text-kb-danger"
              disabled={busy}
              onClick={onReject}
            >
              放弃提案
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {status === 'pending' && detail && (
            <Button
              loading={busy}
              aria-label={busy ? '正在处理…' : undefined}
              size="sm"
              variant="primary"
              disabled={
                busy ||
                native.status === 'invalid' ||
                (!!diagramBlockId && native.status !== 'valid') ||
                (native.status === 'valid' && !previewReady) ||
                attachmentState !== 'ready' ||
                (!!detail.artifacts?.length && !artifactReady)
              }
              onClick={onConfirm}
            >
              确认保存
            </Button>
          )}
          {status === 'unknown' && (
            <Button size="sm" disabled={busy} onClick={onVerify}>
              核实结果
            </Button>
          )}
        </div>
      </footer>
    </section>
  );
}

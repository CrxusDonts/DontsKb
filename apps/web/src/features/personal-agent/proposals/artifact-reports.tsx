import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { assetAccess } from '../../assets/asset-access';
import { useProtectedImage } from '../../assets/asset-content';

type Report = BackendComponents['schemas']['AgentArtifactReport'];
type Page = BackendComponents['schemas']['AgentArtifactPage'];
function ArtifactImage({
  page,
  onReady,
  hidden = false,
}: {
  page: Page;
  onReady: (id: string, ready: boolean) => void;
  hidden?: boolean;
}) {
  const image = useProtectedImage(page.assetId);
  useEffect(() => {
    if (image.error) onReady(page.assetId, false);
  }, [image.error, page.assetId, onReady]);
  return (
    <figure
      hidden={hidden && !image.error}
      className="m-0 min-w-0 rounded-kb-control border border-kb-line bg-kb-sidebar p-2.5"
    >
      <figcaption className="mb-2 text-xs text-kb-fg-muted">{page.name}</figcaption>
      {image.url ? (
        <img
          src={image.url}
          alt={page.name}
          className="max-h-96 max-w-full object-contain"
          onLoad={() => onReady(page.assetId, true)}
          onError={() => {
            image.onError(image.version);
            onReady(page.assetId, false);
          }}
        />
      ) : image.error ? (
        <Button size="sm" onClick={image.retry}>
          重新加载{page.name}
        </Button>
      ) : (
        <div role="status" aria-label="正在加载预览" className="space-y-2 py-2">
          <Skeleton className="h-32 w-full rounded-[10px]" />
          <span className="sr-only">正在加载预览…</span>
        </div>
      )}
    </figure>
  );
}
function ArtifactSource({ id, onFailure }: { id: string; onFailure: (failed: boolean) => void }) {
  const [state, setState] = useState<{ source?: string; error?: string; loading?: boolean }>({});
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  const load = () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setState({ loading: true });
    void assetAccess
      .load(id, request.signal)
      .then(async blob => {
        if (blob.size > 5 * 1024 * 1024) throw new Error('源码超出预览预算');
        const source = await blob.text();
        if (!request.signal.aborted) {
          setState({ source });
          onFailure(false);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) {
          setState({ error: '无法加载完整源码，请重试。' });
          onFailure(true);
        }
      });
  };
  return (
    <div className="min-w-0">
      {state.source === undefined && (
        <Button size="sm" disabled={state.loading} onClick={load}>
          {state.error ? '重新加载完整源码' : state.loading ? '正在加载源码…' : '查看完整源码'}
        </Button>
      )}
      {state.error && (
        <p role="alert" className="text-xs text-kb-danger">
          {state.error}
        </p>
      )}
      {state.source !== undefined && (
        <pre
          aria-label="完整作品源码"
          className="max-h-72 overflow-auto whitespace-pre rounded-kb-control border border-kb-line bg-kb-code-bg p-3 font-mono text-xs text-kb-code-fg"
        >
          {state.source}
        </pre>
      )}
    </div>
  );
}
export function ArtifactReports({
  reports,
  onAvailabilityChange,
  previewInBody = false,
  compact = false,
  bodyAssetIds = [],
}: {
  reports: Report[];
  onAvailabilityChange: (available: boolean) => void;
  previewInBody?: boolean;
  compact?: boolean;
  bodyAssetIds?: string[];
}) {
  const [images, setImages] = useState<Record<string, boolean>>({});
  const [sourceErrors, setSourceErrors] = useState<Record<string, boolean>>({});
  const onReady = useCallback(
    (id: string, ready: boolean) =>
      setImages(current => (current[id] === ready ? current : { ...current, [id]: ready })),
    [],
  );
  useEffect(() => {
    onAvailabilityChange(
      reports.every(
        report =>
          (report.status === 'ready' || report.status === 'bound') &&
          report.sourceAssetId !== null &&
          report.pages.every(page => images[page.assetId] === true) &&
          !sourceErrors[report.artifactId],
      ),
    );
  }, [reports, images, sourceErrors, onAvailabilityChange]);
  if (reports.length === 0) return null;
  return (
    <section aria-label="作品校验与完整预览" className="min-w-0 space-y-4 border-t border-kb-line pt-3">
      {reports.map(report => (
        <section key={`${report.artifactId}:${report.artifactVersion}`} className="min-w-0 space-y-3">
          {!(previewInBody && report.kind === 'mermaid') && (
            <div>
              <h4 className="m-0 text-sm font-medium">
                {report.kind === 'drawio'
                  ? 'draw.io 完整图源'
                  : report.kind === 'mermaid'
                    ? 'Mermaid 图形'
                    : 'HTML 作品'}
              </h4>
              {report.kind !== 'mermaid' && (
                <p className="m-0 text-xs text-kb-fg-muted">
                  {report.kind === 'drawio'
                    ? `整图替换 · 共 ${report.pages.length} 页`
                    : '仅做结构校验；在候选正文中主动运行隔离预览。'}
                </p>
              )}
            </div>
          )}
          {report.warnings.map(warning => (
            <p key={warning.code} className="m-0 text-xs text-kb-warning">
              {warning.desc}
            </p>
          ))}
          {report.issues.map(issue => (
            <p key={`${issue.code}:${issue.path}`} role="alert" className="text-xs text-kb-danger">
              {issue.path}：{issue.message}
            </p>
          ))}
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {report.pages.map((page, index) => (
              <ArtifactImage
                key={page.assetId}
                page={page}
                onReady={onReady}
                hidden={
                  previewInBody &&
                  (report.kind === 'mermaid' ||
                    (compact && report.kind === 'drawio' && index === 0 && bodyAssetIds.includes(page.assetId)))
                }
              />
            ))}
          </div>
          {report.sourceAssetId && (
            <ArtifactSource
              id={report.sourceAssetId}
              onFailure={failed => setSourceErrors(current => ({ ...current, [report.artifactId]: failed }))}
            />
          )}
          {!compact && (
            <details className="kb-disclosure text-xs text-kb-fg-muted">
              <summary className="cursor-pointer">校验记录</summary>
              <p className="break-all">
                版本 {report.artifactVersion} · {report.rendererVersion}
                <br />
                源码 SHA-256：{report.sourceHash}
              </p>
            </details>
          )}
        </section>
      ))}
    </section>
  );
}

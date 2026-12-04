import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Check, ChevronRight, Code2, Copy, Layers, Shield } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { assetAccess } from '../../assets/asset-access';
import { useProtectedImage } from '../../assets/asset-content';
import { Badge } from '../cuelark/badge';

type Report = BackendComponents['schemas']['AgentArtifactReport'];
type Page = BackendComponents['schemas']['AgentArtifactPage'];

function isInformationalWarning(warning: { code: string; desc: string }): boolean {
  return (
    warning.code === 'HTML_EXTERNAL_RESOURCES_DISABLED' ||
    warning.code === 'HTML_STRUCTURE_ONLY' ||
    warning.desc === '该作品声明禁用外部资源，隔离预览会阻止网络依赖。' ||
    warning.desc === '仅校验结构，未执行脚本'
  );
}

function reportHasBlockingIssue(report: Report): boolean {
  if (!['ready', 'bound'].includes(report.status) || report.sourceAssetId === null || report.issues.length > 0) {
    return true;
  }
  return report.warnings.some(warning => !isInformationalWarning(warning));
}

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
      className="m-0 min-w-0 rounded-kb-control border border-kb-line bg-kb-paper p-2.5"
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
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const copyTimer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      controller.current?.abort();
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const toggle = () => {
    if (state.source !== undefined) {
      setExpanded(prev => !prev);
      return;
    }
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
          setExpanded(true);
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

  const copySource = async () => {
    if (state.source === undefined) return;
    try {
      await navigator.clipboard?.writeText(state.source);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" busy={!!state.loading} onClick={toggle}>
          <Code2 aria-hidden />
          {state.error ? '重新加载完整源码' : state.source !== undefined && expanded ? '收起源码' : '查看完整源码'}
        </Button>
        {state.source !== undefined && (
          <Button size="sm" variant="ghost" onClick={() => void copySource()}>
            {copied ? <Check aria-hidden className="text-kb-success" /> : <Copy aria-hidden />}
            {copied ? '已复制' : '复制源码'}
          </Button>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-xs text-kb-danger">
          {state.error}
        </p>
      )}
      {state.source !== undefined && expanded && (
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
  proposalStatus,
}: {
  reports: Report[];
  onAvailabilityChange: (available: boolean) => void;
  previewInBody?: boolean;
  compact?: boolean;
  bodyAssetIds?: string[];
  proposalStatus?: string | undefined;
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

  const hasVisibleAlert = useMemo(
    () =>
      reports.some(report => {
        if (
          reportHasBlockingIssue(report) ||
          sourceErrors[report.artifactId] ||
          report.pages.some(page => images[page.assetId] === false)
        ) {
          return true;
        }
        if (report.kind === 'drawio') {
          return report.pages.some(
            (page, index) => !(previewInBody && compact && index === 0 && bodyAssetIds.includes(page.assetId)),
          );
        }
        return false;
      }),
    [reports, sourceErrors, images, previewInBody, compact, bodyAssetIds],
  );

  const [expanded, setExpanded] = useState(() => !compact || hasVisibleAlert);
  useEffect(() => {
    if (!compact || hasVisibleAlert) setExpanded(true);
  }, [compact, hasVisibleAlert]);

  if (reports.length === 0) return null;

  const isApplied = proposalStatus === 'applied';
  const cards = (
    <div className={compact ? 'space-y-3 border-t border-kb-line/70 px-3 py-3' : 'space-y-4'}>
      {reports.map((report, reportIndex) => {
        const heading =
          report.kind === 'drawio'
            ? 'draw.io 完整图源'
            : report.kind === 'mermaid'
              ? 'Mermaid 图形'
              : 'HTML 作品';
        const numberedHeading = reports.length > 1 ? `#${reportIndex + 1} ${heading}` : heading;
        const blockingWarnings = compact
          ? report.warnings.filter(w => !isInformationalWarning(w))
          : report.warnings;
        const infoWarnings =
          compact && !isApplied ? report.warnings.filter(isInformationalWarning) : [];
        return (
          <section
            key={`${report.artifactId}:${report.artifactVersion}`}
            className={
              compact
                ? 'min-w-0 space-y-2.5 rounded-kb-control border border-kb-line bg-kb-surface p-3'
                : 'min-w-0 space-y-3'
            }
          >
            {!(previewInBody && report.kind === 'mermaid') && (
              <div>
                <h4 className="m-0 text-sm font-medium">{numberedHeading}</h4>
                {report.kind !== 'mermaid' && !compact && (
                  <p className="m-0 text-xs text-kb-fg-muted">
                    {report.kind === 'drawio'
                      ? `整图替换 · 共 ${report.pages.length} 页`
                      : '仅做结构校验；在候选正文中主动运行隔离预览。'}
                  </p>
                )}
                {report.kind === 'drawio' && compact && (
                  <p className="m-0 text-xs text-kb-fg-muted">整图替换 · 共 {report.pages.length} 页</p>
                )}
              </div>
            )}
            {blockingWarnings.map(warning => (
              <p key={warning.code} className="m-0 text-xs text-kb-warning">
                {warning.desc}
              </p>
            ))}
            {infoWarnings.map(warning => (
              <p key={warning.code} className="m-0 flex items-center gap-1.5 text-[11.5px] text-kb-fg-muted">
                <Shield aria-hidden className="size-3 shrink-0 text-kb-fg-faint" />
                <span>{warning.desc}</span>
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
        );
      })}
    </div>
  );

  if (!compact) {
    return (
      <section aria-label="附带作品与预览" className="min-w-0 space-y-4 border-t border-kb-line pt-3">
        {cards}
      </section>
    );
  }

  return (
    <section aria-label="附带作品" className="min-w-0 rounded-kb-card border border-kb-line bg-kb-panel">
      {/* Keep hidden image probes mounted even while collapsed so approval guards stay accurate */}
      {!expanded && (
        <div hidden aria-hidden>
          {reports.flatMap(report =>
            report.pages.map(page => <ArtifactImage key={page.assetId} page={page} onReady={onReady} hidden />),
          )}
        </div>
      )}
      <details
        open={expanded}
        onToggle={event => setExpanded(event.currentTarget.open)}
        className="group min-w-0"
      >
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-kb-card px-3 py-2 text-xs text-kb-fg hover:bg-kb-subtle/60 [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted transition-transform group-open:rotate-90" />
          <Layers aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
          <span className="font-medium">附带作品 ({reports.length})</span>
          <Badge
            className="ms-auto"
            variant={hasVisibleAlert ? 'warning' : isApplied ? 'neutral' : 'success'}
          >
            {hasVisibleAlert ? '需处理' : isApplied ? '已附带' : '全部就绪'}
          </Badge>
        </summary>
        {expanded && cards}
      </details>
    </section>
  );
}

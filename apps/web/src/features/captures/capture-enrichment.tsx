import type { components, createApiClient } from '@dontskb/api-client';
import { SparkleIcon } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { captureKeys } from './capture-api';
export type CaptureEnrichment = components['schemas']['CaptureEnrichmentDto'];
export type EnrichmentStatus = CaptureEnrichment['status'];
export const enrichmentLabels: Record<EnrichmentStatus, string> = {
  pending: '等待 AI 处理',
  extracting: '正在提取正文',
  summarizing: '正在生成摘要',
  ready: 'AI 摘要已就绪',
  unavailable: 'AI 处理未完成',
  skipped: '暂未处理图片',
};
const errors: Record<string, string> = {
  network_unconfigured: '请先在设置中启用联网并配置 Tavily，再重试提取正文。',
  extraction_failed: '暂时无法读取这个网页，可能需要登录或不允许提取。原始链接已保留。',
  session_revoked: '原来的登录会话已结束。重新登录后可重试处理。',
  capture_trashed: '卡片回收时已停止 AI 处理。恢复后可以重试。',
  agent_unavailable: '原来的 AI 对话已不可用，可以重新处理这张卡片。',
  interrupted: '后台任务已中断，可以继续处理。',
  agent_failed: 'AI 暂时无法完成处理。请检查模型设置，稍后重试。',
  incomplete_result: 'AI 尚未满足任务完成条件，可以重试处理。',
  missing_result: 'AI 未交付有效的摘要，可以重试。',
  invalid_result: 'AI 返回的结果不完整，可以重试。',
  image_unsupported: '图片已保存，本阶段暂不自动识别图片内容。',
};
export const enrichmentActive = (status: EnrichmentStatus | undefined) =>
  status === 'pending' || status === 'extracting' || status === 'summarizing';
export interface CaptureEnrichmentApi {
  get(id: string, signal: AbortSignal): Promise<CaptureEnrichment | null>;
  retry(id: string, clientOperationId: string): Promise<CaptureEnrichment>;
}
export function createCaptureEnrichmentApi(client: ReturnType<typeof createApiClient>): CaptureEnrichmentApi {
  return {
    async get(id, signal) {
      const { data } = await client.GET('/api/v1/captures/{id}/enrichment', { params: { path: { id } }, signal });
      if (!data) throw new Error('暂时无法加载 AI 处理结果。');
      return data.enrichment;
    },
    async retry(id, clientOperationId) {
      const { data, response } = await client.POST('/api/v1/captures/{id}/enrichment/retry', {
        params: { path: { id } },
        body: { clientOperationId },
      });
      if (!data)
        throw new Error(response.status === 409 ? '处理已开始，请刷新后查看。' : '尚未确认重试结果，请再次重试。');
      return data;
    },
  };
}
export function CaptureEnrichmentPanel({
  id,
  trashed = false,
  api: override,
}: {
  id: string;
  trashed?: boolean;
  api?: CaptureEnrichmentApi;
}) {
  const client = useApiClient();
  const cache = useQueryClient();
  const api = useMemo(() => override ?? createCaptureEnrichmentApi(client), [client, override]);
  const state = useQuery({
    queryKey: ['captures', 'enrichment', id],
    queryFn: ({ signal }) => api.get(id, signal),
    refetchOnWindowFocus: false,
    refetchInterval: query => (!trashed && enrichmentActive(query.state.data?.status) ? 3000 : false),
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const operation = useRef<string | null>(null);
  const item = state.data;
  async function retry() {
    if (busy) return;
    setBusy(true);
    setError(null);
    operation.current ??= crypto.randomUUID();
    try {
      await api.retry(id, operation.current);
      operation.current = null;
      await cache.invalidateQueries({ queryKey: captureKeys.detail(id) });
      await state.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="AI 处理" className="space-y-4 rounded-xl border border-solid border-subtle bg-panel p-5">
      <header className="flex items-center justify-between gap-3">
        <h2 className="m-0 flex items-center gap-2 text-sm font-medium">
          <SparkleIcon size={18} className="text-accent" aria-hidden="true" />
          AI 处理
        </h2>
        <span className="text-xs text-muted" role="status">
          {state.isPending ? '正在读取处理状态' : item ? enrichmentLabels[item.status] : '尚未处理'}
        </span>
      </header>
      {state.error ? (
        <div className="text-sm text-muted" role="alert">
          {state.error.message}{' '}
          <Button variant="ghost" onClick={() => void state.refetch()}>
            重新加载
          </Button>
        </div>
      ) : null}
      {item?.result && item.status === 'ready' ? (
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 mt-0 text-xs font-medium text-muted">AI 摘要</h3>
            <p className="m-0 whitespace-pre-wrap text-sm leading-7">{item.result.summary}</p>
          </div>
          <div>
            <h3 className="mb-2 mt-0 text-xs font-medium text-muted">整理建议</h3>
            <ul className="m-0 space-y-2 pl-5 text-sm leading-6">
              {item.result.suggestions.map((suggestion, index) => (
                <li key={`${index}:${suggestion}`}>{suggestion}</li>
              ))}
            </ul>
          </div>
          {item.result.limitations ? (
            <p className="m-0 text-xs leading-6 text-muted">{item.result.limitations}</p>
          ) : null}
          <p className="m-0 text-xs text-muted">AI 建议仅供参考，关联、生成页面和归档仍由你确认。</p>
        </div>
      ) : null}
      {item?.body ? (
        <details className="rounded-lg border border-solid border-subtle p-3" aria-label="提取的网页正文">
          <summary className="cursor-pointer text-sm font-medium">
            网页正文{item.body.truncated ? ' · 已截断' : ''}
          </summary>
          <p className="mb-3 mt-3 text-xs leading-6 text-muted">
            Tavily 提取于 {new Date(item.body.fetchedAt).toLocaleString('zh-CN')}。
            {item.body.truncated
              ? '保留前 40,000 字符，摘要基于保留部分。'
              : '提取内容可能省略网页中的图片或交互内容。'}
          </p>
          <a
            className="text-xs text-accent [overflow-wrap:anywhere]"
            href={item.body.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            查看来源网页
          </a>
          <p className="mb-0 mt-4 whitespace-pre-wrap text-sm leading-7 [overflow-wrap:anywhere]">{item.body.text}</p>
        </details>
      ) : null}
      {enrichmentActive(item?.status) ? (
        <p className="m-0 text-xs leading-6 text-muted">
          {trashed ? '卡片已回收，后台结果不再更新。' : '原材料已保存，处理结果会自动更新。你可以继续整理其他卡片。'}
        </p>
      ) : null}
      {item?.errorCode ? (
        <p className="m-0 text-sm leading-6 text-muted">{errors[item.errorCode] ?? '处理尚未完成，原材料已保留。'}</p>
      ) : null}
      {!state.isPending && !state.error && !trashed && (!item || item.status === 'unavailable') ? (
        <Button variant="secondary" disabled={busy} onClick={() => void retry()}>
          {busy ? '正在请求处理…' : item ? '重试 AI 处理' : '开始 AI 处理'}
        </Button>
      ) : null}
      {error ? (
        <p className="m-0 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

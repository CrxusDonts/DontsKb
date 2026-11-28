import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { AlignLeft, ExternalLink, FileText, Globe, Inbox, Plug, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PersonalAgentApi } from '../personal-agent-api';

export type MaterialCard = BackendComponents['schemas']['AgentMaterialCard'];
export type MaterialCardKind = BackendComponents['schemas']['AgentMaterialCardKind'];

type Page = Awaited<ReturnType<PersonalAgentApi['material']>>;
type State =
  | { kind: 'loading' | 'initial_error' }
  | { kind: 'ready' | 'empty' | 'loading_more' | 'more_error'; page: Page; text: string };

export function safeHttpUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function materialCardIcon(material: {
  card?: MaterialCard | null | undefined;
  captureId?: string | null | undefined;
  externalSource?: string | null | undefined;
  title?: string | null | undefined;
}) {
  switch (material.card?.kind) {
    case 'document':
      return FileText;
    case 'capture':
      return Inbox;
    case 'web_search':
      return Search;
    case 'web_page':
      return Globe;
    case 'mcp':
      return Plug;
    case 'text':
      return AlignLeft;
    default:
      if (material.captureId) return Inbox;
      if (material.externalSource) {
        return material.title?.includes('搜索') ? Search : Globe;
      }
      return FileText;
  }
}

export function hasMaterialCardContent(card: MaterialCard | null | undefined): card is MaterialCard {
  if (!card) return false;
  return Boolean(
    card.subtitle?.trim() || card.summary?.trim() || safeHttpUrl(card.url) || (card.items && card.items.length > 0),
  );
}

export function MaterialCardView({
  card,
  rawText,
  hasMore,
}: {
  card: MaterialCard;
  rawText: string;
  hasMore: boolean;
}) {
  const Icon = materialCardIcon({ card });
  const subtitle = card.subtitle?.trim() || undefined;
  const summary = card.summary?.trim() || undefined;
  const primaryUrl = safeHttpUrl(card.url);
  const items = card.items ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
      {(subtitle || primaryUrl) && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-kb-fg-muted">
            <Icon aria-hidden className="size-3.5 shrink-0" />
            {subtitle && <span className="truncate font-medium">{subtitle}</span>}
          </div>
          {primaryUrl && (
            <a
              href={primaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-kb-control px-2 py-1 text-xs text-kb-primary hover:bg-kb-tint hover:underline"
            >
              <span>打开链接</span>
              <ExternalLink aria-hidden className="size-3" />
            </a>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5 text-sm leading-6">
        {summary && (
          <section className="rounded-kb-card bg-kb-subtle/65 p-3.5">
            <p className="m-0 whitespace-pre-wrap break-words text-sm leading-7 text-kb-fg">{summary}</p>
          </section>
        )}

        {items.length > 0 && (
          <ul aria-label="来源条目" className="m-0 list-none space-y-2.5 p-0">
            {items.map((item, index) => {
              const itemUrl = safeHttpUrl(item.url);
              const domain = item.domain?.trim() || undefined;
              const title = item.title?.trim() || undefined;
              const snippet = item.snippet?.trim() || undefined;
              if (!itemUrl && !domain && !title && !snippet) return null;
              return (
                <li
                  key={`${itemUrl ?? domain ?? title ?? 'item'}-${index}`}
                  className="rounded-kb-card bg-kb-surface p-3.5 shadow-kb-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {domain && (
                        <div className="flex items-center gap-1.5 text-xs text-kb-fg-muted">
                          <Globe aria-hidden className="size-3.5 shrink-0" />
                          <span className="truncate font-medium">{domain}</span>
                        </div>
                      )}
                      {title && (
                        <p
                          className={`m-0 ${domain ? 'mt-1' : ''} break-words text-sm font-medium leading-snug text-kb-fg`}
                        >
                          {title}
                        </p>
                      )}
                    </div>
                    {itemUrl && (
                      <a
                        href={itemUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-kb-control px-2 py-1 text-xs text-kb-primary hover:bg-kb-tint hover:underline"
                      >
                        <span>打开原网页</span>
                        <ExternalLink aria-hidden className="size-3" />
                      </a>
                    )}
                  </div>
                  {snippet && (
                    <p className="m-0 mt-2 whitespace-pre-wrap break-words text-[13px] leading-6 text-kb-fg-muted">
                      {snippet}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {rawText && (
          <details className="overflow-hidden rounded-kb-control border border-kb-line bg-kb-sidebar">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-kb-fg-muted hover:text-kb-fg">
              查看冻结原文
            </summary>
            <pre
              aria-label="冻结原文"
              className="m-0 max-h-80 overflow-auto border-t border-kb-line bg-kb-paper p-3 whitespace-pre-wrap break-words font-mono text-xs leading-6 text-kb-fg"
            >
              {rawText}
            </pre>
          </details>
        )}

        {hasMore && (
          <p className="m-0 text-xs text-kb-fg-faint">
            当前仅展示已读取的前段内容，点击下方按钮可继续加载剩余冻结原文。
          </p>
        )}
      </div>
    </div>
  );
}

export function MaterialViewer({
  taskId,
  materialId,
  read,
  close,
}: {
  taskId: string;
  materialId: string;
  read: PersonalAgentApi['material'];
  close: () => void;
}) {
  const trigger = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const owner = useRef({ taskId, materialId, read });
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const current = ++request.current;
    owner.current = { taskId, materialId, read };
    const abort = new AbortController();
    controller.current = abort;
    setState({ kind: 'loading' });
    void read(taskId, materialId, 0, abort.signal)
      .then(value => {
        if (request.current === current)
          setState({ kind: value.text ? 'ready' : 'empty', page: value, text: value.text });
      })
      .catch(() => {
        if (request.current === current) setState({ kind: 'initial_error' });
      });
    return () => {
      request.current++;
      controller.current?.abort();
    };
  }, [taskId, materialId, read, retry]);

  async function more() {
    if (!('page' in state) || state.page.nextOffset === undefined || state.kind === 'loading_more') return;
    const previous = state;
    const offset = state.page.nextOffset;
    const current = ++request.current;
    const abort = new AbortController();
    controller.current = abort;
    setState({ ...previous, kind: 'loading_more' });
    try {
      const value = await read(taskId, materialId, offset, abort.signal);
      if (request.current !== current) return;
      if (
        value.offset !== offset ||
        value.material.id !== previous.page.material.id ||
        value.material.revision !== previous.page.material.revision ||
        value.material.sha256 !== previous.page.material.sha256
      )
        throw new Error('Material version changed');
      const text = previous.text + value.text;
      setState({ kind: text ? 'ready' : 'empty', page: value, text });
    } catch {
      if (request.current === current) setState({ ...previous, kind: 'more_error' });
    }
  }

  const visible: State =
    owner.current.taskId === taskId && owner.current.materialId === materialId && owner.current.read === read
      ? state
      : { kind: 'loading' };
  const content = 'page' in visible ? visible : null;
  const card = content ? (content.page.card ?? content.page.material.card ?? null) : null;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="lg"
        onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
        }}
      >
        <div>
          <DialogTitle>{content?.page.material.title ?? '读取材料'}</DialogTitle>
          <DialogDescription>{content ? '任务开始时的材料版本' : '查看任务使用的材料'}</DialogDescription>
        </div>
        {visible.kind === 'loading' ? (
          <div role="status" aria-label="正在读取" className="space-y-2 py-2">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-5/6" />
            <Skeleton className="h-3.5 w-2/3" />
            <span className="sr-only">正在读取…</span>
          </div>
        ) : null}
        {visible.kind === 'initial_error' ? (
          <>
            <p role="alert" className="text-sm">
              无法加载这份材料
            </p>
            <Button onClick={() => setRetry(value => value + 1)}>重试</Button>
          </>
        ) : null}
        {content ? (
          <>
            {hasMaterialCardContent(card) ? (
              <MaterialCardView card={card} rawText={content.text} hasMore={content.page.nextOffset !== undefined} />
            ) : content.text ? (
              <pre className="min-h-0 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-7">
                {content.text}
              </pre>
            ) : (
              <p className="text-sm text-kb-fg-muted">这份材料暂无可显示内容</p>
            )}
            {visible.kind === 'loading_more' ? (
              <div role="status" aria-label="正在读取更多内容" className="space-y-2 py-1">
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-3.5 w-1/2" />
                <span className="sr-only">正在读取…</span>
              </div>
            ) : null}
            {visible.kind === 'more_error' ? (
              <p role="alert" className="text-sm">
                剩余内容未能加载
              </p>
            ) : null}
            {content.page.nextOffset !== undefined && visible.kind !== 'loading_more' ? (
              <Button onClick={() => void more()}>{visible.kind === 'more_error' ? '重试' : '继续读取材料'}</Button>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

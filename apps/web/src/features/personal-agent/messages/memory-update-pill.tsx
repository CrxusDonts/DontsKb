import { BackendApiError } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../cuelark/badge';
import { Button } from '../cuelark/button';
import { Popover, PopoverContent, PopoverTrigger } from '../cuelark/popover';
import { AgentInternalLink } from '../navigation';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { MemoryUpdateEvent, MemoryUpdateItem } from '../runtime/task-stream';

export interface ResolvedMemoryReceiptItem {
  entryKey: string;
  itemKey: string;
  source: MemoryUpdateEvent['source'];
  item: MemoryUpdateItem;
}

const ACTION_META: Record<
  MemoryUpdateItem['action'],
  { label: string; variant: 'success' | 'primary' | 'warning' }
> = {
  saved: { label: '新增', variant: 'success' },
  updated: { label: '更新', variant: 'primary' },
  forgotten: { label: '遗忘', variant: 'warning' },
};

const SOURCE_LABEL: Record<MemoryUpdateEvent['source'], string> = {
  tool: '对话保存',
  background: '自动提炼',
};

function resolveMemorySettingsHref(): string {
  const path =
    typeof window !== 'undefined' && window.location.pathname && window.location.pathname !== '/'
      ? window.location.pathname
      : '/agent';
  return `/settings?section=agent&tab=memory&returnTo=${encodeURIComponent(path)}`;
}

function readErrorStatus(error: unknown): number | null {
  if (error instanceof BackendApiError) return error.status;
  if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number') {
    return error.status;
  }
  return null;
}

function itemStateKey(item: Pick<MemoryUpdateItem, 'id' | 'revision'>): string {
  return `${item.id}:${item.revision}`;
}

function formatSingleLabel(source: MemoryUpdateEvent['source'], item: MemoryUpdateItem): string {
  const topic = item.topic.trim();
  const suffix = topic ? ` · ${topic}` : '';
  if (item.action === 'forgotten') return `已遗忘${suffix}`;
  if (source === 'background') {
    return item.action === 'updated' ? `已自动更新${suffix}` : `已自动记住${suffix}`;
  }
  return item.action === 'updated' ? `已更新记忆${suffix}` : `已记住${suffix}`;
}

export function buildMemoryPillSummary(
  entries: readonly ResolvedMemoryReceiptItem[],
  localRevoked: ReadonlySet<string>,
): { label: string; allRevoked: boolean } {
  const activeEntries = entries.filter(entry => entry.item.revoked !== true && !localRevoked.has(entry.itemKey));
  if (activeEntries.length === 0) {
    return { label: '已撤销记忆变更', allRevoked: true };
  }
  if (activeEntries.length === 1) {
    const only = activeEntries[0]!;
    return { label: formatSingleLabel(only.source, only.item), allRevoked: false };
  }
  const hasBackground = activeEntries.some(entry => entry.source === 'background');
  return {
    label: hasBackground ? `已自动更新 ${activeEntries.length} 条记忆` : `已更新 ${activeEntries.length} 条记忆`,
    allRevoked: false,
  };
}

export interface MemoryUpdatePillProps {
  events: readonly MemoryUpdateEvent[];
  revokeMemory?: PersonalAgentApi['revokeMemory'] | undefined;
  onRevoked?: ((memoryId: string, revision: number) => void) | undefined;
  className?: string | undefined;
}

export function MemoryUpdatePill({ events, revokeMemory, onRevoked, className }: MemoryUpdatePillProps) {
  const [open, setOpen] = useState(false);
  const [revokingKeys, setRevokingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [localRevokedKeys, setLocalRevokedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [staleKeys, setStaleKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [itemHints, setItemHints] = useState<Record<string, { message: string; tone: 'muted' | 'danger' }>>({});

  const entries = useMemo<ResolvedMemoryReceiptItem[]>(() => {
    const list: ResolvedMemoryReceiptItem[] = [];
    for (let eventIdx = 0; eventIdx < events.length; eventIdx++) {
      const event = events[eventIdx]!;
      for (let itemIdx = 0; itemIdx < event.items.length; itemIdx++) {
        const item = event.items[itemIdx]!;
        list.push({
          entryKey: `${eventIdx}:${item.id}:${item.revision}:${itemIdx}`,
          itemKey: itemStateKey(item),
          source: event.source,
          item,
        });
      }
    }
    return list;
  }, [events]);

  if (entries.length === 0) return null;

  const { label, allRevoked } = buildMemoryPillSummary(entries, localRevokedKeys);
  const settingsHref = resolveMemorySettingsHref();

  async function handleRevoke(entry: ResolvedMemoryReceiptItem) {
    if (!revokeMemory || revokingKeys.has(entry.itemKey)) return;
    const { item, itemKey } = entry;
    setRevokingKeys(previous => new Set([...previous, itemKey]));
    setItemHints(previous => {
      if (!(itemKey in previous)) return previous;
      const next = { ...previous };
      delete next[itemKey];
      return next;
    });
    try {
      await revokeMemory(item.id, crypto.randomUUID(), item.revision);
      setLocalRevokedKeys(previous => new Set([...previous, itemKey]));
      onRevoked?.(item.id, item.revision);
    } catch (error) {
      const status = readErrorStatus(error);
      if (status === 404) {
        setLocalRevokedKeys(previous => new Set([...previous, itemKey]));
        onRevoked?.(item.id, item.revision);
        setItemHints(previous => ({
          ...previous,
          [itemKey]: { message: '该记忆已不存在，已同步为已撤销。', tone: 'muted' },
        }));
      } else if (status === 409) {
        setStaleKeys(previous => new Set([...previous, itemKey]));
        setItemHints(previous => ({
          ...previous,
          [itemKey]: { message: '该记忆已有新版本，请前往「管理记忆」操作。', tone: 'muted' },
        }));
      } else {
        setItemHints(previous => ({
          ...previous,
          [itemKey]: { message: '撤销失败，请稍后重试。', tone: 'danger' },
        }));
      }
    } finally {
      setRevokingKeys(previous => {
        if (!previous.has(itemKey)) return previous;
        const next = new Set(previous);
        next.delete(itemKey);
        return next;
      });
    }
  }

  return (
    <div className={cn('mt-1 flex min-w-0 items-center', className)} data-slot="memory-update-pill">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`长期记忆更新：${label}`}
            className={cn(
              'inline-flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-full border-[0.5px] border-kb-hairline bg-kb-well/55 px-2.5 text-[11.5px] font-normal text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:outline-none',
              allRevoked && 'text-kb-fg-muted line-through opacity-65 decoration-kb-ink-3/70',
            )}
          >
            <Sparkles aria-hidden="true" className="size-3! shrink-0 text-kb-ink-3" />
            <span className="min-w-0 truncate">{label}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-80 max-w-[min(22rem,calc(100vw-2rem))] overflow-hidden p-0"
        >
          <div className="flex items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline px-3.5 py-2.5">
            <span className="text-[12.5px] font-medium text-kb-ink">长期记忆更新</span>
            <AgentInternalLink
              href={settingsHref}
              onClick={() => setOpen(false)}
              className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium text-kb-ink-2 transition-colors hover:text-kb-ink hover:underline"
            >
              管理记忆
              <ArrowUpRight aria-hidden="true" className="size-3!" />
            </AgentInternalLink>
          </div>
          <ul className="m-0 max-h-72 list-none divide-y divide-kb-hairline overflow-y-auto p-0">
            {entries.map(entry => {
              const { item, source, itemKey } = entry;
              const isRevoked = item.revoked === true || localRevokedKeys.has(itemKey);
              const isStale = staleKeys.has(itemKey);
              const isRevoking = revokingKeys.has(itemKey);
              const actionMeta = ACTION_META[item.action];
              const hint = itemHints[itemKey];
              const topicLabel = item.topic.trim() || '长期记忆';

              return (
                <li key={entry.entryKey} className="space-y-1.5 px-3.5 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[12.5px] font-medium leading-snug text-kb-ink break-words [overflow-wrap:anywhere]">
                        {topicLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="neutral" size="sm">
                          {SOURCE_LABEL[source]}
                        </Badge>
                        <Badge variant={actionMeta.variant} size="sm">
                          {actionMeta.label}
                        </Badge>
                      </div>
                    </div>
                    {item.action !== 'forgotten' &&
                      (isRevoked ? (
                        <Badge variant="outline" size="sm" className="shrink-0 text-kb-fg-muted">
                          已撤销
                        </Badge>
                      ) : isStale ? (
                        <Badge variant="outline" size="sm" className="shrink-0 text-kb-fg-muted">
                          已变更
                        </Badge>
                      ) : revokeMemory ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          loading={isRevoking}
                          disabled={isRevoking}
                          aria-label={`撤销记忆：${topicLabel}`}
                          className="h-6 shrink-0 px-2 text-[11.5px] text-kb-ink-2 hover:text-kb-danger"
                          onClick={() => void handleRevoke(entry)}
                        >
                          撤销
                        </Button>
                      ) : null)}
                  </div>
                  <p
                    className={cn(
                      'm-0 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-kb-ink-2',
                      isRevoked && 'line-through opacity-60',
                    )}
                  >
                    {item.content}
                  </p>
                  {hint && (
                    <p
                      role={hint.tone === 'danger' ? 'alert' : 'status'}
                      className={cn(
                        'm-0 text-[11px] leading-snug',
                        hint.tone === 'danger' ? 'text-kb-danger' : 'text-kb-fg-muted',
                      )}
                    >
                      {hint.message}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}

import { cn } from '@dontskb/ui/kit/cn';
import { QueryClientContext } from '@tanstack/react-query';
import { Check, FileText, Inbox, LoaderCircle, Sparkles } from 'lucide-react';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type AgentSkillSummary, type AgentSkillsApi, agentSkillsQueryKey } from '../skills/agent-skills-api';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import type { SearchAttachments } from './attachment-picker';

const skillsApiIds = new WeakMap<AgentSkillsApi, number>();
let nextSkillsApiId = 1;

function getSkillsApiId(api: AgentSkillsApi): number {
  let id = skillsApiIds.get(api);
  if (!id) {
    id = nextSkillsApiId++;
    skillsApiIds.set(api, id);
  }
  return id;
}

export interface QuickMenuTrigger {
  mode: 'mention' | 'skill';
  start: number;
  end: number;
  query: string;
}

export type QuickMenuItem =
  | {
      kind: 'page';
      id: string;
      title: string;
      snippet?: string | undefined;
      attached: boolean;
    }
  | {
      kind: 'capture';
      id: string;
      title: string;
      snippet?: string | undefined;
      attached: boolean;
    }
  | {
      kind: 'skill';
      id: string;
      name: string;
      description: string;
      builtin?: boolean | undefined;
      attached: boolean;
    };

const MENTION_PATTERN = /(^|[^A-Za-z0-9._-])@([^\s@\n]{0,60})$/;
const SKILL_PATTERN = /(^|[^A-Za-z0-9._/:-])\/([^\s/\n]{0,60})$/;

export function detectQuickMenuTrigger(
  text: string,
  caret: number,
  capabilities: { mention: boolean; skill: boolean },
): QuickMenuTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const beforeCaret = text.slice(0, safeCaret);

  if (capabilities.skill) {
    const slashMatch = SKILL_PATTERN.exec(beforeCaret);
    if (slashMatch) {
      const start = slashMatch.index + (slashMatch[1]?.length ?? 0);
      return {
        mode: 'skill',
        start,
        end: safeCaret,
        query: slashMatch[2] ?? '',
      };
    }
  }

  if (capabilities.mention) {
    const atMatch = MENTION_PATTERN.exec(beforeCaret);
    if (atMatch) {
      const start = atMatch.index + (atMatch[1]?.length ?? 0);
      return {
        mode: 'mention',
        start,
        end: safeCaret,
        query: atMatch[2] ?? '',
      };
    }
  }

  return null;
}

export function removeQuickMenuToken(text: string, trigger: QuickMenuTrigger): { text: string; caret: number } {
  const before = text.slice(0, trigger.start);
  const after = text.slice(trigger.end);
  const nextText = before.endsWith(' ') && after.startsWith(' ') ? before + after.slice(1) : before + after;
  return { text: nextText, caret: before.length };
}

export function scoreSkillMatch(skill: Pick<AgentSkillSummary, 'name' | 'description'>, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const name = skill.name.toLowerCase();
  if (name.startsWith(q)) return 100;
  if (name.includes(q)) return 80;
  let qi = 0;
  for (let i = 0; i < name.length && qi < q.length; i++) {
    if (name[i] === q[qi]) qi++;
  }
  if (qi === q.length) return 60;
  if (skill.description.toLowerCase().includes(q)) return 40;
  return 0;
}

export function useComposerQuickMenu({
  trigger,
  onSearch,
  onSearchCaptures,
  skillsApi,
  attachedPageIds,
  attachedCaptureIds,
  attachedSkillIds,
}: {
  trigger: QuickMenuTrigger | null;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  skillsApi?: AgentSkillsApi | undefined;
  attachedPageIds: ReadonlySet<string>;
  attachedCaptureIds: ReadonlySet<string>;
  attachedSkillIds: ReadonlySet<string>;
}) {
  const [mentionResult, setMentionResult] = useState<{
    query: string;
    pages: { id: string; title: string; snippet: string }[];
    captures: { id: string; title: string; snippet: string }[];
  } | null>(null);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionError, setMentionError] = useState(false);

  const queryClient = useContext(QueryClientContext);
  const [skillsCache, setSkillsCache] = useState<{ api: AgentSkillsApi; items: AgentSkillSummary[] } | null>(null);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skillsError, setSkillsError] = useState(false);
  const [skillsCacheRevision, setSkillsCacheRevision] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const prevOpenMode = useRef<QuickMenuTrigger['mode'] | null>(null);

  useEffect(() => {
    if (!queryClient) return;
    return queryClient.getQueryCache().subscribe(event => {
      const key = event.query.queryKey;
      if (key[0] !== agentSkillsQueryKey[0] || key[1] !== agentSkillsQueryKey[1]) return;
      if (
        event.type === 'removed' ||
        (event.type === 'updated' && (event.action.type === 'invalidate' || event.query.state.isInvalidated))
      ) {
        setSkillsCache(null);
        setSkillsCacheRevision(value => value + 1);
      }
    });
  }, [queryClient]);

  const mode = trigger?.mode ?? null;
  const query = trigger?.query ?? '';

  useEffect(() => {
    if (mode !== 'mention') {
      setMentionLoading(false);
      setMentionError(false);
      return;
    }
    let cancelled = false;
    setMentionError(false);
    setMentionLoading(true);
    const delay = prevOpenMode.current === 'mention' ? 100 : 0;
    const timer = setTimeout(() => {
      const pagePromise = onSearch ? onSearch(query) : Promise.resolve([]);
      const capturePromise = onSearchCaptures ? onSearchCaptures(query) : Promise.resolve([]);
      void Promise.allSettled([pagePromise, capturePromise]).then(([pageRes, captureRes]) => {
        if (cancelled) return;
        const pageFailed = Boolean(onSearch) && pageRes.status === 'rejected';
        const captureFailed = Boolean(onSearchCaptures) && captureRes.status === 'rejected';
        const allFailed =
          (Boolean(onSearch) || Boolean(onSearchCaptures)) &&
          (!onSearch || pageFailed) &&
          (!onSearchCaptures || captureFailed);
        setMentionError(allFailed);
        setMentionResult({
          query,
          pages: pageRes.status === 'fulfilled' ? pageRes.value.slice(0, 6) : [],
          captures: captureRes.status === 'fulfilled' ? captureRes.value.slice(0, 4) : [],
        });
        setMentionLoading(false);
      });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, query, onSearch, onSearchCaptures]);

  useEffect(() => {
    if (mode !== 'skill' || !skillsApi) {
      setSkillsLoading(false);
      setSkillsError(false);
      return;
    }
    const queryKey = [...agentSkillsQueryKey, getSkillsApiId(skillsApi)] as const;
    if (queryClient) {
      const cached = queryClient.getQueryData<AgentSkillSummary[]>(queryKey);
      const state = queryClient.getQueryState(queryKey);
      if (cached && state && !state.isInvalidated && Date.now() - state.dataUpdatedAt < 30_000) {
        setSkillsCache({ api: skillsApi, items: cached });
        setSkillsLoading(false);
        setSkillsError(false);
        return;
      }
      const controller = new AbortController();
      setSkillsLoading(true);
      setSkillsError(false);
      void skillsApi
        .list(undefined, controller.signal)
        .then(items => {
          if (!controller.signal.aborted) {
            queryClient.setQueryData(queryKey, items);
            setSkillsCache({ api: skillsApi, items });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSkillsError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSkillsLoading(false);
        });
      return () => {
        controller.abort();
      };
    }
    if (skillsCache?.api === skillsApi) {
      setSkillsLoading(false);
      setSkillsError(false);
      return;
    }
    const controller = new AbortController();
    setSkillsLoading(true);
    setSkillsError(false);
    void skillsApi
      .list(undefined, controller.signal)
      .then(items => {
        if (!controller.signal.aborted) {
          setSkillsCache({ api: skillsApi, items });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSkillsError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSkillsLoading(false);
      });
    return () => controller.abort();
  }, [mode, skillsApi, skillsCache, queryClient, skillsCacheRevision]);

  useEffect(() => {
    prevOpenMode.current = mode;
  }, [mode]);

  const items: QuickMenuItem[] = useMemo(() => {
    if (mode === 'mention') {
      if (!mentionResult) return [];
      return [
        ...mentionResult.pages.map(page => ({
          kind: 'page' as const,
          id: page.id,
          title: page.title,
          snippet: page.snippet,
          attached: attachedPageIds.has(page.id),
        })),
        ...mentionResult.captures.map(capture => ({
          kind: 'capture' as const,
          id: capture.id,
          title: capture.title,
          snippet: capture.snippet,
          attached: attachedCaptureIds.has(capture.id),
        })),
      ];
    }
    if (mode === 'skill') {
      const list = skillsCache && skillsCache.api === skillsApi ? skillsCache.items : [];
      return list
        .map((skill, index) => ({ skill, score: scoreSkillMatch(skill, query), index }))
        .filter(entry => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map(({ skill }) => ({
          kind: 'skill' as const,
          id: skill.id,
          name: skill.name,
          description: skill.description,
          builtin: skill.builtin,
          attached: attachedSkillIds.has(skill.id),
        }));
    }
    return [];
  }, [mode, mentionResult, skillsCache, skillsApi, query, attachedPageIds, attachedCaptureIds, attachedSkillIds]);

  useEffect(() => {
    setActiveIndex(0);
  }, [mode, query, items.length]);

  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;
  const moveActive = (delta: number) => {
    if (!items.length) return;
    setActiveIndex(current => (((current + delta) % items.length) + items.length) % items.length);
  };

  return {
    items,
    loading: mode === 'mention' ? mentionLoading : mode === 'skill' ? skillsLoading : false,
    error: mode === 'mention' ? mentionError : mode === 'skill' ? skillsError : false,
    activeIndex: clampedIndex,
    setActiveIndex,
    moveActive,
    activeItem: items[clampedIndex] ?? null,
  };
}

export function ComposerQuickMenu({
  id,
  mode,
  query,
  items,
  loading,
  error,
  activeIndex,
  contextLimitReached,
  skillLimitReached,
  onHoverIndex,
  onSelect,
}: {
  id: string;
  mode: 'mention' | 'skill';
  query: string;
  items: readonly QuickMenuItem[];
  loading: boolean;
  error: boolean;
  activeIndex: number;
  contextLimitReached: boolean;
  skillLimitReached: boolean;
  onHoverIndex: (index: number) => void;
  onSelect: (item: QuickMenuItem) => void;
}) {
  const pageItems = items
    .map((item, index) => ({ item, index }))
    .filter(
      (entry): entry is { item: Extract<QuickMenuItem, { kind: 'page' }>; index: number } => entry.item.kind === 'page',
    );
  const captureItems = items
    .map((item, index) => ({ item, index }))
    .filter(
      (entry): entry is { item: Extract<QuickMenuItem, { kind: 'capture' }>; index: number } =>
        entry.item.kind === 'capture',
    );
  const skillItems = items
    .map((item, index) => ({ item, index }))
    .filter(
      (entry): entry is { item: Extract<QuickMenuItem, { kind: 'skill' }>; index: number } =>
        entry.item.kind === 'skill',
    );

  const renderMentionRow = (item: Extract<QuickMenuItem, { kind: 'page' | 'capture' }>, index: number) => {
    const active = index === activeIndex;
    const disabled = !item.attached && contextLimitReached;
    const Icon = item.kind === 'page' ? FileText : Inbox;
    return (
      <button
        key={`${item.kind}:${item.id}`}
        type="button"
        role="option"
        aria-selected={active}
        data-active={active ? 'true' : undefined}
        disabled={disabled}
        onMouseDown={event => event.preventDefault()}
        onMouseEnter={() => onHoverIndex(index)}
        onClick={() => onSelect(item)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2 rounded-kb-menu-item border-0 px-2.5 py-1.5 text-left text-xs transition-colors disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-10',
          active ? 'bg-kb-tint text-kb-tint-fg' : 'bg-transparent text-kb-fg hover:bg-kb-hover',
        )}
      >
        <Icon aria-hidden className={cn('size-3.5 shrink-0', active ? 'text-kb-tint-fg' : 'text-kb-fg-muted')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{item.title}</span>
          {item.snippet ? <span className="block truncate text-[11px] text-kb-fg-muted">{item.snippet}</span> : null}
        </span>
        {item.attached ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-kb-fg-muted">
            <Check aria-hidden className="size-3" />
            已挂载
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div
      id={id}
      role="listbox"
      aria-label={mode === 'mention' ? '引用页面或收集卡片' : '快捷选择技能'}
      data-composer-quick-menu={mode}
      className="absolute inset-x-2 bottom-full z-30 mb-1.5 overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface text-kb-fg shadow-kb-overlay dark:border-kb-line-strong"
    >
      <div className="max-h-60 overflow-y-auto p-1.5">
        {error ? (
          <p role="alert" className="m-0 px-2.5 py-2 text-xs text-kb-danger">
            {mode === 'mention' ? '未能读取上下文列表，请稍后重试。' : '未能读取技能列表，请稍后重试。'}
          </p>
        ) : loading && items.length === 0 ? (
          <p role="status" className="m-0 flex items-center gap-1.5 px-2.5 py-2 text-xs text-kb-fg-muted">
            <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
            {mode === 'mention' ? '正在搜索页面与卡片…' : '正在读取技能…'}
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 px-2.5 py-2 text-xs text-kb-fg-muted">
            {mode === 'mention'
              ? query
                ? `未找到匹配「${query}」的页面或卡片`
                : '暂无可引用的页面或卡片'
              : query
                ? `未找到匹配「${query}」的技能`
                : '暂无可用技能'}
          </p>
        ) : mode === 'mention' ? (
          <div className="space-y-1">
            {pageItems.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[11px] font-medium text-kb-fg-faint">页面</div>
                <div className="space-y-0.5">{pageItems.map(({ item, index }) => renderMentionRow(item, index))}</div>
              </div>
            )}
            {captureItems.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[11px] font-medium text-kb-fg-faint">收集卡片</div>
                <div className="space-y-0.5">
                  {captureItems.map(({ item, index }) => renderMentionRow(item, index))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-0.5">
            {skillItems.map(({ item, index }) => {
              const active = index === activeIndex;
              const disabled = !item.attached && skillLimitReached;
              return (
                <button
                  key={`skill:${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-active={active ? 'true' : undefined}
                  disabled={disabled}
                  onMouseDown={event => event.preventDefault()}
                  onMouseEnter={() => onHoverIndex(index)}
                  onClick={() => onSelect(item)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 rounded-kb-menu-item border-0 px-2.5 py-1.5 text-left text-xs transition-colors disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-10',
                    active ? 'bg-kb-tint text-kb-tint-fg' : 'bg-transparent text-kb-fg hover:bg-kb-hover',
                  )}
                >
                  <Sparkles aria-hidden className="size-3.5 shrink-0 text-kb-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.name}</span>
                    {item.description ? (
                      <span className="block truncate text-[11px] text-kb-fg-muted">{item.description}</span>
                    ) : null}
                  </span>
                  {item.attached ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-kb-fg-muted">
                      <Check aria-hidden className="size-3" />
                      已挂载
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-kb-line bg-kb-sidebar px-3 py-1.5 text-[11px] text-kb-fg-faint">
        <span>↑↓ 选择 · Enter 挂载 · Esc 关闭</span>
        {mode === 'mention' && contextLimitReached ? (
          <span className="text-kb-warning">已达 5 个上下文上限</span>
        ) : mode === 'skill' && skillLimitReached ? (
          <span className="text-kb-warning">最多选择 {MAX_SELECTED_SKILLS} 个技能</span>
        ) : null}
      </div>
    </div>
  );
}

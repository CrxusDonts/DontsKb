import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Check, FileText, Inbox, Minimize2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentSkillSummary } from '../skills/agent-skills-api';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import type { SearchAttachments } from './attachment-picker';
import { AGENT_SLASH_COMMANDS, scoreSlashCommandMatch } from './slash-commands';

export interface QuickMenuTrigger {
  mode: 'mention' | 'skill';
  start: number;
  end: number;
  query: string;
}

export interface QuickMenuCommandAvailability {
  compactDisabled: boolean;
  compactDisabledReason: string | null;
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
      kind: 'command';
      id: 'compact';
      name: string;
      insertText: string;
      argumentHint: string;
      description: string;
      disabled: boolean;
      disabledReason: string | null;
    }
  | {
      kind: 'skill';
      id: string;
      name: string;
      description: string;
      builtin?: boolean | undefined;
      enabled: boolean;
      attached: boolean;
    };

const MENTION_PATTERN = /(^|[^A-Za-z0-9._-])@([^@\r\n\t]{0,60})$/;
const SKILL_PATTERN = /(^|[^A-Za-z0-9._/:-])\/([^\s/\n]{0,60})$/;

export function detectQuickMenuTrigger(
  text: string,
  caret: number,
  capabilities: { mention: boolean; skill?: boolean | undefined; slash?: boolean | undefined },
): QuickMenuTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const beforeCaret = text.slice(0, safeCaret);
  const slashEnabled = capabilities.slash ?? capabilities.skill ?? false;

  if (slashEnabled) {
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

export function replaceQuickMenuToken(
  text: string,
  trigger: QuickMenuTrigger,
  replacement: string,
): { text: string; caret: number } {
  const before = text.slice(0, trigger.start);
  const after = text.slice(trigger.end);
  const trimmedAfter = replacement.endsWith(' ') && after.startsWith(' ') ? after.slice(1) : after;
  const nextText = before + replacement + trimmedAfter;
  return { text: nextText, caret: before.length + replacement.length };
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
  atStartOfInput = false,
  commandAvailability,
  onSearch,
  onSearchCaptures,
  skills,
  skillsLoading,
  skillsError,
  attachedPageIds,
  attachedCaptureIds,
  attachedSkillIds,
}: {
  trigger: QuickMenuTrigger | null;
  atStartOfInput?: boolean | undefined;
  commandAvailability?: QuickMenuCommandAvailability | undefined;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  skills: AgentSkillSummary[] | undefined;
  skillsLoading: boolean;
  skillsError: boolean;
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

  const [activeIndex, setActiveIndex] = useState(0);
  const prevOpenMode = useRef<QuickMenuTrigger['mode'] | null>(null);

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
      const commands: QuickMenuItem[] = atStartOfInput
        ? AGENT_SLASH_COMMANDS.map((command, index) => ({
            command,
            score: scoreSlashCommandMatch(command, query),
            index,
          }))
            .filter(entry => entry.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .map(({ command }) => ({
              kind: 'command' as const,
              id: command.id,
              name: command.name,
              insertText: command.insertText,
              argumentHint: command.argumentHint,
              description: command.description,
              disabled: commandAvailability?.compactDisabled ?? false,
              disabledReason: commandAvailability?.compactDisabledReason ?? null,
            }))
        : [];
      const matchedSkills: QuickMenuItem[] = (skills ?? [])
        .map((skill, index) => ({ skill, score: scoreSkillMatch(skill, query), index }))
        .filter(entry => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map(({ skill }) => ({
          kind: 'skill' as const,
          id: skill.id,
          name: skill.name,
          description: skill.description,
          builtin: skill.builtin,
          enabled: skill.enabled,
          attached: attachedSkillIds.has(skill.id),
        }));
      return [...commands, ...matchedSkills];
    }
    return [];
  }, [
    mode,
    atStartOfInput,
    commandAvailability?.compactDisabled,
    commandAvailability?.compactDisabledReason,
    mentionResult,
    skills,
    query,
    attachedPageIds,
    attachedCaptureIds,
    attachedSkillIds,
  ]);

  useEffect(() => {
    const firstEnabled = items.findIndex(item => item.kind !== 'command' || !item.disabled);
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0);
  }, [mode, query, items.length, commandAvailability?.compactDisabled]);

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
  hasSkillsCapability = true,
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
  hasSkillsCapability?: boolean | undefined;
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
  const commandItems = items
    .map((item, index) => ({ item, index }))
    .filter(
      (entry): entry is { item: Extract<QuickMenuItem, { kind: 'command' }>; index: number } =>
        entry.item.kind === 'command',
    );
  const skillItems = items
    .map((item, index) => ({ item, index }))
    .filter(
      (entry): entry is { item: Extract<QuickMenuItem, { kind: 'skill' }>; index: number } =>
        entry.item.kind === 'skill',
    );

  const activeItem = items[activeIndex] ?? null;
  const hasCommands = commandItems.length > 0;
  const showSkillSection = mode === 'skill' && (skillItems.length > 0 || (hasSkillsCapability && (loading || error)));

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
          'flex w-full cursor-pointer items-center gap-2.5 rounded-kb-ribbon border-0 px-3 py-2 text-left text-xs transition-colors duration-(--kb-dur-fast) disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-11',
          active ? 'bg-kb-well text-kb-ink' : 'bg-transparent text-kb-ink hover:bg-kb-well/60',
        )}
      >
        <Icon aria-hidden className={cn('size-3.5 shrink-0', active ? 'text-kb-amber' : 'text-kb-ink-2')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium leading-snug">{item.title}</span>
          {item.snippet ? (
            <span className="mt-0.5 block truncate text-[11px] leading-4 text-kb-ink-2">{item.snippet}</span>
          ) : null}
        </span>
        {item.attached ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-kb-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-kb-accent-fg">
            <Check aria-hidden className="size-3" />
            已挂载
          </span>
        ) : null}
      </button>
    );
  };

  const renderCommandRow = (item: Extract<QuickMenuItem, { kind: 'command' }>, index: number) => {
    const active = index === activeIndex;
    return (
      <button
        key={`command:${item.id}`}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={active}
        aria-disabled={item.disabled || undefined}
        data-active={active ? 'true' : undefined}
        data-command-id={item.id}
        disabled={item.disabled}
        onMouseDown={event => event.preventDefault()}
        onMouseEnter={() => {
          if (!item.disabled) onHoverIndex(index);
        }}
        onClick={() => onSelect(item)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2.5 rounded-kb-ribbon border-0 px-3 py-2 text-left text-xs transition-colors duration-(--kb-dur-fast) disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
          active && !item.disabled ? 'bg-kb-well text-kb-ink' : 'bg-transparent text-kb-ink hover:bg-kb-well/60',
        )}
      >
        <Minimize2
          aria-hidden
          className={cn('size-3.5 shrink-0', active && !item.disabled ? 'text-kb-amber' : 'text-kb-ink-2')}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="font-mono font-medium leading-snug">{item.name}</span>
            {!item.disabled ? (
              <span className="shrink-0 rounded-full bg-kb-well px-1.5 py-0.5 text-[10px] font-medium text-kb-ink-2">
                {item.argumentHint}
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-[11px] leading-4 text-kb-ink-2">
            {item.disabled ? (item.disabledReason ?? item.description) : item.description}
          </span>
        </span>
      </button>
    );
  };

  const renderSkillRow = (item: Extract<QuickMenuItem, { kind: 'skill' }>, index: number) => {
    const active = index === activeIndex;
    const disabled = !item.attached && skillLimitReached;
    return (
      <button
        key={`skill:${item.id}`}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={active}
        data-active={active ? 'true' : undefined}
        disabled={disabled}
        onMouseDown={event => event.preventDefault()}
        onMouseEnter={() => onHoverIndex(index)}
        onClick={() => onSelect(item)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2.5 rounded-kb-ribbon border-0 px-3 py-2 text-left text-xs transition-colors duration-(--kb-dur-fast) disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-11',
          active ? 'bg-kb-well text-kb-ink' : 'bg-transparent text-kb-ink hover:bg-kb-well/60',
        )}
      >
        <Sparkles aria-hidden className={cn('size-3.5 shrink-0', active ? 'text-kb-amber' : 'text-kb-ink-2')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium leading-snug">{item.name}</span>
          {item.description ? (
            <span className="mt-0.5 block truncate text-[11px] leading-4 text-kb-ink-2">{item.description}</span>
          ) : null}
        </span>
        {item.attached ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-kb-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-kb-accent-fg">
            <Check aria-hidden className="size-3" />
            已挂载
          </span>
        ) : !item.enabled ? (
          <span className="shrink-0 text-[10.5px] text-kb-ink-2">本次临时启用</span>
        ) : null}
      </button>
    );
  };

  const ariaLabel = mode === 'mention' ? '引用页面或收集卡片' : hasCommands ? '快捷命令与技能' : '快捷选择技能';
  const footerShortcutText =
    mode === 'skill' && activeItem?.kind === 'command'
      ? '↑↓ 选择 · Enter / Tab 补全命令 · Esc 关闭'
      : '↑↓ 选择 · Enter 挂载 · Esc 关闭';

  return (
    <div
      id={id}
      role="listbox"
      aria-label={ariaLabel}
      data-composer-quick-menu={mode}
      className="kb-glass-chrome [--kb-elevation:var(--kb-shadow-overlay)] absolute inset-x-2 bottom-full z-30 mb-2 overflow-hidden rounded-kb-panel font-kb-ui text-kb-ink motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]"
    >
      <div className="max-h-60 overflow-y-auto p-1.5">
        {mode === 'mention' ? (
          error ? (
            <p role="alert" className="m-0 px-3 py-2 text-xs text-kb-danger">
              未能读取上下文列表，请稍后重试。
            </p>
          ) : loading && items.length === 0 ? (
            <div role="status" className="space-y-2 px-3 py-2">
              <Skeleton className="h-3.5 w-3/4 rounded-full bg-kb-well" />
              <Skeleton className="h-3.5 w-1/2 rounded-full bg-kb-well" />
              <span className="sr-only">正在搜索页面与卡片…</span>
            </div>
          ) : items.length === 0 ? (
            <p className="m-0 px-3 py-2 text-xs text-kb-ink-2">
              {query ? `未找到匹配「${query}」的页面或卡片` : '暂无可引用的页面或卡片'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {pageItems.length > 0 && (
                <div>
                  <div className="px-3 pb-1 pt-0.5 text-[11px] font-semibold text-kb-ink-2">页面</div>
                  <div className="space-y-0.5">{pageItems.map(({ item, index }) => renderMentionRow(item, index))}</div>
                </div>
              )}
              {captureItems.length > 0 && (
                <div className={cn(pageItems.length > 0 && 'border-t-[0.5px] border-kb-hairline pt-1.5')}>
                  <div className="px-3 pb-1 pt-0.5 text-[11px] font-semibold text-kb-ink-2">收集卡片</div>
                  <div className="space-y-0.5">
                    {captureItems.map(({ item, index }) => renderMentionRow(item, index))}
                  </div>
                </div>
              )}
            </div>
          )
        ) : !hasCommands && error ? (
          <p role="alert" className="m-0 px-3 py-2 text-xs text-kb-danger">
            未能读取技能列表，请稍后重试。
          </p>
        ) : !hasCommands && loading && items.length === 0 ? (
          <div role="status" className="space-y-2 px-3 py-2">
            <Skeleton className="h-3.5 w-3/4 rounded-full bg-kb-well" />
            <Skeleton className="h-3.5 w-1/2 rounded-full bg-kb-well" />
            <span className="sr-only">正在读取技能…</span>
          </div>
        ) : !hasCommands && skillItems.length === 0 ? (
          <p className="m-0 px-3 py-2 text-xs text-kb-ink-2">
            {query
              ? hasSkillsCapability
                ? `未找到匹配「${query}」的技能`
                : `未找到匹配「${query}」的命令`
              : '暂无可用技能'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {hasCommands && (
              <div data-quick-menu-section="commands">
                <div className="px-3 pb-1 pt-0.5 text-[11px] font-semibold text-kb-ink-2">命令</div>
                <div className="space-y-0.5">
                  {commandItems.map(({ item, index }) => renderCommandRow(item, index))}
                </div>
              </div>
            )}
            {showSkillSection && (
              <div
                data-quick-menu-section="skills"
                className={cn(hasCommands && 'border-t-[0.5px] border-kb-hairline pt-1.5')}
              >
                {hasCommands && <div className="px-3 pb-1 pt-0.5 text-[11px] font-semibold text-kb-ink-2">技能</div>}
                {skillItems.length > 0 ? (
                  <div className="space-y-0.5">{skillItems.map(({ item, index }) => renderSkillRow(item, index))}</div>
                ) : error ? (
                  <p role="status" className="m-0 px-3 py-1.5 text-[11px] text-kb-ink-2">
                    技能列表加载失败
                  </p>
                ) : loading ? (
                  <div role="status" className="space-y-1.5 px-3 py-1.5">
                    <Skeleton className="h-3 w-2/3 rounded-full bg-kb-well" />
                    <span className="sr-only">正在读取技能…</span>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>
      <div
        className={cn(
          'flex items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline bg-kb-well/40 px-3.5 py-1.5 text-[11px] text-kb-ink-3',
          mode === 'skill' && !skillLimitReached && 'pointer-coarse:hidden',
        )}
      >
        <span className={mode === 'skill' ? 'pointer-coarse:hidden' : undefined}>{footerShortcutText}</span>
        {mode === 'mention' && contextLimitReached ? (
          <span className="text-kb-warning">已达 5 个上下文上限</span>
        ) : mode === 'skill' && skillLimitReached ? (
          <span className="text-kb-warning">最多选择 {MAX_SELECTED_SKILLS} 个技能</span>
        ) : null}
      </div>
    </div>
  );
}

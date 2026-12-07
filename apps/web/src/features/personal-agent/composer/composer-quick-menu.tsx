import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import {
  BarChart3,
  Check,
  FileText,
  Gauge,
  GitCommitHorizontal,
  Inbox,
  LayoutGrid,
  Minimize2,
  Network,
  SlidersHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import type { QuickMenuItem } from './quick-menu-model';
import type { AgentSlashCommandId } from './slash-commands';

function slashCommandIcon(id: AgentSlashCommandId) {
  switch (id) {
    case 'compact':
      return Minimize2;
    case 'visual':
      return Sparkles;
    case 'mindmap':
      return Network;
    case 'chart':
      return BarChart3;
    case 'metrics':
      return Gauge;
    case 'timeline':
      return GitCommitHorizontal;
    case 'tabs':
      return LayoutGrid;
    case 'mermaid':
      return Workflow;
    case 'widget':
      return SlidersHorizontal;
  }
}

export {
  detectQuickMenuTrigger,
  type QuickMenuCommandAvailability,
  type QuickMenuItem,
  type QuickMenuTrigger,
  removeQuickMenuToken,
  replaceQuickMenuToken,
  scoreSkillMatch,
  useComposerQuickMenu,
} from './quick-menu-model';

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
    const CommandIcon = slashCommandIcon(item.id);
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
        <CommandIcon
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

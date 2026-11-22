import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Search, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../ui/ime';
import { type SettingsSection, type SettingsSlug, settingsCategories } from './settings-categories';

export type { SettingsSection } from './settings-categories';

type NavigationCategory = (typeof settingsCategories)[number];

const navigationCategories = settingsCategories;
export const settingsSections = navigationCategories.map(category => category.label);

const CATEGORY_GROUPS: ReadonlyArray<{ title: string; slugs: readonly SettingsSlug[] }> = [
  { title: '工作区', slugs: ['general', 'shortcuts'] },
  { title: 'AI 与能力', slugs: ['agent', 'models', 'connections'] },
  { title: '数据与安全', slugs: ['data', 'devices', 'trash'] },
];

const SEARCH_KEYWORDS: Record<SettingsSlug, string> = {
  general: '外观 主题 浅色 暗色 跟随系统 正文字体 无衬线 衬线 正文宽度 标准 宽 阅读 排版',
  agent: '长期记忆 记忆 技能 skill github 执行限制 轮数',
  models: 'model 模型 服务商 responses api key base url 默认模型 推理 视觉',
  connections: '连接 授权 tavily 搜索 e2b 沙箱 出站代理 proxy worker mcp 收集授权',
  data: '导入 导出 markdown html zip 备份 迁移 附件',
  devices: '设备 会话 cli 浏览器扩展 browser extension token 撤销',
  trash: '回收站 删除 恢复 永久清理 卡片',
  shortcuts: '快捷键 键盘 keymap ⌘ mod 查找 缩进',
};

function matchesCategory(category: NavigationCategory, keyword: string): boolean {
  const normalized = keyword.trim().normalize('NFKC').toLocaleLowerCase();
  if (!normalized) return true;
  const corpus = `${category.label} ${category.description} ${SEARCH_KEYWORDS[category.slug]}`
    .normalize('NFKC')
    .toLocaleLowerCase();
  return normalized.split(/\s+/).every(part => corpus.includes(part));
}

export function SettingsNavigation({
  value,
  onChange,
}: {
  value: SettingsSection;
  onChange: (value: SettingsSection) => void;
}) {
  const [query] = useState(() => globalThis.matchMedia?.('(max-width: 840px)'));
  const [compact, setCompact] = useState(query?.matches ?? false);
  const [filter, setFilter] = useState('');
  const composing = useRef(false);
  useEffect(() => {
    const update = () => setCompact(query?.matches ?? false);
    query?.addEventListener('change', update);
    return () => query?.removeEventListener('change', update);
  }, [query]);
  const categories = navigationCategories;
  const trimmedFilter = filter.trim();
  const filteredCategories = trimmedFilter
    ? categories.filter(item => matchesCategory(item, trimmedFilter))
    : categories;
  const guardCompositionKey = (event: KeyboardEvent) => {
    if ((composing.current || isImeComposing(event)) && (event.key === 'Escape' || event.key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  if (compact)
    return (
      <div className="border-b border-kb-line bg-kb-sidebar/40 px-4 py-2.5">
        <Select
          value={value}
          onValueChange={next => {
            const category = categories.find(category => category.label === next);
            if (category) onChange(category.label);
          }}
        >
          <SelectTrigger
            aria-label="设置分类"
            className="w-full bg-kb-surface"
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardCompositionKey}
          >
            <SelectValue>{value}</SelectValue>
          </SelectTrigger>
          <SelectContent
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardCompositionKey}
            onEscapeKeyDown={event => {
              if (composing.current || isImeComposing(event)) event.preventDefault();
            }}
          >
            {categories.map(({ slug, label, icon: Icon }) => (
              <SelectItem key={slug} value={label}>
                <Icon size={16} aria-hidden="true" />
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  const renderNavItem = ({ slug, label, icon: Icon }: NavigationCategory) => (
    <Button
      key={slug}
      variant="ghost"
      aria-current={value === label ? 'page' : undefined}
      className={cn(
        'relative min-h-8.5 w-full justify-start gap-2.5 rounded-kb-control px-2.5 font-normal text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg pointer-coarse:min-h-11',
        value === label &&
          'bg-kb-tint font-medium text-kb-tint-fg hover:bg-kb-tint before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[2px] before:rounded-full before:bg-kb-primary',
      )}
      onClick={() => onChange(label)}
    >
      <Icon size={15} aria-hidden="true" />
      {label}
    </Button>
  );
  return (
    <nav
      aria-label="设置分类"
      className="box-border flex w-[190px] shrink-0 flex-col gap-3 overflow-y-auto border-0 border-r border-solid border-kb-line bg-kb-sidebar px-2.5 py-3.5"
    >
      <search aria-label="筛选设置分类" className="relative">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-kb-fg-faint"
        />
        <Input
          type="search"
          aria-label="搜索设置"
          value={filter}
          placeholder="筛选设置…"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="h-8 rounded-kb-control bg-kb-paper pl-8 pr-7 text-[12.5px]"
          onChange={event => setFilter(event.target.value)}
        />
        {filter && (
          <TooltipProvider>
            <Tooltip content="清空筛选">
              <button
                type="button"
                aria-label="清空设置筛选"
                onClick={() => setFilter('')}
                className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-kb-menu-item border-0 bg-transparent text-kb-fg-faint transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:outline-hidden"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </Tooltip>
          </TooltipProvider>
        )}
      </search>
      {trimmedFilter ? (
        filteredCategories.length ? (
          <div className="flex flex-col gap-0.5">{filteredCategories.map(renderNavItem)}</div>
        ) : (
          <div className="rounded-kb-card border border-dashed border-kb-line bg-kb-paper/60 px-3 py-4 text-center">
            <p className="m-0 text-[12px] text-kb-fg-muted">未找到匹配的设置分类</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 h-7 text-[12px]"
              onClick={() => setFilter('')}
            >
              显示全部分类
            </Button>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {CATEGORY_GROUPS.map(group => {
            const items = group.slugs
              .map(slug => categories.find(item => item.slug === slug))
              .filter((item): item is NavigationCategory => Boolean(item));
            return (
              <div key={group.title} className="flex flex-col gap-0.5">
                <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-kb-fg-faint">
                  {group.title}
                </div>
                {items.map(renderNavItem)}
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

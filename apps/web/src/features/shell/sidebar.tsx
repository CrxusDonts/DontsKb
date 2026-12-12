import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useRouter } from '@tanstack/react-router';
import { Globe, Monitor, Moon, PanelLeft, Plus, Search, Settings, Sun, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { type ThemePreference, useThemePreference } from '../../app/theme';
import { useShellDrawerClose } from './app-shell';
import { AreaNav, navigateFromLink, sidebarLinkClass } from './area-nav';
import { preloadShellArea } from './preload-route';

const themeOrder: readonly ThemePreference[] = ['light', 'dark', 'system'];
const themeDetails: Record<ThemePreference, { label: string; title: string; Icon: typeof Sun }> = {
  light: { label: '浅色', title: '主题：浅色（点击切换为深色）', Icon: Sun },
  dark: { label: '深色', title: '主题：深色（点击切换为跟随系统）', Icon: Moon },
  system: { label: '跟随系统', title: '主题：跟随系统（点击切换为浅色）', Icon: Monitor },
};

function SidebarThemeToggle() {
  const [preference, setPreference] = useThemePreference();
  const { label, title, Icon } = themeDetails[preference];
  const cycleTheme = () => {
    const next = themeOrder[(themeOrder.indexOf(preference) + 1) % themeOrder.length] ?? 'system';
    setPreference(next);
  };
  return (
    <Tooltip content={title}>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        aria-label={`切换主题（当前：${label}）`}
        title={title}
        className="size-8 shrink-0 rounded-full px-0 text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
        onClick={cycleTheme}
      >
        <Icon size={15} aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}

export type ShellArea = 'knowledge' | 'captures' | 'agent' | 'blog' | 'settings';
export interface SidebarProps {
  active: ShellArea;
  homeActive?: boolean | undefined;
  captureCount?: number | undefined;
  settingsHref?: string | undefined;
  onNavigate: (href: string) => void;
  onOpenCommandPalette: () => void;
  onQuickCapture?: (() => void) | undefined;
  onToggleCollapsed?: () => void;
  context?: ReactNode;
  account: ReactNode;
}
export function Sidebar({
  active,
  homeActive = active === 'knowledge',
  captureCount,
  settingsHref = '/settings',
  onNavigate,
  onOpenCommandPalette,
  onQuickCapture,
  onToggleCollapsed,
  context,
  account,
}: SidebarProps) {
  const router = useRouter({ warn: false });
  const closeDrawer = useShellDrawerClose();
  const preloadDock = (area: ShellArea) => preloadShellArea(router, active, area, homeActive);
  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col px-3 pt-3.5 pb-3 font-kb-ui text-kb-ink [@media(max-height:520px)]:h-auto">
        <div className="mb-3 flex h-8 shrink-0 items-center justify-between px-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center text-kb-amber">
              <svg width="17" height="17" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.5 3.25C2.5 2.56 3.06 2 3.75 2H6.5C7.33 2 8 2.67 8 3.5V13.5C7.42 12.92 6.64 12.6 5.82 12.6H3.75C3.06 12.6 2.5 12.04 2.5 11.35V3.25Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M13.5 3.25C13.5 2.56 12.94 2 12.25 2H9.5C8.67 2 8 2.67 8 3.5V13.5C8.58 12.92 9.36 12.6 10.18 12.6H12.25C12.94 12.6 13.5 12.04 13.5 11.35V3.25Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="truncate font-kb-ui text-[16px] font-semibold tracking-[-0.015em] text-kb-ink">
              DontsApp
            </span>
          </div>
          {closeDrawer ? (
            <IconButton
              data-sidebar-drawer-close=""
              label="关闭"
              size="sm"
              className="rounded-full text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
              icon={<X size={16} aria-hidden="true" />}
              onClick={closeDrawer}
            />
          ) : (
            onToggleCollapsed && (
              <Tooltip content="折叠侧栏" shortcut="⌘\\">
                <IconButton
                  label="折叠侧栏"
                  size="sm"
                  className="rounded-full text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
                  icon={<PanelLeft size={16} aria-hidden="true" />}
                  onClick={onToggleCollapsed}
                />
              </Tooltip>
            )
          )}
        </div>
        <Button
          variant="ghost"
          className="mb-3 h-9 w-full justify-start gap-2 rounded-full border-0 bg-kb-well/80 px-3 font-normal text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink"
          aria-label="搜索或执行命令"
          onClick={event => {
            // WebKit 点击按钮时未必聚焦，命令面板需记住这个触发器以便关闭后返回。
            event.currentTarget.focus();
            onOpenCommandPalette();
          }}
        >
          <Search size={14} className="shrink-0 text-kb-ink-2" aria-hidden="true" />
          <span className="truncate text-[13px]">搜索或执行命令</span>
          <Kbd className="ml-auto hidden border-0 bg-kb-glass-solid/75 text-kb-ink-2 md:inline-flex">⌘K</Kbd>
        </Button>
        <AreaNav active={active} homeActive={homeActive} captureCount={captureCount} onNavigate={onNavigate} />
        {context != null && (
          <>
            <div role="separator" className="mx-2 my-3 h-[0.5px] shrink-0 bg-kb-hairline" />
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pr-0.5 [@media(max-height:520px)]:h-44 [@media(max-height:520px)]:flex-none">
              {context}
            </div>
          </>
        )}
        <div className="mt-auto grid shrink-0 gap-1 border-t-[0.5px] border-kb-hairline pt-2.5">
          <div className="grid gap-0.5">
            <a
              href="/publishing"
              aria-current={active === 'blog' ? 'page' : undefined}
              className={cn(sidebarLinkClass, 'h-8')}
              onMouseEnter={() => preloadDock('blog')}
              onPointerDown={() => preloadDock('blog')}
              onFocus={() => preloadDock('blog')}
              onClick={event => navigateFromLink(event, '/publishing', onNavigate)}
            >
              <Globe
                size={16}
                className={cn('shrink-0', active === 'blog' ? 'text-kb-amber' : 'text-kb-ink-2')}
                aria-hidden="true"
              />
              <span className="truncate">博客管理</span>
            </a>
            <a
              href={settingsHref}
              aria-current={active === 'settings' ? 'page' : undefined}
              className={cn(sidebarLinkClass, 'h-8')}
              onMouseEnter={() => preloadDock('settings')}
              onPointerDown={() => preloadDock('settings')}
              onFocus={() => preloadDock('settings')}
              onClick={event => navigateFromLink(event, settingsHref, onNavigate)}
            >
              <Settings
                size={16}
                className={cn('shrink-0', active === 'settings' ? 'text-kb-amber' : 'text-kb-ink-2')}
                aria-hidden="true"
              />
              <span className="truncate">设置</span>
            </a>
          </div>
          <div className="flex items-center gap-1 pt-1">
            <div className="min-w-0 flex-1">{account}</div>
            <SidebarThemeToggle />
            <Tooltip content="快速收集">
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-label="快速收集"
                title="快速收集"
                className="hidden size-8 shrink-0 rounded-full px-0 text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink md:inline-flex"
                onMouseEnter={() => preloadDock('captures')}
                onPointerDown={() => preloadDock('captures')}
                onFocus={() => preloadDock('captures')}
                onClick={event => {
                  // WebKit can leave focus on the page after a pointer click.
                  event.currentTarget.focus({ preventScroll: true });
                  if (onQuickCapture) onQuickCapture();
                  else onNavigate('/captures');
                }}
              >
                <Plus size={15} aria-hidden="true" />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}

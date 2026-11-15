import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { PanelLeft, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCaptureApi } from '../captures/capture-api';
import { AreaNav } from './area-nav';
import { useCaptureInboxCount } from './use-capture-inbox-count';

export type ShellArea = 'knowledge' | 'captures' | 'agent' | 'blog' | 'settings';
export interface SidebarProps {
  active: ShellArea;
  onNavigate: (href: string) => void;
  onOpenCommandPalette: () => void;
  onToggleCollapsed?: () => void;
  context?: ReactNode;
  account: ReactNode;
}
export function Sidebar({
  active,
  onNavigate,
  onOpenCommandPalette,
  onToggleCollapsed,
  context,
  account,
}: SidebarProps) {
  const inboxCount = useCaptureInboxCount(useCaptureApi());
  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col px-1 py-1.5 font-kb-ui text-kb-fg">
        <div className="flex h-9 shrink-0 items-center justify-between px-2 pb-2.5">
          <span className="font-bold">DontsKb</span>
          {onToggleCollapsed && (
            <Tooltip content="折叠侧栏" shortcut="⌘\\">
              <IconButton
                label="折叠侧栏"
                size="sm"
                icon={<PanelLeft aria-hidden="true" />}
                onClick={onToggleCollapsed}
              />
            </Tooltip>
          )}
        </div>
        <Button
          variant="ghost"
          className="mb-2 h-8 w-full justify-start gap-2 rounded-kb-control bg-white/60 px-2.5 font-normal text-kb-fg-muted hover:bg-white/85 [[data-theme=dark]_&]:bg-white/5 [[data-theme=dark]_&]:hover:bg-white/10"
          aria-label="搜索或执行命令"
          onClick={event => {
            // WebKit 点击按钮时未必聚焦，命令面板需记住这个触发器以便关闭后返回。
            event.currentTarget.focus();
            onOpenCommandPalette();
          }}
        >
          <Search aria-hidden="true" />
          <span className="truncate">搜索或执行命令</span>
          <Kbd className="ml-auto">⌘K</Kbd>
        </Button>
        <AreaNav active={active} onNavigate={onNavigate} inboxCount={inboxCount} />
        {context != null && (
          <>
            <div role="separator" className="mx-2 my-2 h-px shrink-0 bg-kb-fg/10" />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{context}</div>
          </>
        )}
        <div className="mt-auto shrink-0 pt-2">{account}</div>
      </div>
    </TooltipProvider>
  );
}

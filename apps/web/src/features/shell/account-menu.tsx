import { Spinner } from '@dontskb/ui/kit/spinner';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { ChevronsUpDown, Keyboard, LogOut, Settings, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { useLogout } from '../auth/session-boundary';

export function AccountMenu({
  displayName,
  onSettings,
  onOpenTrash,
  onOpenShortcuts,
}: {
  displayName: string;
  onSettings: () => void;
  onOpenTrash: () => void;
  onOpenShortcuts: () => void;
}) {
  const logout = useLogout();
  const trigger = useRef<HTMLButtonElement>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  const activate = (action: () => void) => {
    // Dialogs opened by an action must capture the persistent account trigger.
    pendingAction.current = action;
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          aria-label="账户与设置"
          className="h-8 w-full justify-start gap-2 rounded-kb-menu-item px-2 font-normal text-kb-fg hover:bg-kb-hover pointer-coarse:min-h-11"
        >
          <span
            aria-hidden="true"
            className="grid size-[22px] shrink-0 place-items-center rounded-full bg-kb-accent text-[11px] font-semibold text-white"
          >
            {(Array.from(displayName.trim())[0] ?? 'D').toUpperCase()}
          </span>
          <span className="truncate text-[12.5px] font-medium text-kb-fg">{displayName}</span>
          <ChevronsUpDown size={14} className="ml-auto shrink-0 text-kb-fg-muted" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        aria-label="账户菜单"
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        onCloseAutoFocus={event => {
          const action = pendingAction.current;
          if (!action) return;
          pendingAction.current = null;
          event.preventDefault();
          trigger.current?.focus();
          action();
        }}
      >
        <DropdownMenuItem onSelect={() => activate(onSettings)}>
          <Settings aria-hidden="true" />
          设置
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => activate(onOpenTrash)}>
          <Trash2 aria-hidden="true" />
          回收站
        </DropdownMenuItem>
        <DropdownMenuItem shortcut="⌘/" onSelect={() => activate(onOpenShortcuts)}>
          <Keyboard aria-hidden="true" />
          键盘快捷键
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          tone="danger"
          disabled={!logout || logout.busy}
          onSelect={() =>
            activate(() => {
              void logout?.logout();
            })
          }
        >
          {logout?.busy ? <Spinner /> : <LogOut aria-hidden="true" />}
          {logout?.busy ? '正在退出…' : '退出登录'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

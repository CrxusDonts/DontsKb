import { Button } from '@dontskb/ui/kit/button';
import { DropdownMenuItem as MenuItem } from '@dontskb/ui/kit/dropdown-menu';
import { LogOut as SignOutIcon } from 'lucide-react';
import { SessionBoundary, useLogout, useLogoutDeparture } from './session-boundary';

export { SessionBoundary, useLogout, useLogoutDeparture };

export function LogoutButton({
  menuItem = false,
  onBeforeLogout,
}: {
  menuItem?: boolean;
  onBeforeLogout?: () => void;
} = {}) {
  const context = useLogout();
  if (context === null) return null;
  const logout = () => {
    onBeforeLogout?.();
    void context.logout();
  };
  if (menuItem) {
    return (
      <MenuItem disabled={context.busy} onSelect={logout}>
        <SignOutIcon size={18} aria-hidden="true" />
        {context.busy ? '正在退出…' : '退出登录'}
      </MenuItem>
    );
  }
  return (
    <Button
      variant="ghost"
      className="save-status-trigger min-h-10 justify-start text-sm"
      type="button"
      disabled={context.busy}
      onClick={logout}
    >
      {context.busy ? '正在退出…' : '退出登录'}
    </Button>
  );
}

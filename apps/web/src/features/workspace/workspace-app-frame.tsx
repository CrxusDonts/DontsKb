import { BookOpenTextIcon, GearSixIcon, RobotIcon, TrayIcon } from '@phosphor-icons/react';
import type { MouseEvent, ReactNode } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import './workspace-app-frame.css';

export type WorkspaceArea = 'knowledge' | 'captures' | 'agent' | 'settings';

export function WorkspaceAppFrame({
  active,
  children,
  onNavigate,
  settingsHref = '/settings',
  embedded = false,
  navigationDisabled = false,
}: {
  active: WorkspaceArea;
  children: ReactNode;
  onNavigate?: ((href: string) => void) | undefined;
  settingsHref?: string | undefined;
  embedded?: boolean;
  navigationDisabled?: boolean;
}) {
  if (embedded) return children;
  function visit(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(href);
  }
  return (
    <div className="workspace-app-frame">
      <nav
        className="workspace-global-navigation"
        aria-label="主导航"
        inert={navigationDisabled || undefined}
        aria-hidden={navigationDisabled || undefined}
      >
        <a
          className="workspace-global-logo"
          href="/"
          aria-label="DontsKb 首页"
          title="DontsKb"
          onClick={event => visit(event, '/')}
        >
          D
        </a>
        {(
          [
            ['knowledge', '/', '知识库', BookOpenTextIcon],
            ['captures', '/captures', '收集箱', TrayIcon],
            ...(personalAgentEnabled() ? [['agent', '/agent', 'Agent', RobotIcon] as const] : []),
            ['settings', settingsHref, '设置', GearSixIcon],
          ] as const
        ).map(([area, href, label, Icon]) => (
          <a
            key={area}
            className={`workspace-global-link workspace-global-${area}`}
            href={href}
            aria-label={label}
            title={label}
            aria-current={active === area ? 'page' : undefined}
            onClick={event => visit(event, href)}
          >
            <Icon size={20} aria-hidden="true" />
            <span className="workspace-global-label">{label}</span>
          </a>
        ))}
      </nav>
      {children}
    </div>
  );
}

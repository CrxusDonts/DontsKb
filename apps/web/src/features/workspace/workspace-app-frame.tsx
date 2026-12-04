import type { ReactNode } from 'react';
import { TopBar } from '../shell/top-bar';
import { WorkspaceAgentTrigger } from './workspace-agent-toggle';
import { WorkspaceContent } from './workspace-content';
import type { WorkspaceShellProps } from './workspace-shell';

export { WorkspaceAgentTrigger } from './workspace-agent-toggle';

export type WorkspaceArea = 'knowledge' | 'captures' | 'agent' | 'blog' | 'settings';

function areaToContentLayout(active: WorkspaceArea): NonNullable<WorkspaceShellProps['contentLayout']> {
  switch (active) {
    case 'blog':
      return 'blog';
    case 'settings':
      return 'settings';
    case 'agent':
      return 'agent';
    case 'captures':
      return 'collection';
    case 'knowledge':
      return 'home';
  }
}

export function WorkspaceAppFrame({
  active,
  children,
  onNavigate,
  settingsHref = '/settings',
  navigationDisabled = false,
}: {
  active: WorkspaceArea;
  children: ReactNode;
  onNavigate?: ((href: string) => void) | undefined;
  settingsHref?: string | undefined;
  navigationDisabled?: boolean;
}) {
  const pageTopBar =
    active === 'settings' ? undefined : (
      <div className="md:hidden">
        <TopBar
          title={
            active === 'agent'
              ? 'Agent'
              : active === 'blog'
                ? '博客'
                : active === 'captures'
                  ? '收集箱'
                  : '知识库'
          }
          actions={active === 'blog' ? <WorkspaceAgentTrigger /> : undefined}
        />
      </div>
    );
  return (
    <WorkspaceContent
      contentLayout={areaToContentLayout(active)}
      sidebarContext={null}
      pageTopBar={pageTopBar}
      settingsHref={settingsHref}
      navigationDisabled={navigationDisabled}
      onNavigate={onNavigate}
      editor={children}
    />
  );
}

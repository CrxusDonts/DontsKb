import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import {
  AgentInlinePending,
  AllDocsInlinePending,
  BlogInlinePending,
  CapturesInlinePending,
  DocumentInlinePending,
  DocumentRoutePending,
  HomeInlinePending,
  HomeRoutePending,
  SettingsInlinePending,
  ToolRoutePending,
  WorkspaceRoutePending,
} from '../../../src/app/route-shell-skeleton';

it('configures inline pending components on all workspace child routes to prevent nested app shells', () => {
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    sessionAuth: { hasSession: async () => true },
  });

  try {
    const workspaceLayout = appRouter.routesById['/_workspace'];
    const allDocsRoute = appRouter.routesById['/_workspace/all-docs'];
    const homeRoute = appRouter.routesById['/_workspace/'];
    const documentRoute = appRouter.routesById['/_workspace/documents/$documentId'];
    const capturesRoute = appRouter.routesById['/_workspace/captures'];
    const captureDetailRoute = appRouter.routesById['/_workspace/captures/$captureId'];
    const agentRoute = appRouter.routesById['/_workspace/agent'];
    const publishingRoute = appRouter.routesById['/_workspace/publishing'];
    const settingsRoute = appRouter.routesById['/_workspace/settings'];
    const toolRoute = appRouter.routesById['/tool'];

    expect(workspaceLayout.options.pendingComponent).toBe(WorkspaceRoutePending);
    expect(allDocsRoute.options.pendingComponent).toBe(AllDocsInlinePending);
    expect(allDocsRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(homeRoute.options.pendingComponent).toBe(HomeInlinePending);
    expect(homeRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(documentRoute.options.pendingComponent).toBe(DocumentInlinePending);
    expect(documentRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(capturesRoute.options.pendingComponent).toBe(CapturesInlinePending);
    expect(captureDetailRoute.options.pendingComponent).toBe(CapturesInlinePending);
    expect(agentRoute.options.pendingComponent).toBe(AgentInlinePending);
    expect(publishingRoute.options.pendingComponent).toBe(BlogInlinePending);
    expect(settingsRoute.options.pendingComponent).toBe(SettingsInlinePending);
    expect(toolRoute.options.pendingComponent).toBe(ToolRoutePending);
  } finally {
    appRouter.history.destroy();
  }
});

it('renders inline pending placeholders without duplicating the sidebar or full viewport shell', () => {
  const inlineCases = [
    { ui: <AllDocsInlinePending />, label: '正在载入全部文档…' },
    { ui: <HomeInlinePending />, label: '正在载入首页…' },
    { ui: <CapturesInlinePending />, label: '正在载入收集箱…' },
    { ui: <AgentInlinePending />, label: '正在载入 Agent…' },
    { ui: <BlogInlinePending />, label: '正在载入博客…' },
    { ui: <SettingsInlinePending />, label: '正在载入设置…' },
  ];
  for (const { ui, label } of inlineCases) {
    const { container, unmount } = render(ui);
    const status = screen.getByRole('status', { name: label });
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(container.textContent).not.toContain('DontsApp');
    expect(container.querySelector('.workspace-main')).toBeNull();
    expect(container.querySelector('.h-dvh')).toBeNull();
    unmount();
  }

  const { container: docInlineContainer } = render(<DocumentInlinePending />);
  expect(docInlineContainer.firstElementChild).toHaveClass('kb-reading-sheet', 'max-w-[780px]');

  const { container: docFullContainer } = render(<DocumentRoutePending />);
  expect(docFullContainer.querySelector('.kb-reading-sheet.max-w-\\[780px\\]')).not.toBeNull();

  render(<ToolRoutePending />);
  expect(screen.getByRole('status', { name: '正在载入扩展工具…' })).toHaveAttribute('aria-busy', 'true');
});

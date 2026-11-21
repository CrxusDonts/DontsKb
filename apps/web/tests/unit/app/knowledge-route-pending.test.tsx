import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import {
  AllDocsInlinePending,
  DocumentInlinePending,
  DocumentRoutePending,
  HomeInlinePending,
  HomeRoutePending,
  ToolRoutePending,
} from '../../../src/app/route-shell-skeleton';

it('configures inline pending components on knowledge child routes to prevent nested app shells', () => {
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    sessionAuth: { hasSession: async () => true },
  });

  try {
    const allDocsRoute = appRouter.routesById['/_knowledge/all-docs'];
    const homeRoute = appRouter.routesById['/_knowledge/'];
    const documentRoute = appRouter.routesById['/_knowledge/documents/$documentId'];
    const toolRoute = appRouter.routesById['/tool'];

    expect(allDocsRoute.options.pendingComponent).toBe(AllDocsInlinePending);
    expect(allDocsRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(homeRoute.options.pendingComponent).toBe(HomeInlinePending);
    expect(homeRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(documentRoute.options.pendingComponent).toBe(DocumentInlinePending);
    expect(documentRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(toolRoute.options.pendingComponent).toBe(ToolRoutePending);
  } finally {
    appRouter.history.destroy();
  }
});

it('renders inline pending placeholders without duplicating the sidebar or full viewport shell', () => {
  const { container: allDocsContainer } = render(<AllDocsInlinePending />);
  const allDocsStatus = screen.getByRole('status', { name: '正在载入全部文档…' });
  expect(allDocsStatus).toHaveAttribute('aria-busy', 'true');
  expect(allDocsContainer.textContent).not.toContain('DontsKb');
  expect(allDocsContainer.querySelector('.workspace-main')).toBeNull();
  expect(allDocsContainer.querySelector('.h-dvh')).toBeNull();

  const { container: homeContainer } = render(<HomeInlinePending />);
  const homeStatus = screen.getByRole('status', { name: '正在载入首页…' });
  expect(homeStatus).toHaveAttribute('aria-busy', 'true');
  expect(homeContainer.textContent).not.toContain('DontsKb');
  expect(homeContainer.querySelector('.workspace-main')).toBeNull();
  expect(homeContainer.querySelector('.h-dvh')).toBeNull();

  const { container: docInlineContainer } = render(<DocumentInlinePending />);
  expect(docInlineContainer.firstElementChild).toHaveClass('max-w-[680px]', 'pt-9');

  const { container: docFullContainer } = render(<DocumentRoutePending />);
  expect(docFullContainer.querySelector('.max-w-\\[680px\\].pt-9')).not.toBeNull();

  render(<ToolRoutePending />);
  expect(screen.getByRole('status', { name: '正在载入扩展工具…' })).toHaveAttribute('aria-busy', 'true');
});

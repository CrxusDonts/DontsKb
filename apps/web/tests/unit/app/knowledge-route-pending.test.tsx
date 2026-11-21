import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import { AllDocsInlinePending, HomeInlinePending, HomeRoutePending } from '../../../src/app/route-shell-skeleton';

it('configures inline pending components on knowledge child routes to prevent nested app shells', () => {
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    sessionAuth: { hasSession: async () => true },
  });

  try {
    const allDocsRoute = appRouter.routesById['/_knowledge/all-docs'];
    const homeRoute = appRouter.routesById['/_knowledge/'];
    const documentRoute = appRouter.routesById['/_knowledge/documents/$documentId'];

    expect(allDocsRoute.options.pendingComponent).toBe(AllDocsInlinePending);
    expect(allDocsRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(homeRoute.options.pendingComponent).toBe(HomeInlinePending);
    expect(homeRoute.options.pendingComponent).not.toBe(HomeRoutePending);
    expect(documentRoute.options.pendingComponent).toBeDefined();
    expect(documentRoute.options.pendingComponent).not.toBe(HomeRoutePending);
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
});

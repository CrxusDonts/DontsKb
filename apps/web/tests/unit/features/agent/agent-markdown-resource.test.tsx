import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import {
  createDesktopLifecycle,
  configureDesktopDeparture,
  registerDesktopDeparture,
} from '../../../../src/platform/desktop-lifecycle';
import { expect, it, vi } from 'vitest';
import { AgentMarkdown } from '../../../../src/features/agent/agent-markdown';

const attempted = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/features/agent/agent-highlighted-code', () => {
  attempted();
  throw new Error('Missing deployed chunk');
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock('../../../../src/platform/runtime', () => ({ getPlatform: () => ({ apiOrigin: 'http://localhost:3000' }) }));
it('keeps code and surrounding workspace mounted when its lazy highlighting module is unavailable', async () => {
  const reload = vi.fn(async () => {});
  const guard = vi.fn(async () => false);
  const lifecycle = createDesktopLifecycle({ complete: async () => {}, reload, report: () => {} });
  configureDesktopDeparture(lifecycle.register);
  function Editor() {
    useEffect(() => registerDesktopDeparture(guard), []);
    return <textarea aria-label="未保存正文" defaultValue="未保存正文" />;
  }
  render(
    <>
      <Editor />
      <AgentMarkdown text={'```ts\nconst saved = false;\n```'} />
    </>,
  );
  await expect.poll(() => screen.getByRole('button', { name: /复制/ })).toBeTruthy();
  await act(async () => {
    await expect.poll(() => attempted.mock.calls.length).toBeGreaterThan(0);
    await new Promise(resolve => setTimeout(resolve, 100));
  });
  expect(screen.getByRole('textbox', { name: '未保存正文' })).toHaveValue('未保存正文');
  expect(screen.getByText('const saved = false;')).toBeInTheDocument();
  await lifecycle.reload();
  expect(guard).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
  configureDesktopDeparture(undefined);
});

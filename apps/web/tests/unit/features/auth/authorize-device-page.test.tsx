import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi, beforeEach } from 'vitest';

import { AuthorizeDevicePage } from '../../../../src/features/auth/authorize-device-page';

const api = vi.hoisted(() => ({ POST: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api }));

function renderPage(userCode?: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthorizeDevicePage {...(userCode === undefined ? {} : { userCode })} />
    </QueryClientProvider>,
  );
}

const pending = {
  displayName: 'dontskb CLI on dev-box',
  status: 'pending' as const,
  createdAt: '2026-09-11T00:00:00.000Z',
  expiresAt: '2026-09-11T00:15:00.000Z',
};

beforeEach(() => {
  api.POST.mockReset();
});

it('explains a missing user code without any API call', () => {
  renderPage();
  expect(screen.getByText('缺少确认码')).toBeInTheDocument();
  expect(api.POST).not.toHaveBeenCalled();
});

it.each(['SHORT', 'ABCD 2345!!', 'abcd-2345x'])('rejects malformed user code %s locally', code => {
  renderPage(code);
  expect(screen.getByText('确认码格式不正确')).toBeInTheDocument();
  expect(api.POST).not.toHaveBeenCalled();
});

it('normalizes lowercase codes before inspecting', async () => {
  api.POST.mockResolvedValue({ data: { ...pending, status: 'pending' } });
  renderPage('abcd-2345');
  await screen.findByText('CLI 访问请求');
  expect(api.POST).toHaveBeenCalledWith('/api/v1/auth/device/inspect', { body: { userCode: 'ABCD-2345' } });
});

it('shows request facts and an untrusted-name warning for a pending request', async () => {
  api.POST.mockResolvedValue({ data: pending });
  renderPage('ABCD-2345');
  expect(await screen.findByText('CLI 访问请求')).toBeInTheDocument();
  expect(screen.getByText('dontskb CLI on dev-box')).toBeInTheDocument();
  expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
  expect(screen.getByText(/不代表可信身份/)).toBeInTheDocument();
  expect(api.POST).toHaveBeenCalledTimes(1);
});

it('sends the allow decision and reports the grant', async () => {
  api.POST.mockResolvedValueOnce({ data: pending });
  api.POST.mockResolvedValueOnce({ data: { status: 'approved' } });
  renderPage('ABCD-2345');
  fireEvent.click(await screen.findByRole('button', { name: '允许' }));
  expect(await screen.findByText('已允许访问')).toBeInTheDocument();
  expect(api.POST).toHaveBeenLastCalledWith('/api/v1/auth/device/decision', {
    body: { userCode: 'ABCD-2345', decision: 'allow' },
  });
});

it('reports a denial without offering further actions', async () => {
  api.POST.mockResolvedValueOnce({ data: pending });
  api.POST.mockResolvedValueOnce({ data: { status: 'denied' } });
  renderPage('ABCD-2345');
  fireEvent.click(await screen.findByRole('button', { name: '拒绝' }));
  expect(await screen.findByText('已拒绝访问')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '允许' })).not.toBeInTheDocument();
});

it('keeps the request form usable when the decision call fails', async () => {
  api.POST.mockResolvedValueOnce({ data: pending });
  api.POST.mockRejectedValueOnce(new Error('网络中断'));
  renderPage('ABCD-2345');
  fireEvent.click(await screen.findByRole('button', { name: '允许' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('网络中断');
  expect(screen.getByRole('button', { name: '允许' })).toBeEnabled();
});

it('explains requests that are no longer pending', async () => {
  api.POST.mockResolvedValue({ data: { ...pending, status: 'denied' } });
  renderPage('ABCD-2345');
  expect(await screen.findByText('请求不在等待状态')).toBeInTheDocument();
  expect(screen.getByText(/已过期或已被拒绝/)).toBeInTheDocument();
});

it('reports inspection failures', async () => {
  api.POST.mockRejectedValue(new Error('确认码可能不正确，或请求已过期。'));
  renderPage('ABCD-2345');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('确认码可能不正确'));
});

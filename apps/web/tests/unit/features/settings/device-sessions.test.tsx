import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { deferred } from '../../../support/deferred';
import { DeviceSessionsSection } from '../../../../src/features/settings/device-sessions';

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
const confirmAction = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => api }));
vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction }));

function reply(value: { data?: unknown; error?: unknown }) {
  return value.error
    ? {
        error: { code: 'invalid_input', desc: '操作失败，请重试。', data: null },
        response: new Response(null, { status: 400 }),
      }
    : {
        data: {
          code: 'success',
          desc: '成功',
          data:
            value.data && typeof value.data === 'object' && 'items' in value.data
              ? { total: (value.data.items as unknown[]).length, page: 1, pageSize: 20, ...value.data }
              : (value.data ?? null),
        },
        response: new Response(null, { status: 200 }),
      };
}

function renderSection() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DeviceSessionsSection />
    </QueryClientProvider>,
  );
}

function session(overrides: Partial<{ id: string; clientName: string | null; revokedAt: string | null }> = {}) {
  return {
    id: overrides.id ?? '0b9e6c1e-1111-4222-8333-444455556666',
    clientName: overrides.clientName !== undefined ? overrides.clientName : 'dontskb CLI on dev-box',
    createdAt: '2026-09-11T01:00:00.000Z',
    expiresAt: '2026-09-18T01:00:00.000Z',
    revokedAt: overrides.revokedAt !== undefined ? overrides.revokedAt : null,
  };
}

beforeEach(() => {
  // Only freeze Date: query notifications and Testing Library waits use real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-12T01:00:00.000Z'));
  api.GET.mockReset();
  api.POST.mockReset();
  confirmAction.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

it('lists device sessions with status and timestamps', async () => {
  api.GET.mockResolvedValue(
    reply({
      data: {
        items: [
          session(),
          session({
            id: '0b9e6c1e-aaaa-4222-8333-444455556666',
            clientName: 'stale',
            revokedAt: '2026-09-11T02:00:00.000Z',
          }),
        ],
      },
    }),
  );
  renderSection();
  expect(await screen.findByText('dontskb CLI on dev-box')).toBeInTheDocument();
  expect(screen.getByText('stale')).toBeInTheDocument();
  expect(screen.getByText('已撤销')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '撤销' })).toBeInTheDocument();
});

it('shows the empty state with guidance for managing CLI access', async () => {
  api.GET.mockResolvedValue(reply({ data: { items: [] } }));
  renderSection();
  expect(await screen.findByText('还没有登录过的 CLI 或浏览器扩展。')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
});

it.each(['2026-09-18T01:00:00.000Z', '2030-01-01T00:00:00.000Z'])(
  'does not offer revocation at or after expiration (%s)',
  async now => {
    vi.setSystemTime(new Date(now));
    api.GET.mockResolvedValue(reply({ data: { items: [session()] } }));
    renderSection();
    expect(await screen.findByText('已过期')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  },
);

it('revokes after explicit confirmation and refreshes the list', async () => {
  api.GET.mockResolvedValue(reply({ data: { items: [session()] } }));
  api.POST.mockResolvedValue(reply({ data: undefined }));
  confirmAction.mockResolvedValue(true);
  renderSection();
  fireEvent.click(await screen.findByRole('button', { name: '撤销' }));
  expect(confirmAction).toHaveBeenCalledWith(
    expect.stringContaining('立即失去访问权限'),
    expect.objectContaining({ confirmLabel: '撤销授权' }),
  );
  await waitFor(() =>
    expect(api.POST).toHaveBeenCalledWith('/api/v1/auth/devices/{id}/revoke', {
      params: { path: { id: '0b9e6c1e-1111-4222-8333-444455556666' } },
    }),
  );
  expect(await screen.findByText('已撤销该设备的授权。')).toBeInTheDocument();
  expect(api.GET).toHaveBeenCalledTimes(2);
});

it('keeps the session when the user cancels the confirmation', async () => {
  api.GET.mockResolvedValue(reply({ data: { items: [session()] } }));
  confirmAction.mockResolvedValue(false);
  renderSection();
  fireEvent.click(await screen.findByRole('button', { name: '撤销' }));
  await waitFor(() => expect(confirmAction).toHaveBeenCalled());
  expect(api.POST).not.toHaveBeenCalled();
});

it('reports a failed revoke and restores the button', async () => {
  api.GET.mockResolvedValue(reply({ data: { items: [session()] } }));
  api.POST.mockRejectedValue(new Error('网络中断'));
  confirmAction.mockResolvedValue(true);
  renderSection();
  fireEvent.click(await screen.findByRole('button', { name: '撤销' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('网络中断');
  expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled();
});
it('reads actual device pages so authorizations beyond the first twenty remain manageable', async () => {
  api.GET.mockResolvedValueOnce(reply({ data: { items: [session()], total: 21, page: 1, pageSize: 20 } }));
  const more = deferred<ReturnType<typeof reply>>();
  api.GET.mockReturnValueOnce(more.promise);
  api.GET.mockResolvedValueOnce(
    reply({
      data: { items: [session({ id: 'second', clientName: 'second-page-device' })], total: 21, page: 2, pageSize: 20 },
    }),
  );
  renderSection();
  fireEvent.click(await screen.findByRole('button', { name: '加载更多' }));
  expect(await screen.findByRole('button', { name: '正在加载更多设备…' })).toBeDisabled();
  expect(screen.getByText('dontskb CLI on dev-box')).toBeVisible();
  more.resolve(reply({ error: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent('无法加载更多设备');
  fireEvent.click(screen.getByRole('button', { name: '重试加载更多设备' }));
  expect(await screen.findByText('second-page-device')).toBeInTheDocument();
  expect(api.GET).toHaveBeenLastCalledWith('/api/v1/auth/devices', { params: { query: { page: 2, pageSize: 20 } } });
  expect(screen.queryByRole('button', { name: '加载更多' })).not.toBeInTheDocument();
  expect(screen.getByText('dontskb CLI on dev-box')).toBeInTheDocument();
});

it('waits for confirmation to resolve before sending any revoke', async () => {
  api.GET.mockResolvedValue(reply({ data: { items: [session()] } }));
  let confirm!: (value: boolean) => void;
  confirmAction.mockReturnValue(
    new Promise<boolean>(resolve => {
      confirm = resolve;
    }),
  );
  renderSection();
  fireEvent.click(await screen.findByRole('button', { name: '撤销' }));
  expect(api.POST).not.toHaveBeenCalled();
  confirm(false);
  await waitFor(() => expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled());
  expect(api.POST).not.toHaveBeenCalled();
});

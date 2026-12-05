import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceActivity } from '../../../../src/features/workspace/workspace-activity';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
}));

vi.mock('../../../../src/app/providers', () => ({
  useBackendClient: () => ({ GET: mocks.get }),
}));

vi.mock('../../../../src/features/auth/auth-client', () => ({
  authSession: {
    createSessionGuard: () => () => true,
  },
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: Record<string, unknown>) => <a {...props}>{children as never}</a>,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function summaryPayload(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      code: 'success',
      desc: '',
      data: {
        from: '2026-11-06',
        to: '2026-12-05',
        editedPages: 18,
        newCaptures: 10,
        activeDays: 12,
        activeConversations: 22,
        modelRequests: 413,
        knownTokens: 1_280_000,
        unknownRequests: 0,
        topModel: 'Gemini 2.5 Pro',
        days: [{ date: '2026-12-05', editedPages: 2, newCaptures: 2, activeConversations: 4 }],
        ...overrides,
      },
    },
    error: undefined,
    response: new Response(null, { status: 200 }),
  };
}

function mountActivity() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WorkspaceActivity accountId="user-1" clock={{ today: '2026-12-05', timeZone: 'Asia/Shanghai' }} />
    </QueryClientProvider>,
  );
}

describe('workspace activity stability', () => {
  afterEach(() => {
    mocks.get.mockReset();
  });

  it('keeps previous activity visible while switching ranges and shows inline header status', async () => {
    const pending7d = deferred<ReturnType<typeof summaryPayload>>();
    mocks.get.mockImplementation((path: string, init?: { params?: { query?: { range?: string } } }) => {
      if (path === '/api/v1/workspace/activity' && init?.params?.query?.range === '7d') {
        return pending7d.promise;
      }
      return Promise.resolve(summaryPayload());
    });

    const user = userEvent.setup();
    mountActivity();

    const region = screen.getByRole('region', { name: '工作区活动' });
    expect(await within(region).findByText('413')).toBeVisible();
    expect(within(region).getByText('18')).toBeVisible();

    await user.click(within(region).getByRole('button', { name: '7 天' }));

    // Previous metrics & calendar stay mounted while 7d is loading, with inline status spinner.
    expect(within(region).getByRole('status', { name: '正在加载工作区活动' })).toBeVisible();
    expect(within(region).getByText('413')).toBeVisible();
    expect(within(region).getByText('18')).toBeVisible();

    pending7d.resolve(
      summaryPayload({
        from: '2026-11-29',
        editedPages: 9,
        newCaptures: 3,
        activeDays: 4,
        modelRequests: 62,
      }),
    );

    expect(await within(region).findByText('62')).toBeVisible();
    const totals = within(region).getByRole('group', { name: '所选范围合计' });
    expect(within(totals).getByText('9')).toBeVisible();
    expect(within(region).queryByRole('status', { name: '正在加载工作区活动' })).not.toBeInTheDocument();
  });

  it('keeps current day activity items visible while loading the next page', async () => {
    const pendingPage2 = deferred<{
      data: { code: string; desc: string; data: Record<string, unknown> };
      error: undefined;
      response: Response;
    }>();
    mocks.get.mockImplementation((path: string, init?: { params?: { query?: { page?: number } } }) => {
      if (path === '/api/v1/workspace/activity') {
        return Promise.resolve(summaryPayload());
      }
      if (path === '/api/v1/workspace/activity/day') {
        if (init?.params?.query?.page === 2) {
          return pendingPage2.promise;
        }
        return Promise.resolve({
          data: {
            code: 'success',
            desc: '',
            data: {
              items: [{ kind: 'document', id: 'doc-1', title: '第一页文章' }],
              total: 2,
              page: 1,
              pageSize: 1,
            },
          },
          error: undefined,
          response: new Response(null, { status: 200 }),
        });
      }
      return Promise.resolve(summaryPayload());
    });

    const user = userEvent.setup();
    mountActivity();

    await user.click(await screen.findByRole('button', { name: '查看当天' }));
    const dialog = await screen.findByRole('dialog', { name: '12 月 5 日的活动' });
    expect(await within(dialog).findByText('第一页文章')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: '下一页' }));

    // Page 1 items stay visible instead of collapsing to "正在加载当天活动…".
    expect(within(dialog).getByText('第一页文章')).toBeVisible();
    expect(within(dialog).queryByText('正在加载当天活动…')).not.toBeInTheDocument();

    pendingPage2.resolve({
      data: {
        code: 'success',
        desc: '',
        data: {
          items: [{ kind: 'document', id: 'doc-2', title: '第二页文章' }],
          total: 2,
          page: 2,
          pageSize: 1,
        },
      },
      error: undefined,
      response: new Response(null, { status: 200 }),
    });

    expect(await within(dialog).findByText('第二页文章')).toBeVisible();
  });
});

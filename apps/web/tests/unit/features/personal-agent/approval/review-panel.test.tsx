import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReviewHost } from '../../../../../src/features/personal-agent/approval/review-host';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../../../src/features/personal-agent/proposals/proposal-controller';

vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'http://local', storage: localStorage }),
}));
const proposal = {
  id: 'p',
  taskId: 't',
  kind: 'document_create' as const,
  targetId: 'new',
  baseRevision: 0,
  goalRevision: 1,
  summary: '包含正文',
  digest: 'a'.repeat(64),
  status: 'pending' as const,
  expiresAt: '2099-01-01T00:00:00Z',
};
const detail = {
  proposal,
  beforeTitle: '',
  beforeMarkdown: '',
  beforeContent: null,
  afterTitle: '新文章',
  afterMarkdown: '一份正文',
  afterContent: null,
  warnings: [],
  changedBlockIds: [],
  artifacts: [],
};
const api = { proposal: vi.fn(async () => detail), decide: vi.fn() } as unknown as PersonalAgentApi;
function mount(embedded: boolean) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewHost embedded={embedded}>
        <div>
          会话内容
          <ProposalViewer
            proposal={proposal}
            api={api}
            scope="review"
            close={() => {}}
            refresh={() => {}}
            presentation="inline"
          />
        </div>
      </ReviewHost>
    </QueryClientProvider>,
  );
}
it('replaces the context sidebar content in place and returns focus', async () => {
  mount(true);
  const trigger = await screen.findByRole('button', { name: '查看差异' });
  fireEvent.click(trigger);
  expect(await screen.findByRole('region', { name: '审阅文章' })).toBeVisible();
  expect(screen.getByText('会话内容').parentElement).toHaveClass('hidden');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: '查看差异' })).not.toBeInTheDocument();
  expect(screen.queryByText(/源码 SHA|校验记录/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '返回对话' }));
  await waitFor(() => expect(trigger).toHaveFocus());
});
it('opens the same review in the page sheet', async () => {
  mount(false);
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  const dialog = await screen.findByRole('dialog', { name: '审阅文章' });
  expect(dialog).toBeVisible();
  expect(screen.getByLabelText('审阅内容')).toHaveTextContent('一份正文');
  expect(within(dialog).queryByRole('button', { name: '关闭' })).not.toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: '确认保存' })).toBeEnabled();
});
it.each([false, true])(
  'does not close a later review when an earlier confirmation resolves (returnToFirst=%s)',
  async returnToFirst => {
    localStorage.clear();
    let resolve!: (value: unknown) => void;
    const second = { ...proposal, id: 'p2', summary: '第二篇' };
    const decide = vi.fn(
      () =>
        new Promise(done => {
          resolve = done;
        }),
    );
    const deferredApi = {
      proposal: vi.fn(async (id: string) => ({
        ...detail,
        proposal: id === 'p2' ? second : proposal,
        afterTitle: id === 'p2' ? '第二篇' : '第一篇',
      })),
      decide,
    } as unknown as PersonalAgentApi;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReviewHost>
          <ProposalViewer
            proposal={proposal}
            api={deferredApi}
            scope="race"
            close={() => {}}
            refresh={() => {}}
            presentation="inline"
          />
          <ProposalViewer
            proposal={second}
            api={deferredApi}
            scope="race"
            close={() => {}}
            refresh={() => {}}
            presentation="inline"
          />
        </ReviewHost>
      </QueryClientProvider>,
    );
    const triggers = await screen.findAllByRole('button', { name: '查看差异' });
    fireEvent.click(triggers[0]!);
    const dialog = await screen.findByRole('dialog', { name: '审阅文章' });
    fireEvent.click(await within(dialog).findByRole('button', { name: '确认保存' }));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '返回对话' }));
    fireEvent.click(triggers[1]!);
    expect(await screen.findByText('新建《第二篇》', { selector: 'h2' })).toBeVisible();
    if (returnToFirst) {
      fireEvent.click(screen.getByRole('button', { name: '返回对话' }));
      fireEvent.click(triggers[0]!);
      expect(await screen.findByText('新建《第一篇》', { selector: 'h2' })).toBeVisible();
    }
    resolve({
      ...proposal,
      status: 'applied',
      receipt: {
        action: 'document_create',
        targetId: 'saved',
        operationId: 'op',
        revision: 1,
        resultHash: 'hash',
        changedBlockIds: [],
      },
    });
    await waitFor(() =>
      expect(screen.getByText(returnToFirst ? '新建《第一篇》' : '新建《第二篇》', { selector: 'h2' })).toBeVisible(),
    );
    expect(screen.getByRole('dialog', { name: '审阅文章' })).toBeVisible();
  },
);
it('exposes the selected review view and keeps the primary action visually primary', async () => {
  const edit = { ...proposal, kind: 'document_edit' as const, baseRevision: 1 };
  const editApi = {
    proposal: async () => ({
      ...detail,
      proposal: edit,
      beforeTitle: '原文',
      beforeMarkdown: '旧内容',
      afterTitle: '新文',
      afterMarkdown: '新内容',
    }),
  } as unknown as PersonalAgentApi;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewHost>
        <ProposalViewer
          proposal={edit}
          api={editApi}
          scope="modes"
          close={() => {}}
          refresh={() => {}}
          presentation="inline"
        />
      </ReviewHost>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  expect(await screen.findByRole('tab', { name: '正文预览', selected: true })).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '查看差异' }), { button: 0 });
  expect(screen.getByRole('tab', { name: '查看差异', selected: true })).toBeVisible();
  const dialog = screen.getByRole('dialog', { name: '审阅文章' });
  expect(within(dialog).getByRole('button', { name: '确认保存' })).toHaveAttribute('data-variant', 'primary');
});

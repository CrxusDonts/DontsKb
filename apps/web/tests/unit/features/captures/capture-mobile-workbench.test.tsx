import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CaptureFilterNavigationContext,
  filtersFromSearch,
  useCaptureFilterController,
} from '../../../../src/features/captures/listing/capture-filter-model';
import { CaptureWorkbench } from '../../../../src/features/captures/capture-workbench';
import { InboxSidebar } from '../../../../src/features/captures/listing/inbox-sidebar';
import { captureFixture } from './capture-fixture';

const runtime = vi.hoisted(() => ({ kind: 'mobile' }));
const auth = vi.hoisted(() => ({ generation: 0 }));
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
const backend = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));
vi.mock('../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ kind: runtime.kind, apiOrigin: 'https://test.example' }),
}));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => backend }));
vi.mock('../../../../src/features/auth/auth-client', async () => {
  const stub = (await import('../../../support/auth-client-stub')).authClientStub();
  return {
    ...stub,
    authSession: {
      ...stub.authSession,
      createSessionGuard: () => {
        const generation = auth.generation;
        return () => generation === auth.generation;
      },
    },
  };
});
vi.mock('../../../../src/features/captures/composing/capture-composer', () => ({
  CaptureComposer: ({ open, onClose }: { open: boolean; onClose: () => void }) => {
    const [text, setText] = useState('');
    return open ? (
      <div role="dialog" aria-label="快捷收集测试">
        <input aria-label="收集测试草稿" value={text} onChange={event => setText(event.target.value)} />
        <button type="button" onClick={onClose}>
          关闭测试收集
        </button>
      </div>
    ) : null;
  },
}));
vi.mock('../../../../src/features/auth/logout-button', () => ({ useLogoutDeparture: () => () => () => {} }));
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => undefined,
  Link: ({ children }: { children: React.ReactNode }) => <a href="/captures/test">{children}</a>,
}));

function setup(detail = false, capture = captureFixture(), inlineNavigation = false) {
  api.GET.mockResolvedValue({ data: capture, response: new Response() });
  backend.GET.mockResolvedValue({
    data: { code: 'success', desc: '成功', data: { ...capture, linkedDocuments: [] } },
    response: new Response(),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CaptureWorkbench
        inlineNavigation={inlineNavigation}
        filters={{}}
        onFiltersChange={vi.fn()}
        initialId={detail ? capture.id : undefined}
        api={{ list: async () => ({ items: [capture], nextCursor: null }) }}
      />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  runtime.kind = 'mobile';
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  api.GET.mockReset();
  api.POST.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens quick collection through the shared event without mutating or reordering loaded cards', async () => {
  setup();
  await screen.findByRole('searchbox', { name: '搜索收集' });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  const order = Array.from(document.querySelectorAll('[data-capture-id]')).map(card =>
    card.getAttribute('data-capture-id'),
  );
  const event = vi.fn();
  window.addEventListener('dontskb:capture-compose', event);
  try {
    await waitFor(() => expect(screen.getByRole('button', { name: '添加图片或文件' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: '添加图片或文件' }));
    await screen.findByRole('dialog', { name: '快捷收集测试' });
    expect(event).not.toHaveBeenCalled();
    expect(
      Array.from(document.querySelectorAll('[data-capture-id]')).map(card => card.getAttribute('data-capture-id')),
    ).toEqual(order);
    expect(api.POST).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:capture-compose', event);
  }
});

it('retains desktop search and collection controls without adding mobile handoff', async () => {
  runtime.kind = 'web';
  const view = setup(true);
  await screen.findByRole('searchbox', { name: '搜索收集' });
  expect(await screen.findByRole('button', { name: '添加图片或文件' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '交给 Agent' })).not.toBeInTheDocument();
  expect(view.container.querySelector('.capture-mobile-collect')).not.toBeInTheDocument();
});

it('preserves mounted list nodes and order while opening and closing a detail', async () => {
  setup();
  const link = await screen.findByRole('link', { name: '打开卡片：站点标题' });
  const list = document.querySelector('.capture-inbox');
  const card = document.querySelector('[data-capture-id]');
  fireEvent.click(link);
  await screen.findByRole('button', { name: '返回收集箱' });
  expect(document.querySelector('.capture-inbox')).toBe(list);
  expect(document.querySelector('[data-capture-id]')).toBe(card);
  fireEvent.click(screen.getByRole('button', { name: '返回收集箱' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '交给 Agent' })).not.toBeInTheDocument());
  expect(document.querySelector('.capture-inbox')).toBe(list);
  expect(document.querySelector('[data-capture-id]')).toBe(card);
});

it.each([false, true])('keeps quick collection reachable outside hidden list streams with detail=%s', async detail => {
  const style = document.createElement('style');
  style.textContent = '.capture-workbench[data-detail-open="true"] > .capture-workbench-stream { display: none; }';
  document.head.appendChild(style);
  try {
    const subscriptions = vi.spyOn(window, 'addEventListener');
    const view = setup(detail);
    if (detail) await screen.findByRole('heading', { name: '站点标题', level: 1 });
    else await screen.findByRole('searchbox', { name: '搜索收集' });
    expect(subscriptions.mock.calls.filter(call => call[0] === 'dontskb:capture-compose')).toHaveLength(1);
    const button = await screen.findByRole('button', { name: '添加图片或文件' });
    await waitFor(() => expect(button).not.toBeDisabled());
    expect(button).toBeVisible();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: '快捷收集测试' });
    expect(dialog).toBeVisible();
    fireEvent.change(screen.getByLabelText('收集测试草稿'), { target: { value: '未发送的收集草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '关闭测试收集' }));
    expect(screen.queryByRole('dialog', { name: '快捷收集测试' })).not.toBeInTheDocument();
    // Workspace Agent navigation hides and later shows this same mounted workspace.
    view.container.style.visibility = 'hidden';
    view.container.style.visibility = 'visible';
    const returned = screen.getByRole('button', { name: '添加图片或文件' });
    expect(returned).toBe(button);
    await waitFor(() => expect(returned).not.toBeDisabled());
    fireEvent.click(returned);
    await screen.findByRole('dialog', { name: '快捷收集测试' });
    expect(screen.getByLabelText('收集测试草稿')).toHaveValue('未发送的收集草稿');
    expect(screen.getAllByRole('button', { name: '添加图片或文件' })).toHaveLength(1);
  } finally {
    style.remove();
  }
});

it('keeps unsupported Agent handoff out of the compact plugin inspector', async () => {
  setup(true, captureFixture(), true);
  await screen.findByRole('button', { name: '返回收集箱' });
  await screen.findByRole('heading', { level: 1, name: '站点标题' });
  expect(screen.queryByRole('button', { name: '交给 Agent' })).not.toBeInTheDocument();
});

it('routes sidebar filters through the real detail departure guard and clears selection on acceptance', async () => {
  const capture = captureFixture();
  const onFiltersChange = vi.fn();
  backend.GET.mockResolvedValue({
    data: { code: 'success', desc: '成功', data: { ...capture, linkedDocuments: [] } },
    response: new Response(),
  });
  const captureApi = { list: async () => ({ items: [capture], nextCursor: null, total: 1 }) };
  function Demo() {
    const controller = useCaptureFilterController();
    return (
      <CaptureFilterNavigationContext.Provider value={controller}>
        <InboxSidebar api={captureApi} filters={filtersFromSearch({})} onFiltersChange={controller.changeFilters} />
        <CaptureWorkbench api={captureApi} filters={{}} initialId={capture.id} onFiltersChange={onFiltersChange} />
      </CaptureFilterNavigationContext.Provider>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Demo />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByLabelText('编辑标题和备注'));
  fireEvent.change(await screen.findByRole('textbox', { name: '我的标题' }), { target: { value: '未保存的标题' } });
  fireEvent.click(screen.getByRole('button', { name: /^已整理/ }));
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  expect(onFiltersChange).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: '我的标题' })).toHaveValue('未保存的标题');
  fireEvent.click(screen.getByRole('button', { name: /^已整理/ }));
  fireEvent.click(await screen.findByRole('button', { name: '仍然离开' }));
  await waitFor(() => expect(onFiltersChange).toHaveBeenCalledWith({ organizationState: 'organized' }));
  expect(screen.queryByRole('textbox', { name: '我的标题' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: '选择：站点标题' }));
  await screen.findByRole('button', { name: '取消选择' });
  fireEvent.click(screen.getByRole('button', { name: /^已归档/ }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '取消选择' })).not.toBeInTheDocument());
});

it('offers the three compact kit filters in plugin workbenches', () => {
  const capture = captureFixture();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureWorkbench
        compactFilters
        inlineNavigation
        filters={{ source: 'agent' }}
        onFiltersChange={vi.fn()}
        api={{ list: async () => ({ items: [capture], nextCursor: null }) }}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('combobox', { name: '整理状态' })).toHaveTextContent('未整理');
  expect(screen.getByRole('combobox', { name: '按种类筛选' })).toHaveTextContent('全部种类');
  expect(screen.getByRole('combobox', { name: '按来源筛选' })).toHaveTextContent('Agent');
});

it('defers search URL changes until composition ends', async () => {
  const onFiltersChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureWorkbench
        filters={{}}
        onFiltersChange={onFiltersChange}
        api={{ list: async () => ({ items: [], nextCursor: null }) }}
      />
    </QueryClientProvider>,
  );
  const search = screen.getByRole('searchbox', { name: '搜索收集' });
  fireEvent.compositionStart(search);
  await act(async () => {
    fireEvent.change(search, { target: { value: '输入' } });
  });
  expect(onFiltersChange).not.toHaveBeenCalled();
  fireEvent.compositionEnd(search, { data: '输入' });
  await waitFor(() =>
    expect(onFiltersChange).toHaveBeenCalledExactlyOnceWith({ organizationState: 'pending', query: '输入' }),
  );
});

it('restores the active search after detail departure is rejected', async () => {
  setup(true);
  fireEvent.click(await screen.findByLabelText('编辑标题和备注'));
  fireEvent.change(await screen.findByRole('textbox', { name: '我的标题' }), { target: { value: '未保存的标题' } });
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索收集' }), { target: { value: '被拒绝的筛选' } });
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  await waitFor(() => expect(screen.getByRole('searchbox', { name: '搜索收集' })).toHaveValue(''));
  expect(screen.getByRole('textbox', { name: '我的标题' })).toHaveValue('未保存的标题');
});

it('disables every sidebar filter while an unknown batch command is frozen', async () => {
  const capture = captureFixture();
  const captureApi = { list: async () => ({ items: [capture], nextCursor: null, total: 1 }) };
  const workflowApi = {
    pages: async () => [],
    batch: async () => {
      throw new Error('unknown outcome');
    },
    preview: vi.fn(),
    confirm: vi.fn(),
  };
  function Demo() {
    const controller = useCaptureFilterController();
    return (
      <CaptureFilterNavigationContext.Provider value={controller}>
        <InboxSidebar api={captureApi} filters={filtersFromSearch({})} onFiltersChange={controller.changeFilters} />
        <CaptureWorkbench api={captureApi} workflowApi={workflowApi} filters={{}} onFiltersChange={vi.fn()} />
      </CaptureFilterNavigationContext.Provider>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Demo />
    </QueryClientProvider>,
  );
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  fireEvent.click(screen.getByRole('checkbox', { name: '选择：站点标题' }));
  fireEvent.click(await screen.findByRole('button', { name: '归档' }));
  const sidebar = within(screen.getByRole('navigation', { name: '收集箱筛选' }));
  await waitFor(() => {
    for (const control of [...sidebar.getAllByRole('button'), ...sidebar.getAllByRole('radio')])
      expect(control).toBeDisabled();
  });
});

it('cancels a pending debounced search when another filter replaces its scope', async () => {
  const onFiltersChange = vi.fn();
  function Demo() {
    const [archived, setArchived] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setArchived(true)}>
          外部切换归档
        </button>
        <CaptureWorkbench
          filters={archived ? { organizationState: 'archived' } : {}}
          onFiltersChange={onFiltersChange}
          api={{ list: async () => ({ items: [], nextCursor: null }) }}
        />
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Demo />
    </QueryClientProvider>,
  );
  const search = screen.getByRole('searchbox', { name: '搜索收集' });
  fireEvent.change(search, { target: { value: '旧筛选的搜索' } });
  fireEvent.click(screen.getByRole('button', { name: '外部切换归档' }));
  await waitFor(() => expect(search).toHaveValue(''));
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 300));
  });
  expect(onFiltersChange).not.toHaveBeenCalled();
});

it('keeps unsaved detail edits when a batch departure is rejected', async () => {
  const capture = captureFixture();
  backend.GET.mockResolvedValue({
    data: { code: 'success', desc: '成功', data: { ...capture, linkedDocuments: [] } },
    response: new Response(),
  });
  const batch = vi.fn(async input => ({ clientOperationId: input.clientOperationId, items: [] }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CaptureWorkbench
        inlineNavigation
        filters={{}}
        onFiltersChange={vi.fn()}
        api={{ list: async () => ({ items: [capture], nextCursor: null }) }}
        workflowApi={{ pages: async () => [], batch, preview: vi.fn(), confirm: vi.fn() }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('checkbox', { name: '选择：站点标题' }));
  fireEvent.click(screen.getByRole('link', { name: '打开卡片：站点标题' }));
  fireEvent.click(await screen.findByLabelText('编辑标题和备注'));
  fireEvent.change(await screen.findByRole('textbox', { name: '我的标题' }), { target: { value: '未保存的编辑' } });
  fireEvent.click(within(screen.getByRole('group', { name: '批量整理操作' })).getByRole('button', { name: '归档' }));
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  expect(batch).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: '我的标题' })).toHaveValue('未保存的编辑');
});

it('returns focus and the actual main scroll position after closing inline detail', async () => {
  const view = setup();
  const main = document.createElement('main');
  view.container.parentNode!.insertBefore(main, view.container);
  main.appendChild(view.container);
  main.scrollTop = 246;
  const link = await screen.findByRole('link', { name: '打开卡片：站点标题' });
  link.focus();
  fireEvent.click(link);
  await screen.findByRole('heading', { name: '站点标题', level: 1 });
  main.scrollTop = 0;
  fireEvent.click(screen.getByRole('button', { name: /关闭详情|返回收集箱/ }));
  await waitFor(() => expect(link).toHaveFocus());
  expect(main.scrollTop).toBe(246);
  main.remove();
});

it('offers only restoration for trashed selections and never exposes list preview alerts', async () => {
  const capture = captureFixture({ trashedAt: '2026-11-08T00:00:00Z', previewStatus: 'unavailable' });
  const batch = vi.fn(async input => ({ clientOperationId: input.clientOperationId, items: [] }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureWorkbench
        filters={{ trashed: true }}
        onFiltersChange={vi.fn()}
        api={{ list: async () => ({ items: [capture], nextCursor: null }) }}
        workflowApi={{ pages: async () => [], batch, preview: vi.fn(), confirm: vi.fn() }}
      />
    </QueryClientProvider>,
  );
  const checkbox = await screen.findByRole('checkbox', { name: '选择：站点标题' });
  fireEvent.click(checkbox);
  const bar = await screen.findByRole('group', { name: '批量整理操作' });
  expect(within(bar).queryByRole('button', { name: '合并成新文章' })).not.toBeInTheDocument();
  expect(within(bar).queryByRole('button', { name: '关联页面' })).not.toBeInTheDocument();
  expect(within(bar).queryByRole('button', { name: '追加到文章…' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(within(bar).getByRole('button', { name: '恢复选中' }));
  await waitFor(() =>
    expect(batch).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'restore', items: [{ id: capture.id, baseRevision: capture.revision }] }),
    ),
  );
});

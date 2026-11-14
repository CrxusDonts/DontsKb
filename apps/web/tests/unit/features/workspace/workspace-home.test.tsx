import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NavigationApi } from '../../../../src/features/navigation/use-document-navigation';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';
import { WorkspaceHome } from '../../../../src/features/workspace/workspace-home';

const root: DocumentTreeItem = {
  id: 'root',
  workspaceId: 'workspace',
  title: '工程笔记',
  previewText: '从部署到运行',
  parentId: null,
  sortOrder: 'a0',
  revision: 1,
};
const child: DocumentTreeItem = { ...root, id: 'child', title: '继续这篇文章', parentId: 'root', sortOrder: 'a1' };
function mount(overrides: Partial<Parameters<typeof WorkspaceHome>[0]> = {}) {
  const props = {
    items: [] as readonly DocumentTreeItem[],
    pending: false,
    error: null,
    retry: vi.fn(),
    creating: false,
    onCreate: vi.fn(),
    onImport: vi.fn(),
    importTrigger: createRef<HTMLButtonElement>(),
    onOpenDocument: vi.fn(),
    onOpenCaptures: vi.fn(),
    captureApi: { list: vi.fn(async () => ({ items: [], total: 3, nextCursor: null })) },
    ...overrides,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WorkspaceHome {...props} />
    </QueryClientProvider>,
  );
  return props;
}

describe('workspace home', () => {
  it('offers functioning creation, import and capture entry points in an empty workspace', async () => {
    const props = mount();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: '新建页面' })[0]!);
    await user.click(screen.getByRole('button', { name: '导入 Markdown' }));
    await user.click(await screen.findByRole('link', { name: /去整理/ }));
    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(props.onImport).toHaveBeenCalledOnce();
    expect(props.importTrigger.current).toBe(screen.getByRole('button', { name: '导入 Markdown' }));
    expect(props.onOpenCaptures).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: '还没有页面' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: '工作区页面' })).not.toBeInTheDocument();
  });

  it('opens real recent pages and root pages, excluding removed documents from recent visits', async () => {
    const navigationApi: NavigationApi = {
      list: vi.fn(async () => ({
        favorites: [],
        recent: [
          {
            documentId: 'child',
            title: '继续这篇文章',
            previewText: '最近阅读的内容',
            updatedAt: '2026-10-11T00:00:00Z',
          },
          { documentId: 'deleted', title: '已删除文章', updatedAt: '2026-10-11T00:00:00Z' },
        ],
      })),
      favorite: vi.fn(),
      visit: vi.fn(),
    };
    const props = mount({ items: [root, child], navigationApi });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /继续这篇文章/ }));
    expect(props.onOpenDocument).toHaveBeenLastCalledWith('child');
    expect(screen.getByText('工程笔记')).toBeVisible();
    expect(screen.queryByRole('heading', { name: '工作区页面' })).not.toBeInTheDocument();
    expect(screen.queryByText('已删除文章')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '继续写' })).toBeVisible();
  });

  it('keeps loading and retryable failure distinct from an empty knowledge base', async () => {
    const props = mount({ error: new Error('offline') });
    expect(screen.getByRole('alert')).toHaveTextContent('工作区页面暂时无法加载');
    await userEvent.click(screen.getByRole('button', { name: '重试加载页面' }));
    expect(props.retry).toHaveBeenCalledOnce();
    expect(screen.queryByText('你的知识库，从这里生长。')).not.toBeInTheDocument();
  });
});

afterEach(() => vi.useRealTimers());
for (const [hour, greeting] of [
  [8, '早上好'],
  [14, '下午好'],
  [21, '晚上好'],
] as const) {
  it(`greets with local time at ${hour}`, () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 8, hour));
    mount();
    expect(screen.getByRole('heading', { name: greeting })).toBeVisible();
    expect(screen.getByText('11 月 8 日 星期日')).toBeVisible();
  });
}
for (const total of [0, undefined]) {
  it(`hides unknown or empty inbox (${total})`, async () => {
    mount({
      captureApi: { list: async () => ({ items: [], nextCursor: null, ...(total === undefined ? {} : { total }) }) },
    });
    expect(screen.queryByRole('link', { name: /去整理/ })).not.toBeInTheDocument();
  });
}
it('shows three skeleton rows while pages load without a zero count', () => {
  mount({ pending: true });
  const loading = screen.getByRole('status', { name: '正在加载继续写' });
  expect(loading.children).toHaveLength(3);
  expect(screen.queryByText('还没有页面')).not.toBeInTheDocument();
  expect(screen.queryByText('0')).not.toBeInTheDocument();
});
it('preserves creation busy state and error text', () => {
  mount({ creating: true, createError: '创建失败' });
  expect(screen.getByRole('button', { name: '正在创建…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '正在创建…' })).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('创建失败');
});
it('limits recent active pages to eight and shows relative update times', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 8, 12));
  const items = Array.from({ length: 10 }, (_, index) => ({ ...root, id: `page-${index}`, title: `页面 ${index}` }));
  mount({
    items,
    navigationApi: {
      list: async () => ({
        favorites: [],
        recent: items.map((item, index) => ({
          documentId: item.id,
          title: item.title,
          updatedAt: new Date(2026, 10, index === 0 ? 8 : index === 1 ? 7 : 2, 11, 57).toISOString(),
        })),
      }),
      favorite: vi.fn(),
      visit: vi.fn(),
    },
  });
  const list = await screen.findByRole('list', { name: '继续写' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(8);
  expect(within(list).getByText('3 分钟前')).toBeVisible();
  expect(within(list).getByText('昨天')).toBeVisible();
  expect(within(list).getAllByText('11 月 2 日')).toHaveLength(6);
});

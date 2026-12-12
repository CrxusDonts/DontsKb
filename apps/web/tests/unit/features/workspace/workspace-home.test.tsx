import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentTreeItem } from '../../../../src/features/documents/document-contract';
import type { NavigationApi } from '../../../../src/features/navigation/use-document-navigation';
import { WorkspaceHome } from '../../../../src/features/workspace/workspace-home';

const root: DocumentTreeItem = {
  id: 'root',
  ownerId: 'workspace',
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
    onQuickCapture: vi.fn(),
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
  it('offers functioning creation, quick capture, import and capture entry points in an empty workspace', async () => {
    const onQuickCapture = vi.fn();
    const props = mount({ onQuickCapture });
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: '新建页面' })[0]!);
    await user.click(screen.getByRole('button', { name: '随手记' }));
    await user.click(screen.getByRole('button', { name: '导入文件' }));
    await user.click(await screen.findByRole('link', { name: '进入收集箱' }));
    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(onQuickCapture).toHaveBeenCalledOnce();
    expect(props.onImport).toHaveBeenCalledOnce();
    expect(props.importTrigger.current).toBe(screen.getByRole('button', { name: '导入文件' }));
    expect(props.onOpenCaptures).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: '最近收集' })).toBeVisible();
    expect(screen.getByText(/暂无收集卡片/)).toBeVisible();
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
    expect(screen.getByRole('heading', { name: '继续写作' })).toBeVisible();
  });

  it('distinguishes an existing workspace without recent visits from one without pages', async () => {
    mount({
      items: [root],
      navigationApi: {
        list: async () => ({ favorites: [], recent: [] }),
        favorite: vi.fn(),
        visit: vi.fn(),
      },
    });
    const recent = screen.getByRole('region', { name: '继续写作' });
    expect(await within(recent).findByText('还没有最近访问的页面')).toBeVisible();
    expect(within(recent).getByRole('link', { name: '全部页面' })).toHaveAttribute('href', '/all-docs');
    expect(within(recent).queryByRole('button', { name: '新建页面' })).not.toBeInTheDocument();
  });

  it('renders pending capture cards with quote accent and click routing', async () => {
    const onOpenCapture = vi.fn();
    const captureApi = {
      getStats: vi.fn(async () => ({ total: 3, pinned: 1, archived: 0, trashed: 0 })),
      list: vi.fn(async () => ({
        nextCursor: null,
        items: [
          {
            id: 'cap-1',
            kind: 'note' as const,
            rawText: '纸感阅读的第一条灵感记录',
            title: null,
            displayTitle: '纸感阅读灵感',
            sourceUrl: null,
            sourceHostname: null,
            pinned: true,
            archived: false,
            trashedAt: null,
            revision: 1,
            createdAt: '2026-11-08T10:00:00Z',
            updatedAt: '2026-11-08T10:00:00Z',
            tags: [{ name: '设计', origin: 'user' as const }],
            assets: [],
            snapshot: null,
            enrichment: null,
            entryCount: 1,
            latestEntry: null,
          },
          {
            id: 'cap-2',
            kind: 'quote' as const,
            rawText: '好的排版让文字自己呼吸，边界退到视野边缘。',
            title: null,
            displayTitle: '好的排版让文字自己呼吸，边界退到视野边缘。',
            sourceUrl: null,
            sourceHostname: null,
            pinned: false,
            archived: false,
            trashedAt: null,
            revision: 1,
            createdAt: '2026-11-08T09:00:00Z',
            updatedAt: '2026-11-08T09:00:00Z',
            tags: [],
            assets: [],
            snapshot: null,
            enrichment: null,
            entryCount: 0,
            latestEntry: null,
          },
          {
            id: 'cap-3',
            kind: 'link' as const,
            rawText: '',
            title: 'Editorial Web Design Notes',
            displayTitle: 'Editorial Web Design Notes',
            sourceUrl: 'https://example.com/editorial',
            sourceHostname: 'example.com',
            pinned: false,
            archived: false,
            trashedAt: null,
            revision: 1,
            createdAt: '2026-11-07T09:00:00Z',
            updatedAt: '2026-11-07T09:00:00Z',
            tags: [],
            assets: [],
            snapshot: null,
            enrichment: null,
            entryCount: 0,
            latestEntry: null,
          },
        ],
      })),
    };
    mount({ captureApi, onOpenCapture });
    const quoteCard = await screen.findByRole('link', { name: /好的排版让文字自己呼吸/ });
    expect(captureApi.list).toHaveBeenCalledWith({ view: 'recent', limit: 3 }, expect.any(AbortSignal));
    expect(quoteCard).toHaveAttribute('data-capture-kind', 'quote');
    expect(quoteCard.querySelector('.bg-kb-accent')).not.toBeNull();
    expect(screen.getByText('3 条')).toBeVisible();
    await userEvent.click(quoteCard);
    expect(onOpenCapture).toHaveBeenCalledWith('cap-2');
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
    expect(screen.getByText('11 月 8 日 · 星期日')).toBeVisible();
  });
}
it('keeps empty inbox state free of fabricated count badges', () => {
  mount();
  expect(screen.getByRole('heading', { name: '最近收集' })).toBeVisible();
  expect(screen.queryByText(/\d+ 条/)).not.toBeInTheDocument();
});
it('shows three skeleton rows while pages load without a zero count', () => {
  mount({ pending: true });
  const loading = screen.getByRole('status', { name: '正在加载继续写作' });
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
it('previews three visits and lets people reach older pages without leaving home', async () => {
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
  const list = await screen.findByRole('list', { name: '继续写作' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '展开其余 7 篇' }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(10);
  expect(within(list).getByText('3 分钟前')).toBeVisible();
  expect(within(list).getByText('昨天')).toBeVisible();
  expect(within(list).getAllByText('11 月 2 日')).toHaveLength(8);
  await user.click(screen.getByRole('button', { name: '收起列表' }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(3);
});

it('shows visit time, switches to an unvisited favorite and opens it with one navigation load', async () => {
  const updatedAt = '2025-01-01T00:00:00Z';
  const list = vi.fn(async () => ({
    recent: [{ documentId: 'child', title: child.title, visitedAt: new Date().toISOString(), updatedAt }],
    favorites: [{ documentId: 'root', title: root.title, visitedAt: null, updatedAt }],
  }));
  const props = mount({ items: [root, child], navigationApi: { list, favorite: vi.fn(), visit: vi.fn() } });
  const user = userEvent.setup();
  expect(await screen.findByText('刚刚')).toHaveAccessibleName('最近访问 刚刚');
  expect(screen.queryByText(/近期更新|上次编辑/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('radio', { name: '星标页面' }));
  await user.click(screen.getByRole('button', { name: /工程笔记/ }));
  expect(props.onOpenDocument).toHaveBeenCalledWith('root');
  expect(list).toHaveBeenCalledTimes(1);
});

it('opens on favorites when there is no visit history', async () => {
  mount({
    items: [root],
    navigationApi: {
      list: async () => ({
        recent: [],
        favorites: [{ documentId: 'root', title: root.title, updatedAt: '2025-01-01T00:00:00Z' }],
      }),
      favorite: vi.fn(),
      visit: vi.fn(),
    },
  });
  expect(await screen.findByRole('button', { name: /工程笔记/ })).toBeVisible();
  expect(screen.queryByText('还没有最近访问的页面')).not.toBeInTheDocument();
});

it('lets a long favorites list collapse without opening every page first', async () => {
  const items = Array.from({ length: 55 }, (_, i) => ({ ...root, id: String(i), title: `笔记 ${i}` }));
  mount({
    items,
    navigationApi: {
      list: async () => ({
        recent: [],
        favorites: items.map(item => ({ documentId: item.id, title: item.title, updatedAt: '2025-01-01T00:00:00Z' })),
      }),
      favorite: vi.fn(),
      visit: vi.fn(),
    },
  });
  const user = userEvent.setup();
  const list = await screen.findByRole('list', { name: '星标页面' });
  await user.click(screen.getByRole('button', { name: '再看 20 篇' }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(23);
  await user.click(screen.getByRole('button', { name: '收起列表' }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(3);
});

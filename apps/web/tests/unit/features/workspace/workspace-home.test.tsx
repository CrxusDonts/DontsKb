import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { NavigationApi } from '../../../../src/features/navigation/use-document-navigation';
import type { DocumentTreeItem } from '../../../../src/features/workspace/document-tree';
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
    await user.click(screen.getByRole('button', { name: '新建第一页' }));
    await user.click(screen.getByRole('button', { name: '从 Markdown 导入' }));
    await user.click(screen.getByRole('link', { name: /整理收集箱/ }));
    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(props.onImport).toHaveBeenCalledOnce();
    expect(props.importTrigger.current).toBe(screen.getByRole('button', { name: '从 Markdown 导入' }));
    expect(props.onOpenCaptures).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: '你的知识库，从这里生长。' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: '最近访问' })).not.toBeInTheDocument();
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
    const pages = screen.getByRole('heading', { name: '工作区页面' }).closest('section')!;
    await user.click(within(pages).getByRole('button', { name: /工程笔记/ }));
    expect(props.onOpenDocument).toHaveBeenLastCalledWith('root');
    expect(within(pages).queryByRole('button', { name: /继续这篇文章/ })).not.toBeInTheDocument();
    expect(screen.queryByText('已删除文章')).not.toBeInTheDocument();
    expect(screen.getByText('2 篇文章')).toBeVisible();
  });

  it('keeps loading and retryable failure distinct from an empty knowledge base', async () => {
    const props = mount({ error: new Error('offline') });
    expect(screen.getByRole('alert')).toHaveTextContent('工作区页面暂时无法加载');
    await userEvent.click(screen.getByRole('button', { name: '重试加载页面' }));
    expect(props.retry).toHaveBeenCalledOnce();
    expect(screen.queryByText('你的知识库，从这里生长。')).not.toBeInTheDocument();
  });
});

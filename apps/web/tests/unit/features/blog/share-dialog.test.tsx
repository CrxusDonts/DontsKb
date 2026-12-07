import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentShareItem, DocumentShareView, ShareApi } from '../../../../src/features/blog/share-api';
import { DocumentShareDialog } from '../../../../src/features/blog/share-dialog';
import { ShareManager } from '../../../../src/features/blog/share-manager';

vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router');
  return {
    ...actual,
    Link: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <a className={className} href="#doc">
        {children}
      </a>
    ),
  };
});

function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function makeShare(overrides: Partial<DocumentShareView> = {}): DocumentShareView {
  return {
    id: 'share-1',
    documentId: 'doc-1',
    token: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
    url: 'https://kb.ddonts.com/s/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
    enabled: true,
    expired: false,
    expiresAt: null,
    revision: 1,
    createdAt: '2026-12-07T08:00:00Z',
    updatedAt: '2026-12-07T08:00:00Z',
    ...overrides,
  };
}

describe('DocumentShareDialog', () => {
  it('flushes unsaved draft before enabling, updates expiry, rotates link, and deletes share', async () => {
    let current: DocumentShareView | null = null;
    const beforeShare = vi.fn(async () => 2);
    const api: ShareApi = {
      list: vi.fn(async () => []),
      get: vi.fn(async () => current),
      upsert: vi.fn(async (_docId, body) => {
        current = makeShare({
          enabled: body.enabled,
          expired: false,
          expiresAt: body.expirationPolicy === 'until' ? (body.expiresAt ?? null) : null,
          revision: (current?.revision ?? 0) + 1,
        });
        return current;
      }),
      rotate: vi.fn(async (_docId, baseRevision) => {
        current = makeShare({
          token: 'ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponml_9',
          url: 'https://kb.ddonts.com/s/ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponml_9',
          revision: baseRevision + 1,
        });
        return current;
      }),
      remove: vi.fn(async () => {
        current = null;
      }),
    };

    const queryClient = createQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <DocumentShareDialog
            open
            onOpenChange={() => {}}
            documentId="doc-1"
            documentTitle="我的架构笔记"
            beforeShare={beforeShare}
            apiOverride={api}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );

    const toggle = await screen.findByRole('switch', { name: '开启文章分享链接' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle);
    await waitFor(() => expect(beforeShare).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(api.upsert).toHaveBeenCalledWith('doc-1', {
        enabled: true,
        expirationPolicy: 'never',
        baseRevision: 0,
      }),
    );

    const linkInput = await screen.findByLabelText('文章分享链接');
    expect((linkInput as HTMLInputElement).value).toContain('/s/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0');

    // 切换有效期为 7 天
    fireEvent.click(screen.getByRole('radio', { name: '7 天' }));
    await waitFor(() =>
      expect(api.upsert).toHaveBeenLastCalledWith(
        'doc-1',
        expect.objectContaining({
          enabled: true,
          expirationPolicy: 'until',
          baseRevision: 1,
        }),
      ),
    );

    // 重置链接需二次确认
    fireEvent.click(screen.getByRole('button', { name: '重置链接' }));
    fireEvent.click(screen.getByRole('button', { name: '确认重置' }));
    await waitFor(() => expect(api.rotate).toHaveBeenCalledWith('doc-1', 2));
    await waitFor(() =>
      expect((screen.getByLabelText('文章分享链接') as HTMLInputElement).value).toContain(
        '/s/ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponml_9',
      ),
    );

    // 删除分享
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('doc-1'));
  });
});

describe('ShareManager', () => {
  it('renders active, expired, and trashed share items and supports quick toggle', async () => {
    const items: DocumentShareItem[] = [
      {
        ...makeShare(),
        documentTitle: '设计评审记录',
        documentActive: true,
      },
      {
        ...makeShare({
          id: 'share-2',
          documentId: 'doc-2',
          enabled: true,
          expired: true,
          expiresAt: '2026-12-01T00:00:00Z',
          revision: 3,
        }),
        documentTitle: '历史草稿',
        documentActive: true,
      },
      {
        ...makeShare({ id: 'share-3', documentId: 'doc-3', enabled: true, revision: 2 }),
        documentTitle: '回收站文章',
        documentActive: false,
      },
    ];
    const api: ShareApi = {
      list: vi.fn(async () => items),
      get: vi.fn(async id => items.find(item => item.documentId === id) ?? null),
      upsert: vi.fn(async (_docId, body) => makeShare({ enabled: body.enabled, revision: 2 })),
      rotate: vi.fn(async () => makeShare({ revision: 2 })),
      remove: vi.fn(async () => {}),
    };

    const queryClient = createQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ShareManager enabled apiOverride={api} />
        </TooltipProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('设计评审记录')).toBeInTheDocument();
    expect(screen.getByText('已过期')).toBeInTheDocument();
    expect(screen.getByText('原文档在回收站')).toBeInTheDocument();

    // 快捷关闭 live 条目
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() =>
      expect(api.upsert).toHaveBeenCalledWith('doc-1', {
        enabled: false,
        expirationPolicy: 'keep',
        baseRevision: 1,
      }),
    );

    // 过期条目按钮引导打开设置弹窗而不是盲目开启
    expect(screen.getByRole('button', { name: '重新设置' })).toBeInTheDocument();
  });
});

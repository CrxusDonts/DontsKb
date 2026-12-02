import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MaterialViewer } from '../../../../../src/features/personal-agent/messages/material-viewer';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';

import { InlineMaterialPreview } from '../../../../../src/features/personal-agent/workspace/inline-material-preview';

const material = {
  id: 'a',
  title: '文章甲',
  documentId: 'a',
  captureId: null,
  externalSource: null,
  revision: 2,
  sha256: 'secret-hash',
  characters: 5,
  readCharacters: 5,
  byteSize: 5,
};
type Page = Awaited<ReturnType<PersonalAgentApi['material']>>;
const page = (text: string, nextOffset?: number): Page => ({
  material,
  offset: 0,
  text,
  ...(nextOffset === undefined ? {} : { nextOffset }),
});
const setup = (read: PersonalAgentApi['material']) =>
  render(<MaterialViewer taskId="t" materialId="a" read={read} close={() => {}} />);

it('replaces initial loading with an error and offers one close and a retry', async () => {
  const read = vi
    .fn<PersonalAgentApi['material']>()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(page('正文'));
  setup(read);
  expect(await screen.findByRole('alert')).toHaveTextContent('无法加载这份材料');
  expect(screen.queryByText('正在读取…')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /关闭/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText('正文')).toBeVisible();
});

it('shows empty content without a loading indicator', async () => {
  setup(async () => page(''));
  expect(await screen.findByText('这份材料暂无可显示内容')).toBeVisible();
  expect(screen.queryByText('正在读取…')).not.toBeInTheDocument();
});

it('preserves content when loading more fails and retries the same page', async () => {
  const read = vi
    .fn<PersonalAgentApi['material']>()
    .mockResolvedValueOnce(page('前文', 5))
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ ...page('后文'), offset: 5 });
  setup(read);
  fireEvent.click(await screen.findByRole('button', { name: '继续读取材料' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('剩余内容未能加载');
  expect(screen.getByText('前文')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText('前文后文')).toBeVisible();
  expect(read).toHaveBeenLastCalledWith('t', 'a', 5, expect.any(AbortSignal));
  expect(screen.queryByText(/secret-hash/)).not.toBeInTheDocument();
});

it('does not display an old material when a newer request fails or the old request resolves late', async () => {
  let resolveOld!: (value: Page) => void;
  const read: PersonalAgentApi['material'] = async (_task, id) =>
    id === 'a'
      ? new Promise(resolve => {
          resolveOld = resolve;
        })
      : Promise.reject(new Error());
  const view = setup(read);
  view.rerender(<MaterialViewer taskId="t" materialId="b" read={read} close={() => {}} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('无法加载这份材料');
  resolveOld(page('旧正文'));
  await waitFor(() => expect(screen.queryByText('旧正文')).not.toBeInTheDocument());
});

it('clears a loaded material immediately when switching to a pending material', async () => {
  const read: PersonalAgentApi['material'] = async (_task, id) => (id === 'a' ? page('甲正文') : new Promise(() => {}));
  const view = setup(read);
  expect(await screen.findByText('甲正文')).toBeVisible();
  view.rerender(<MaterialViewer taskId="t" materialId="b" read={read} close={() => {}} />);
  expect(screen.queryByText('甲正文')).not.toBeInTheDocument();
  expect(screen.queryByText('文章甲')).not.toBeInTheDocument();
});

it('ignores a late continuation after switching materials', async () => {
  let resolveMore!: (value: Page) => void;
  const read: PersonalAgentApi['material'] = async (_task, id, offset) =>
    id === 'b'
      ? { ...page('乙正文'), material: { ...material, id: 'b', title: '文章乙' } }
      : offset === 0
        ? page('甲正文', 5)
        : new Promise(resolve => {
            resolveMore = resolve;
          });
  const view = setup(read);
  fireEvent.click(await screen.findByRole('button', { name: '继续读取材料' }));
  view.rerender(<MaterialViewer taskId="t" materialId="b" read={read} close={() => {}} />);
  expect(await screen.findByText('乙正文')).toBeVisible();
  resolveMore({ ...page('迟到正文'), offset: 5 });
  await waitFor(() => expect(screen.queryByText(/迟到正文/)).not.toBeInTheDocument());
});

it.each(['revision', 'sha256', 'offset'] as const)(
  'rejects a continuation with mismatched %s and permits retry',
  async field => {
    const bad = { ...page('错误正文'), offset: 5, material: { ...material } };
    if (field === 'offset') bad.offset = 6;
    else if (field === 'revision') bad.material.revision = 3;
    else bad.material.sha256 = 'different';
    const read = vi
      .fn<PersonalAgentApi['material']>()
      .mockResolvedValueOnce(page('前文', 5))
      .mockResolvedValueOnce(bad)
      .mockResolvedValueOnce({ ...page('后文'), offset: 5 });
    setup(read);
    fireEvent.click(await screen.findByRole('button', { name: '继续读取材料' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('剩余内容未能加载');
    expect(screen.getByText('前文')).toBeVisible();
    expect(screen.queryByText(/错误正文/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('前文后文')).toBeVisible();
  },
);

it('aborts an in-flight continuation when the viewer closes', async () => {
  let signal: AbortSignal | undefined;
  const read: PersonalAgentApi['material'] = async (_task, _id, offset, requestSignal) => {
    if (offset === 0) return page('前文', 5);
    signal = requestSignal;
    return new Promise(() => {});
  };
  const view = setup(read);
  fireEvent.click(await screen.findByRole('button', { name: '继续读取材料' }));
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it('renders structured card items with safe external links and expandable raw text without JSON parsing', async () => {
  const card = {
    kind: 'web_search' as const,
    subtitle: 'example.com · 2 个来源',
    summary: '结构化摘要内容',
    url: 'https://example.com/overview',
    items: [
      {
        title: '可信结果',
        url: 'https://example.com/a',
        domain: 'example.com',
        snippet: '结果片段 A',
      },
      {
        title: '非法协议结果',
        url: 'data:text/html,<script>alert(1)</script>',
        domain: 'bad.example',
        snippet: '不应渲染外链',
      },
    ],
  };
  const read: PersonalAgentApi['material'] = async () => ({
    material: { ...material, title: '检索来源', card },
    offset: 0,
    text: '{"raw":"unparsed-text"}',
    card,
  });

  setup(read);
  expect(await screen.findByText('example.com · 2 个来源')).toBeVisible();
  expect(screen.getByText('结构化摘要内容')).toBeVisible();
  expect(screen.getByText('可信结果')).toBeVisible();
  expect(screen.getByText('结果片段 A')).toBeVisible();

  const overviewLink = screen.getByRole('link', { name: '打开链接' });
  expect(overviewLink).toHaveAttribute('href', 'https://example.com/overview');
  expect(overviewLink).toHaveAttribute('rel', 'noopener noreferrer');

  const itemLinks = screen.getAllByRole('link', { name: '打开原网页' });
  expect(itemLinks).toHaveLength(1);
  expect(itemLinks[0]).toHaveAttribute('href', 'https://example.com/a');
  expect(itemLinks[0]).toHaveAttribute('rel', 'noopener noreferrer');

  const rawSummary = screen.getByText('查看冻结原文');
  expect(rawSummary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(rawSummary);
  expect(rawSummary.closest('details')).toHaveAttribute('open');
  expect(screen.getByLabelText('冻结原文')).toHaveTextContent('{"raw":"unparsed-text"}');
});

it('keeps a late continuation out of a different workspace material', async () => {
  let finish!: (value: Page) => void;
  const other = { ...material, id: 'b', title: '文章乙' };
  const read: PersonalAgentApi['material'] = async (_task, id, offset) => {
    if (id === 'b') return { ...page('乙正文'), material: other };
    if (offset === 0) return page('甲正文', 5);
    return new Promise(resolve => {
      finish = resolve;
    });
  };
  const view = render(<InlineMaterialPreview taskId="t" material={material} readMaterial={read} />);
  fireEvent.click(await screen.findByRole('button', { name: '加载更多内容' }));
  view.rerender(<InlineMaterialPreview taskId="t" material={other} readMaterial={read} />);
  expect(await screen.findByText('乙正文')).toBeVisible();
  await act(async () => finish({ ...page('迟到正文'), offset: 5 }));
  expect(screen.getByText('乙正文')).toBeVisible();
  expect(screen.queryByText(/迟到正文/)).not.toBeInTheDocument();
});

it('retries a failed workspace material without changing the selected file', async () => {
  const read = vi.fn<PersonalAgentApi['material']>().mockRejectedValueOnce(Error()).mockResolvedValueOnce(page('正文'));
  render(<InlineMaterialPreview taskId="t" material={material} readMaterial={read} />);
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText('正文')).toBeVisible();
});

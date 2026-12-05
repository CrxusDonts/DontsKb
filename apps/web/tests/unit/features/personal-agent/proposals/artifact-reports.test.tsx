import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ArtifactReports } from '../../../../../src/features/personal-agent/proposals/artifact-reports';

it('keeps Mermaid availability checks without repeating the native preview or technical success prose', async () => {
  const available = vi.fn();
  render(
    <ArtifactReports
      previewInBody
      reports={[
        {
          artifactId: 'm',
          artifactVersion: 1,
          kind: 'mermaid',
          status: 'ready',
          sourceAssetId: 'source',
          sourceHash: 'hash',
          pages: [{ name: 'Mermaid', assetId: 'preview', width: 316, height: 284 }],
          warnings: [],
          issues: [],
          rendererVersion: 'fixed',
          repairAttemptsRemaining: 2,
        },
      ]}
      onAvailabilityChange={available}
    />,
  );
  expect(screen.queryByText(/已通过服务端/)).not.toBeInTheDocument();
  expect(screen.queryByRole('img', { name: 'Mermaid' })).not.toBeInTheDocument();
  expect(screen.queryByText(/316.*284/)).not.toBeInTheDocument();
  expect(available).not.toHaveBeenLastCalledWith(true);
  fireEvent.load(screen.getByAltText('Mermaid'));
  await waitFor(() => expect(available).toHaveBeenLastCalledWith(true));
});

const load = vi.hoisted(() => vi.fn());
vi.mock('../../../../../src/features/assets/asset-access', () => ({ assetAccess: { load } }));
vi.mock('../../../../../src/features/assets/asset-content', () => ({
  useProtectedImage: (id: string) => ({ url: `blob:${id}`, retry: vi.fn(), onError: vi.fn() }),
}));
it('shows every actual draw.io page and loads source only on explicit request', async () => {
  load.mockResolvedValue(new Blob(['<mxfile>完整源码</mxfile>']));
  const available = vi.fn();
  render(
    <ArtifactReports
      reports={[
        {
          artifactId: 'a',
          artifactVersion: 1,
          kind: 'drawio',
          status: 'ready',
          sourceAssetId: 'source',
          sourceHash: 'hash',
          pages: [
            { name: '第一页', assetId: 'one', width: 120, height: 60 },
            { name: '第二页', assetId: 'two', width: 120, height: 60 },
          ],
          warnings: [],
          issues: [],
          rendererVersion: 'fixed',
          repairAttemptsRemaining: 2,
        },
      ]}
      onAvailabilityChange={available}
    />,
  );
  expect(screen.getByText('整图替换 · 共 2 页')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '第一页' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '第二页' })).toBeInTheDocument();
  expect(load).not.toHaveBeenCalled();
  fireEvent.load(screen.getByRole('img', { name: '第一页' }));
  fireEvent.load(screen.getByRole('img', { name: '第二页' }));
  await waitFor(() => expect(available).toHaveBeenLastCalledWith(true));
  fireEvent.click(screen.getByRole('button', { name: '查看完整源码' }));
  expect(await screen.findByText('<mxfile>完整源码</mxfile>')).toBeInTheDocument();
  expect(load).toHaveBeenCalledWith('source', expect.any(AbortSignal));
});
it('labels HTML limits and does not execute HTML or create an iframe', () => {
  const { container } = render(
    <ArtifactReports
      reports={[
        {
          artifactId: 'h',
          artifactVersion: 1,
          kind: 'html',
          status: 'ready',
          sourceAssetId: 'html',
          sourceHash: 'hash',
          pages: [],
          warnings: [{ code: 'HTML_STRUCTURE_ONLY', desc: '仅校验结构，未执行脚本' }],
          issues: [],
          rendererVersion: 'fixed',
          repairAttemptsRemaining: 2,
        },
      ]}
      onAvailabilityChange={() => {}}
    />,
  );
  expect(screen.getByText('仅校验结构，未执行脚本')).toBeInTheDocument();
  expect(container.querySelector('iframe')).toBeNull();
});
it('keeps every draw.io page available while suppressing only the page already in native content', async () => {
  const available = vi.fn();
  render(
    <ArtifactReports
      compact
      previewInBody
      bodyAssetIds={['one']}
      onAvailabilityChange={available}
      reports={[
        {
          artifactId: 'draw',
          artifactVersion: 1,
          kind: 'drawio',
          status: 'ready',
          sourceAssetId: 'source',
          sourceHash: 'hash',
          pages: [
            { name: '第一页', assetId: 'one', width: 120, height: 60 },
            { name: '第二页', assetId: 'two', width: 120, height: 60 },
          ],
          warnings: [],
          issues: [],
          rendererVersion: 'fixed',
          repairAttemptsRemaining: 2,
        },
      ]}
    />,
  );
  expect(screen.queryByRole('img', { name: '第一页' })).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: '第二页' })).toBeVisible();
  fireEvent.load(screen.getByAltText('第一页'));
  fireEvent.error(screen.getByAltText('第二页'));
  expect(available).not.toHaveBeenLastCalledWith(true);
  fireEvent.load(screen.getByAltText('第二页'));
  await waitFor(() => expect(available).toHaveBeenLastCalledWith(true));
  expect(screen.queryByText('校验记录')).not.toBeInTheDocument();
});

it('collapses healthy compact reports by default, auto-expands on failure, and supports collapsing and copying source', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  load.mockReset();
  load.mockResolvedValue(new Blob(['<html>hi</html>'], { type: 'text/html' }));
  const available = vi.fn();

  const healthyReports = [
    {
      artifactId: 'art-1',
      artifactVersion: 1,
      kind: 'html' as const,
      status: 'ready' as const,
      sourceAssetId: 'src-1',
      sourceHash: 'hash-1',
      pages: [],
      warnings: [{ code: 'HTML_STRUCTURE_ONLY', desc: '仅校验结构，未执行脚本' }],
      issues: [],
      rendererVersion: 'fixed',
      repairAttemptsRemaining: 2,
    },
    {
      artifactId: 'art-2',
      artifactVersion: 1,
      kind: 'mermaid' as const,
      status: 'ready' as const,
      sourceAssetId: 'src-2',
      sourceHash: 'hash-2',
      pages: [{ name: '图一', assetId: 'img-1', width: 100, height: 80 }],
      warnings: [],
      issues: [],
      rendererVersion: 'fixed',
      repairAttemptsRemaining: 2,
    },
  ];

  const { container, rerender } = render(
    <ArtifactReports compact previewInBody reports={healthyReports} onAvailabilityChange={available} />,
  );

  const details = container.querySelector('details')!;
  expect(details.open).toBe(false);
  expect(screen.getByText('附带作品 (2)')).toBeInTheDocument();
  expect(screen.getByText('全部就绪')).toBeInTheDocument();

  // Hidden image probe inside collapsed healthy mermaid report still drives availability.
  const hiddenImg = container.querySelector('img[alt="图一"]')!;
  fireEvent.load(hiddenImg);
  await waitFor(() => expect(available).toHaveBeenLastCalledWith(true));

  // If that hidden image fails, accordion auto-expands and flips badge to 需处理 without remounting the image node.
  fireEvent.error(container.querySelector('img[alt="图一"]')!);
  await waitFor(() => expect(details.open).toBe(true));
  expect(container.querySelector('img[alt="图一"]')).toBe(hiddenImg);
  expect(screen.getByText('需处理')).toBeInTheDocument();

  // Recovery load flips it back to healthy; applied state shows 已附带, numbered headings & source toggle/copy.
  fireEvent.load(container.querySelector('img[alt="图一"]')!);
  rerender(
    <ArtifactReports compact proposalStatus="applied" reports={healthyReports} onAvailabilityChange={available} />,
  );
  expect(screen.getByText('已附带')).toBeInTheDocument();
  expect(screen.getByText('#1 HTML 作品')).toBeVisible();
  expect(screen.getByText('#2 Mermaid 图形')).toBeVisible();

  const viewButtons = screen.getAllByRole('button', { name: '查看完整源码' });
  fireEvent.click(viewButtons[0]!);
  expect(await screen.findByText('<html>hi</html>')).toBeVisible();
  expect(load).toHaveBeenCalledWith('src-1', expect.any(AbortSignal));
  expect(screen.getByRole('button', { name: '收起源码' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '复制源码' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('<html>hi</html>'));
  expect(await screen.findByRole('button', { name: '已复制' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '收起源码' }));
  expect(screen.queryByText('<html>hi</html>')).not.toBeInTheDocument();
});

it('treats HTML_EXTERNAL_RESOURCES_BLOCKED as informational while flagging HTML_EXTERNAL_RESOURCES_DECLARED', () => {
  const { rerender } = render(
    <ArtifactReports
      compact
      reports={[
        {
          artifactId: 'html-blocked',
          artifactVersion: 1,
          kind: 'html',
          status: 'ready',
          sourceAssetId: 'src-blocked',
          sourceHash: 'hash-blocked',
          pages: [],
          warnings: [
            {
              code: 'HTML_EXTERNAL_RESOURCES_BLOCKED',
              desc: '该作品声明禁用外部资源，隔离预览会阻止网络依赖。',
            },
          ],
          issues: [],
          rendererVersion: 'fixed',
          repairAttemptsRemaining: 2,
        },
      ]}
      onAvailabilityChange={() => {}}
    />,
  );
  expect(screen.getByText('全部就绪')).toBeInTheDocument();

  rerender(
    <ArtifactReports
      compact
      reports={[
        {
          artifactId: 'html-declared',
          artifactVersion: 1,
          kind: 'html',
          status: 'ready',
          sourceAssetId: 'src-declared',
          sourceHash: 'hash-declared',
          pages: [],
          warnings: [
            {
              code: 'HTML_EXTERNAL_RESOURCES_DECLARED',
              desc: '作品显式允许经客户端隔离规则检查的外部资源，批准前需核对该声明。',
            },
          ],
          issues: [],
          rendererVersion: 'fixed',
          repairAttemptsRemaining: 2,
        },
      ]}
      onAvailabilityChange={() => {}}
    />,
  );
  expect(screen.getByText('需处理')).toBeInTheDocument();
  expect(screen.getByText('作品显式允许经客户端隔离规则检查的外部资源，批准前需核对该声明。')).toBeVisible();
});

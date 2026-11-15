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

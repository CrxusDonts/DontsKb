import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CodeArtifact, CodeArtifactApi } from '../../../../../src/features/personal-agent/code/code-artifact-api';
import { CodeArtifactCard } from '../../../../../src/features/personal-agent/code/code-artifact-card';

const artifact: CodeArtifact = {
  artifactId: '00000000-0000-4000-8000-000000000001',
  version: 1,
  title: '折线图脚本',
  entrypoint: 'main.py',
  runtime: 'python',
  executionStatus: 'succeeded',
  files: [
    {
      role: 'source',
      relativePath: 'main.py',
      workspacePath: 'main.py',
      expectedSha256: null,
      asset: {
        id: '00000000-0000-4000-8000-000000000002',
        fileName: 'main.py',
        contentType: 'text/plain',
        size: 40,
        sha256: 'a'.repeat(64),
        createdAt: '2026-11-14T00:00:00Z',
      },
    },
  ],
  receipt: {
    operationId: '00000000-0000-4000-8000-000000000003',
    artifactId: '00000000-0000-4000-8000-000000000001',
    version: 1,
    taskId: '00000000-0000-4000-8000-000000000004',
    committedAt: '2026-11-14T00:00:00Z',
  },
};
it('shows the committed version and reuses exactly that version without promoting it', () => {
  const reuse = vi.fn();
  render(<CodeArtifactCard artifact={artifact} api={{} as CodeArtifactApi} onReuse={reuse} />);
  expect(screen.getByText('已保存 · v1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '再次使用' }));
  expect(reuse).toHaveBeenCalledWith(artifact, 'reuse');
  expect(screen.getByText('已运行成功')).toBeVisible();
});
it('renders generated HTML as source text and never executes it in the app origin', async () => {
  const source = '<script>window.__dontskbSandboxExecuted = true</script>';
  const readFile = vi.fn().mockResolvedValue(new TextEncoder().encode(source));
  render(<CodeArtifactCard artifact={artifact} api={{ readFile } as unknown as CodeArtifactApi} onReuse={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看源码' }));
  expect(await screen.findByText(source)).toBeVisible();
  expect(screen.getByRole('dialog').querySelector('script')).toBeNull();
  expect('__dontskbSandboxExecuted' in window).toBe(false);
});
it('previews a verified PNG as an image while preserving source isolation', async () => {
  const value = {
    ...artifact,
    files: [
      {
        ...artifact.files[0]!,
        role: 'outputs' as const,
        relativePath: 'plot.png',
        workspacePath: 'plot.png',
        asset: { ...artifact.files[0]!.asset, fileName: 'plot.png', contentType: 'image/png' },
      },
    ],
  };
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn().mockReturnValue('blob:verified-image'), revokeObjectURL: vi.fn() }),
  );
  const readFile = vi
    .fn()
    .mockResolvedValue(
      Uint8Array.from(
        atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII='),
        char => char.charCodeAt(0),
      ),
    );
  render(<CodeArtifactCard artifact={value} api={{ readFile } as unknown as CodeArtifactApi} onReuse={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看源码' }));
  expect(await screen.findByRole('img', { name: 'plot.png' })).toHaveAttribute('src', 'blob:verified-image');
  vi.unstubAllGlobals();
});

it('does not decode PNGs with unbounded dimensions', async () => {
  const header = new Uint8Array(33);
  header.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(header.buffer).setUint32(16, 100000);
  new DataView(header.buffer).setUint32(20, 100000);
  const value = {
    ...artifact,
    files: [
      {
        ...artifact.files[0]!,
        role: 'outputs' as const,
        relativePath: 'huge.png',
        workspacePath: 'huge.png',
        asset: { ...artifact.files[0]!.asset, fileName: 'huge.png', contentType: 'image/png' },
      },
    ],
  };
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn().mockReturnValue('blob:huge-image'), revokeObjectURL: vi.fn() }),
  );
  render(
    <CodeArtifactCard
      artifact={value}
      api={{ readFile: vi.fn().mockResolvedValue(header) } as unknown as CodeArtifactApi}
      onReuse={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '查看源码' }));
  await screen.findByRole('button', { name: '下载原文件' });
  await screen.findByText(/二进制文件/);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  vi.unstubAllGlobals();
});

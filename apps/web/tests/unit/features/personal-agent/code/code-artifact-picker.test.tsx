import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CodeArtifact, CodeArtifactApi } from '../../../../../src/features/personal-agent/code/code-artifact-api';
import { CodeArtifactPicker } from '../../../../../src/features/personal-agent/code/code-artifact-picker';

function version(value: number): CodeArtifact {
  return {
    artifactId: '00000000-0000-4000-8000-000000000001',
    version: value,
    title: '绘图脚本',
    entrypoint: 'main.py',
    runtime: 'python',
    executionStatus: 'succeeded',
    files: [],
    receipt: {
      operationId: '00000000-0000-4000-8000-000000000002',
      artifactId: '00000000-0000-4000-8000-000000000001',
      version: value,
      taskId: '00000000-0000-4000-8000-000000000003',
      committedAt: '2026-11-14T00:00:00Z',
    },
  };
}
it('makes an empty personal library actionable', async () => {
  const fresh = vi.fn();
  render(
    <CodeArtifactPicker
      api={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as unknown as CodeArtifactApi}
      onSelect={vi.fn()}
      onClose={vi.fn()}
      onNew={fresh}
    />,
  );
  expect(await screen.findByText('还没有保存的代码作品')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '编写新的代码' }));
  expect(fresh).toHaveBeenCalledOnce();
});
it('keeps a selected old version fixed while another device publishes a newer version', async () => {
  const pick = vi.fn(),
    list = vi.fn().mockResolvedValue({ items: [version(3)], nextCursor: null }),
    versions = vi.fn().mockResolvedValue({ items: [version(1), version(2), version(3)], nextCursor: null });
  render(
    <CodeArtifactPicker
      api={{ list, versions } as unknown as CodeArtifactApi}
      onSelect={pick}
      onClose={vi.fn()}
      onNew={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: '历史版本' }));
  fireEvent.click(await screen.findByRole('button', { name: '选择 v1' }));
  expect(pick).toHaveBeenCalledWith(version(1));
  list.mockResolvedValue({ items: [version(4)], nextCursor: null });
  fireEvent.click(screen.getByRole('button', { name: '刷新作品列表' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(pick).toHaveBeenCalledTimes(1);
});
it('hides creation only when used for browsing saved works', async () => {
  render(
    <CodeArtifactPicker
      api={{ list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as unknown as CodeArtifactApi}
      allowCreate={false}
      onSelect={vi.fn()}
      onClose={vi.fn()}
      onNew={vi.fn()}
    />,
  );
  expect(await screen.findByText('还没有保存的代码作品')).toBeVisible();
  expect(screen.queryByRole('button', { name: '编写新的代码' })).not.toBeInTheDocument();
});

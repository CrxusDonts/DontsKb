import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentTaskMaterials } from '../../../../src/features/agent/agent-task-materials';

afterEach(cleanup);
const artifact = {
  id: 'draft',
  taskId: 'task',
  revision: 2,
  kind: 'draft' as const,
  title: '整理结果',
  size: 80,
  createdAt: '',
};
const result = JSON.stringify({
  title: '整理标题',
  summary: '已提取摘要',
  suggestions: ['核对来源'],
  limitations: null,
});

it('loads the exact artifact only on expansion and presents capture fields as a draft', async () => {
  const loadArtifact = vi.fn().mockResolvedValue({ content: result });
  render(<AgentTaskMaterials artifacts={[artifact]} purpose="capture_enrichment" loadArtifact={loadArtifact} />);
  expect(loadArtifact).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /整理结果/ }));
  await waitFor(() => expect(screen.getByText('已提取摘要')).toBeVisible());
  expect(screen.getByText('核对来源')).toBeVisible();
  expect(screen.getByText(/整理建议/)).toBeVisible();
  expect(loadArtifact).toHaveBeenCalledWith(artifact, expect.any(AbortSignal));
  expect(screen.queryByText(result)).not.toBeInTheDocument();
});

it('keeps material read failure local and allows retry', async () => {
  const loadArtifact = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ content: '# 证据正文' });
  render(<AgentTaskMaterials artifacts={[artifact]} purpose="chat" loadArtifact={loadArtifact} />);
  fireEvent.click(screen.getByRole('button', { name: /整理结果/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('材料暂时无法读取');
  fireEvent.click(screen.getByRole('button', { name: '重试读取材料' }));
  expect(await screen.findByRole('heading', { name: '证据正文' })).toBeVisible();
});

it('cancels an earlier material read when its revision is replaced', async () => {
  let signal: AbortSignal | undefined;
  const loadArtifact = vi.fn((_artifact, current: AbortSignal) => {
    signal = current;
    return new Promise<{ content: string }>(() => {});
  });
  const { rerender } = render(<AgentTaskMaterials artifacts={[artifact]} purpose="chat" loadArtifact={loadArtifact} />);
  fireEvent.click(screen.getByRole('button', { name: /整理结果/ }));
  rerender(
    <AgentTaskMaterials artifacts={[{ ...artifact, revision: 3 }]} purpose="chat" loadArtifact={loadArtifact} />,
  );
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('does not expose invalid structured capture material as a completed business result', async () => {
  const loadArtifact = vi.fn().mockResolvedValue({ content: '{"unexpected":true}' });
  render(<AgentTaskMaterials artifacts={[artifact]} purpose="capture_enrichment" loadArtifact={loadArtifact} />);
  fireEvent.click(screen.getByRole('button', { name: /整理结果/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('整理材料格式不完整');
  expect(screen.queryByText('{"unexpected":true}')).not.toBeInTheDocument();
});

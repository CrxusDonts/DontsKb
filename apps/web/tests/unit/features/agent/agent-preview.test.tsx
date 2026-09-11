import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentPreview } from '../../../../src/features/agent/agent-preview';
import type { AgentProposal } from '../../../../src/features/agent/agent-types';
vi.mock('../../../../src/features/editor/document-editor', () => ({
  DocumentEditor: () => (
    <div className="code-block" data-language="mermaid">
      <button aria-label="查看图表" aria-pressed="true" />
      <p role="status">正在绘制图表…</p>
    </div>
  ),
}));
afterEach(cleanup);
it('waits for both Mermaid previews before enabling approval, and disables on failure', async () => {
  const content = {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        attrs: { blockId: 'chart', language: 'mermaid' },
        content: [{ type: 'text', text: 'flowchart LR\n A --> B' }],
      },
    ],
  };
  const proposal: AgentProposal = {
    runId: 'run',
    documentId: 'document',
    baseRevision: 1,
    digest: 'fixture',
    summary: '测试图表预览',
    status: 'pending',
    expiresAt: '2099-01-01T00:00:00Z',
    id: 'one',
    preview: { before: { title: 'before', content }, document: { title: 'after', content } },
  };
  const ready = vi.fn();
  const view = render(<AgentPreview proposal={proposal} onReadyChange={ready} onFailure={() => {}} />);
  expect(ready).toHaveBeenLastCalledWith(false);
  const blocks = [...view.container.querySelectorAll('.code-block')];
  for (const [index, block] of blocks.entries()) {
    await act(async () => {
      block.querySelector('p')?.remove();
      const image = document.createElement('img');
      Object.defineProperties(image, { complete: { value: true }, naturalWidth: { value: 100 } });
      block.append(image);
    });
    expect(ready).toHaveBeenLastCalledWith(index === 1);
  }
  expect(ready.mock.calls.map(([value]) => value).filter(Boolean)).toHaveLength(1);
  await act(async () => {
    const error = document.createElement('p');
    error.className = 'block-feedback-error';
    blocks[0]!.append(error);
  });
  expect(ready).toHaveBeenLastCalledWith(false);
});

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { AgentReview } from '../../../../src/features/agent/agent-review';
import { readAgentPreview, type PreviewPosition } from '../../../../src/features/agent/agent-preview';
import type { AgentProposal } from '../../../../src/features/agent/agent-types';
vi.mock('../../../../src/features/editor/document-editor', () => ({
  DocumentEditor: ({ ariaLabel }: { ariaLabel: string }) => <div>{ariaLabel}</div>,
}));
afterEach(cleanup);
const content = {
  type: 'doc',
  content: [{ type: 'paragraph', attrs: { blockId: 'one' }, content: [{ type: 'text', text: '原来的文字' }] }],
};
const proposal: AgentProposal = {
  id: 'one',
  runId: 'run',
  documentId: 'doc',
  digest: 'digest',
  baseRevision: 1,
  summary: '更新标题',
  status: 'pending',
  expiresAt: '2099-01-01',
  preview: { before: { title: '原始标题', content }, document: { title: '建议标题', content } },
};
it('defaults to changes, preserves the chosen view across reopening, and shows success in place', () => {
  const position: PreviewPosition = { view: 'changes', scrollTop: 0 };
  const apply = vi.fn();
  function View({ item = proposal, unsaved = false }: { item?: AgentProposal; unsaved?: boolean }) {
    const [ready, setReady] = useState(false);
    return (
      <AgentReview
        proposal={item}
        preview={readAgentPreview(item)}
        position={position}
        ready={ready}
        failed={false}
        applying={false}
        unsaved={unsaved}
        chatOpen={false}
        onChatToggle={() => {}}
        onClose={() => {}}
        onReady={setReady}
        onFailure={() => {}}
        onApply={apply}
        onReject={() => {}}
        onRegenerate={() => {}}
        onOpenDocument={() => {}}
      />
    );
  }
  const view = render(<View />);
  expect(screen.getByRole('button', { name: '修改对比' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: '最终效果' }));
  expect(position.view).toBe('result');
  view.rerender(<View unsaved />);
  expect((screen.getByRole('button', { name: '确认修改《建议标题》' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toContain('未同步修改');
  view.rerender(<View />);
  fireEvent.click(screen.getByRole('button', { name: '确认修改《建议标题》' }));
  expect(apply).toHaveBeenCalledTimes(1);
  view.unmount();
  render(<View item={{ ...proposal, status: 'applied' }} />);
  expect(screen.getByRole('button', { name: '最终效果' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('status').textContent).toContain('修改已应用');
  expect(screen.queryByRole('button', { name: '确认修改《建议标题》' })).toBeNull();
  expect(screen.getByRole('button', { name: '查看文章' })).toBeTruthy();
});

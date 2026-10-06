import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { type PreviewPosition, readAgentPreview } from '../../../../src/features/agent/agent-preview';
import { AgentProposalSummary } from '../../../../src/features/agent/agent-proposal-summary';
import { AgentReview } from '../../../../src/features/agent/agent-review';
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

it('makes the confirmation consequences and title/body/media impact explicit while folding technical fields', () => {
  render(
    <AgentReview
      proposal={proposal}
      preview={readAgentPreview(proposal)}
      position={{ view: 'changes', scrollTop: 0 }}
      ready
      failed={false}
      applying={false}
      unsaved={false}
      chatOpen={false}
      onChatToggle={() => {}}
      onClose={() => {}}
      onReady={() => {}}
      onFailure={() => {}}
      onApply={() => {}}
      onReject={() => {}}
      onRegenerate={() => {}}
      onOpenDocument={() => {}}
    />,
  );
  const summary = screen.getByRole('region', { name: '确认后的变化' });
  expect(summary).toHaveTextContent('标题');
  expect(summary).toHaveTextContent('正文保持不变');
  expect(summary).toHaveTextContent('媒体保持不变');
  expect(summary).toHaveTextContent('确认后');
  expect(screen.getByText('提案 ID：one')).not.toBeVisible();
});

it('includes changed HTML embeds in the media confirmation summary', () => {
  const htmlBlock = (caption: string) => ({
    type: 'htmlEmbed',
    attrs: {
      blockId: 'html-one',
      assetId: '00000000-0000-4000-8000-000000000001',
      filename: 'article.html',
      mimeType: 'text/html',
      size: 20,
      title: 'HTML 内容',
      caption,
      height: 420,
      externalResources: false,
    },
  });
  const item = {
    ...proposal,
    preview: {
      before: { title: '文章', content: { type: 'doc', content: [htmlBlock('<p>原始内容</p>')] } },
      document: { title: '文章', content: { type: 'doc', content: [htmlBlock('<p>修改内容</p>')] } },
    },
  };
  render(<AgentProposalSummary proposal={item} />);
  const summary = screen.getByRole('region', { name: '确认后的变化' });
  expect(summary).toHaveTextContent('媒体变化：1 处');
  expect(screen.getByText(/^媒体变化：1 处.*HTML/)).toBeVisible();
  expect(summary).not.toHaveTextContent('媒体保持不变');
});

import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentProvider, attachSelectionToAgent } from '../../../../src/features/agent/agent-provider';
import { SettingsNavigation } from '../../../../src/features/settings/settings-navigation';

const session = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('Deferred Agent must not initialize');
  }),
);
vi.mock('../../../../src/features/agent/use-durable-agent-drafts', () => ({ useDurableAgentDrafts: session }));
it('renders normal UI without initializing deferred Agent state or dispatching Agent selection commands', () => {
  const command = vi.fn();
  window.addEventListener('dontskb:agent-context', command);
  try {
    render(
      <AgentProvider>
        <p>知识库正文</p>
      </AgentProvider>,
    );
    expect(screen.getByText('知识库正文')).toBeVisible();
    attachSelectionToAgent({ title: 'Current', text: 'Selection' });
    expect(session).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:agent-context', command);
  }
});
it('does not offer deferred Agent settings while retaining ordinary preferences and data management', () => {
  render(<SettingsNavigation value="通用" onChange={() => {}} />);
  expect(screen.queryByRole('button', { name: 'AI 与助手' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '通用' })).toBeVisible();
  expect(screen.getByRole('button', { name: '数据管理' })).toBeVisible();
});

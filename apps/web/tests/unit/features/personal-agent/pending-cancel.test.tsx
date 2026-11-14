import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  AgentConversation,
  type AgentConversationProps,
} from '../../../../src/features/personal-agent/conversation/agent-conversation';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../src/features/personal-agent/messages/task-row', () => ({ TaskRow: () => null }));
vi.mock('../../../../src/features/personal-agent/composer/agent-composer', () => ({
  AgentComposer: ({ onStop }: { onStop?: () => void }) => (onStop ? <button onClick={onStop}>停止</button> : null),
}));

it.each(['running', 'waiting_confirmation'])('can stop the current %s task without approving a proposal', status => {
  const cancel = vi.fn().mockResolvedValue(undefined);
  const decide = vi.fn();
  const agent = {
    owner: 'owner',
    origin: 'https://local.invalid',
    conversationId: 'conversation',
    busy: false,
    snapshot: { tasks: [{ id: 'pending', goal: '待处理目标', status }], conversation: { id: 'conversation' } },
    models: { data: [{ available: true, name: 'local' }] },
    proposalApi: { decide },
    cancel,
  } as unknown as AgentConversationProps['agent'];
  render(<AgentConversation agent={agent} />);
  fireEvent.click(screen.getByRole('button', { name: '停止' }));
  expect(cancel).toHaveBeenCalledExactlyOnceWith('pending');
  expect(decide).not.toHaveBeenCalled();
});

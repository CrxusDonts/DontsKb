import { AgentCodeBlock } from '@dontskb/ui/agent-code-block';
import { AgentResponse } from '@dontskb/ui/agent-response';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

it.each(['回答', '代码'])('reports a rejected %s clipboard write without claiming success', async kind => {
  const onCopy = vi
    .fn(async (): Promise<void> => {
      throw new Error('Clipboard permission rejected');
    })
    .mockResolvedValueOnce(undefined);
  render(
    kind === '回答' ? (
      <AgentResponse status="complete" onCopy={onCopy}>
        真实回答
      </AgentResponse>
    ) : (
      <AgentCodeBlock code="const a = 1" onCopy={onCopy} />
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: `复制${kind}` }));
  fireEvent.click(await screen.findByRole('button', { name: '已复制' }));
  expect(await screen.findByRole('status')).toHaveTextContent('复制失败');
  expect(screen.queryByRole('button', { name: '已复制' })).not.toBeInTheDocument();
  expect(onCopy).toHaveBeenCalledTimes(2);
});

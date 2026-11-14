import { BackendApiError } from '@dontskb/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import { definitelyRejected } from '../../../../src/features/personal-agent/runtime/operation-outcome';
import { QueuedTaskEditor } from '../../../../src/features/personal-agent/messages/task-banner';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
it('never treats an authentication failure or invalid response as proof that a previous operation was rejected', () => {
  for (const status of [401, 403, 500])
    expect(definitelyRejected(new BackendApiError(status, 'unauthenticated', '错误'))).toBe(false);
  expect(definitelyRejected(new BackendApiError(400, 'invalid_response', '错误'))).toBe(false);
  expect(definitelyRejected(new BackendApiError(409, 'operation_conflict', '冲突'))).toBe(true);
});
it('keeps unknown queued edits frozen and open until the exact input is acknowledged', async () => {
  const save = vi.fn().mockResolvedValueOnce('unknown').mockResolvedValueOnce('acknowledged');
  const close = vi.fn();
  render(<QueuedTaskEditor initialGoal="编辑A" pending={null} busy={false} save={save} close={close} />);
  fireEvent.click(screen.getByRole('button', { name: '保存排队目标' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveAttribute('readonly'));
  expect(close).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '编辑B' } });
  expect(screen.getByRole('textbox')).toHaveValue('编辑A');
  fireEvent.click(screen.getByRole('button', { name: '核实上次编辑' }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(save.mock.calls).toEqual([['编辑A'], ['编辑A']]);
});
it('lets the user correct a definitively rejected code admission without freezing it as unknown', () => {
  expect(definitelyRejected(new BackendApiError(503, 'agent_sandbox_unavailable', '代码沙箱不可用'))).toBe(true);
});

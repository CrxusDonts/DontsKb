import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { CodeArtifact, CodeArtifactApi } from '../../../../../src/features/personal-agent/code/code-artifact-api';
import { AgentComposer } from '../../../../../src/features/personal-agent/composer/agent-composer';

const artifact = { artifactId: 'artifact', version: 1, title: '绘图' } as CodeArtifact;
beforeEach(() => localStorage.clear());

it('offers ordinary composition without an execution mode or configuration banner', async () => {
  const send = vi.fn().mockResolvedValue(true);
  render(<AgentComposer scope="demand" running={false} available busy={false} onSend={send} />);
  expect(screen.queryByRole('switch', { name: '代码沙箱' })).not.toBeInTheDocument();
  expect(screen.queryByText(/代码沙箱尚未就绪/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '解释这个概念' } });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[2]).toBeUndefined();
});

it('keeps the selected code version frozen for an unknown-operation retry without granting a mode', async () => {
  const send = vi.fn().mockResolvedValue(false);
  render(
    <AgentComposer
      scope="retry"
      running={false}
      available
      busy={false}
      onSend={send}
      starter={{ id: 'reuse', text: '再次使用绘图', reuse: artifact }}
    />,
  );
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('再次使用绘图'));
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[2]).toEqual({ executionInputs: { reuse: { artifactId: 'artifact', version: 1 } } });
  expect(screen.getByRole('button', { name: '移除代码作品' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});

it('offers code selection in the materials menu without requiring a switch', async () => {
  const api = { list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }) } as unknown as CodeArtifactApi;
  render(<AgentComposer scope="picker" running={false} available busy={false} onSend={vi.fn()} codeApi={api} />);
  await userEvent.click(screen.getByRole('button', { name: '添加附件' }));
  const item = await screen.findByRole('menuitem', { name: '添加代码作品' });
  fireEvent.click(item);
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
  await waitFor(() => expect(api.list).toHaveBeenCalled());
});

it('consumes an oversized reuse request without replaying it after the user trims the draft', async () => {
  const original = '长'.repeat(18000);
  localStorage.setItem('dontskb:personal-agent-draft:v2:long-reuse', JSON.stringify({ text: original }));
  const consumed = vi.fn();
  render(
    <AgentComposer
      scope="long-reuse"
      running={false}
      available
      busy={false}
      onSend={vi.fn()}
      starter={{ id: 'once', text: '再次使用绘图', append: true, reuse: artifact }}
      onStarterConsumed={consumed}
    />,
  );
  expect(screen.getByRole('textbox')).toHaveValue(original);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '用户精简的原稿' } });
  expect(screen.getByRole('textbox')).toHaveValue('用户精简的原稿');
  expect(screen.queryByRole('button', { name: '移除代码作品' })).not.toBeInTheDocument();
  expect(consumed).toHaveBeenCalledOnce();
});

it('does not import an old authorization draft into the new input protocol', () => {
  const old = JSON.stringify({ text: '旧授权不能转换', options: { sandbox: { enabled: true } } });
  localStorage.setItem('dontskb:personal-agent-draft:v1:demand-old', old);
  render(<AgentComposer scope="demand-old" running={false} available busy={false} onSend={vi.fn()} />);
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(localStorage.getItem('dontskb:personal-agent-draft:v1:demand-old')).toBe(old);
});

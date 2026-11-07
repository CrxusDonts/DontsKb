import { BackendApiError } from '@dontskb/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CapturePermissions } from '../../../../src/features/personal-agent/capture-permissions';
import { ConnectionSettingsPanel } from '../../../../src/features/personal-agent/connection-settings';
import { MemorySettingsPanel } from '../../../../src/features/personal-agent/memory-settings';
import type { PersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
it('keeps an unknown memory decision immutable across remount and retries the original operation', async () => {
  const api = {
    memories: vi.fn().mockResolvedValue([]),
    memorySettings: vi.fn().mockResolvedValue({ enabled: false, revision: 1 }),
    saveMemory: vi.fn().mockRejectedValue(new TypeError('offline')),
  } as unknown as PersonalAgentApi;
  const props = { api, scope: 'owner-origin', conversation: 'conversation', close: vi.fn() };
  const first = render(<MemorySettingsPanel {...props} />);
  const input = screen.getByRole('textbox', { name: '新增记忆' });
  fireEvent.change(input, { target: { value: '偏好中文' } });
  await waitFor(() => expect(screen.getByRole('button', { name: '确认保存记忆' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '确认保存记忆' }));
  await waitFor(() => expect(api.saveMemory).toHaveBeenCalledTimes(1));
  const call = vi.mocked(api.saveMemory).mock.calls[0];
  first.unmount();
  render(<MemorySettingsPanel {...props} />);
  fireEvent.click(screen.getByRole('button', { name: '按原操作核实重试' }));
  await waitFor(() => expect(api.saveMemory).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.saveMemory).mock.calls[1]).toEqual(call);
});
it('never puts a connection credential into durable draft storage while retaining its original creation id', async () => {
  const api = {
    profiles: vi.fn().mockResolvedValue(['contract']),
    connections: vi.fn().mockResolvedValue([]),
    connectionGrants: vi.fn().mockResolvedValue([]),
    createConnection: vi.fn().mockRejectedValue(new TypeError('offline')),
  } as unknown as PersonalAgentApi;
  render(<ConnectionSettingsPanel api={api} scope="owner-origin" close={vi.fn()} />);
  await screen.findByRole('textbox', { name: '连接名称' });
  fireEvent.change(screen.getByRole('textbox', { name: '连接名称' }), { target: { value: '连接' } });
  fireEvent.click(screen.getByRole('combobox', { name: '部署连接' }));
  fireEvent.click(await screen.findByRole('option', { name: 'contract' }));
  fireEvent.change(screen.getByLabelText('连接凭据'), { target: { value: 'private-connection-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '创建连接' }));
  await waitFor(() => expect(api.createConnection).toHaveBeenCalledTimes(1));
  expect(Object.values(localStorage).join('')).not.toContain('private-connection-secret');
  fireEvent.click(screen.getByRole('button', { name: '按原操作核实连接' }));
  await waitFor(() => expect(api.createConnection).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.createConnection).mock.calls[1]).toEqual(vi.mocked(api.createConnection).mock.calls[0]);
});

it('releases a definitively rejected capture authorization id so a new device can authorize again', async () => {
  const api = {
    captureGrants: vi.fn().mockResolvedValue([]),
    grantCapture: vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new BackendApiError(409, 'operation_conflict', '旧会话授权冲突'))
      .mockResolvedValue({}),
  } as unknown as PersonalAgentApi;
  render(<CapturePermissions api={api} scope="owner-origin" conversation="conversation" close={vi.fn()} />);
  const button = screen.getByRole('button', { name: '授权此设备一小时' });
  fireEvent.click(button);
  await waitFor(() => expect(api.grantCapture).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(api.grantCapture).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.grantCapture).mock.calls[1]?.[1]).toBe(vi.mocked(api.grantCapture).mock.calls[0]?.[1]);
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(api.grantCapture).toHaveBeenCalledTimes(3));
  expect(vi.mocked(api.grantCapture).mock.calls[2]?.[1]).not.toBe(vi.mocked(api.grantCapture).mock.calls[0]?.[1]);
});

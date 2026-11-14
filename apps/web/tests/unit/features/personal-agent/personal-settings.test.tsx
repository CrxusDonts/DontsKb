import { BackendApiError } from '@dontskb/api-client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CapturePermissions } from '../../../../src/features/personal-agent/settings/capture-permissions';
import { ConnectionSettingsPanel } from '../../../../src/features/personal-agent/settings/connection-settings';
import { MemorySettingsPanel } from '../../../../src/features/personal-agent/settings/memory-settings';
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
  fireEvent.click(await screen.findByRole('button', { name: '新建连接' }));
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

it('toggles long-term memory with the current revision and expands correction under its row', async () => {
  const memory = { id: 'memory', content: '偏好中文', revision: 3, updatedAt: '2026-11-08T00:00:00Z' };
  const api = {
    memories: vi.fn().mockResolvedValue([memory]),
    memorySettings: vi.fn().mockResolvedValue({ enabled: false, revision: 2 }),
    setMemorySettings: vi.fn().mockResolvedValue({}),
    saveMemory: vi.fn().mockResolvedValue({}),
  } as unknown as PersonalAgentApi;
  render(<MemorySettingsPanel api={api} scope="scope" conversation={null} close={vi.fn()} presentation="page" />);
  const toggle = screen.getByRole('switch', { name: '长期记忆' });
  await waitFor(() => expect(toggle).toBeEnabled());
  fireEvent.click(toggle);
  await waitFor(() => expect(api.setMemorySettings).toHaveBeenCalledWith(expect.any(String), 2, true));
  await waitFor(() => expect(screen.getByRole('button', { name: '纠正' })).toBeEnabled());
  expect(screen.queryByRole('textbox', { name: '纠正内容' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '纠正' }));
  const input = screen.getByRole('textbox', { name: '纠正内容' });
  fireEvent.change(input, { target: { value: '偏好简体中文' } });
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
  expect(api.saveMemory).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  fireEvent.click(screen.getByRole('button', { name: '确认保存记忆' }));
  await waitFor(() =>
    expect(api.saveMemory).toHaveBeenCalledWith(expect.any(String), '偏好简体中文', undefined, 'memory', 3),
  );
});

it('expands tool permissions and preserves an unknown grant operation for retry', async () => {
  const connection = {
    id: 'connection',
    name: '测试连接',
    endpoint: 'https://example.invalid/mcp',
    credentialConfigured: false,
    testedAt: null,
    revokedAt: null,
    errorCode: null,
    tools: [{ name: 'lookup', description: '查询', risk: 'read', inputSchema: {} }],
  };
  const api = {
    profiles: vi.fn().mockResolvedValue([]),
    connections: vi.fn().mockResolvedValue([connection]),
    connectionGrants: vi.fn().mockResolvedValue([]),
    grantConnection: vi.fn().mockRejectedValue(new TypeError('offline')),
  } as unknown as PersonalAgentApi;
  render(<ConnectionSettingsPanel api={api} scope="scope" close={vi.fn()} presentation="page" />);
  const details = await screen.findByRole('button', { name: '测试连接 工具授权' });
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  fireEvent.click(details);
  const checkbox = screen.getByRole('checkbox', { name: '授权此设备查询 lookup' });
  fireEvent.click(checkbox);
  await waitFor(() => expect(api.grantConnection).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(checkbox).toBeEnabled());
  fireEvent.click(checkbox);
  await waitFor(() => expect(api.grantConnection).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.grantConnection).mock.calls[1]).toEqual(vi.mocked(api.grantConnection).mock.calls[0]);
});

it('does not create a connection on an IME Enter', async () => {
  const api = {
    profiles: vi.fn().mockResolvedValue(['contract']),
    connections: vi.fn().mockResolvedValue([]),
    createConnection: vi.fn(),
  } as unknown as PersonalAgentApi;
  render(<ConnectionSettingsPanel api={api} scope="scope" close={vi.fn()} presentation="page" />);
  fireEvent.click(await screen.findByRole('button', { name: '新建连接' }));
  const input = screen.getByRole('textbox', { name: '连接名称' });
  fireEvent.change(input, { target: { value: '测试连接' } });
  fireEvent.click(screen.getByRole('combobox', { name: '部署连接' }));
  fireEvent.click(await screen.findByRole('option', { name: 'contract' }));
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
  fireEvent.compositionEnd(input);
  expect(api.createConnection).not.toHaveBeenCalled();
  expect(
    within(screen.getByRole('group', { name: '服务连接' })).getByRole('button', { name: '创建连接' }),
  ).toBeEnabled();
});

it('revokes an active current-device tool grant when its checkbox is cleared', async () => {
  const api = {
    profiles: vi.fn().mockResolvedValue([]),
    connections: vi.fn().mockResolvedValue([
      {
        id: 'c',
        name: '连接',
        endpoint: 'https://example.invalid',
        tools: [{ name: 'lookup', risk: 'read', description: '', inputSchema: {} }],
      },
    ]),
    connectionGrants: vi.fn().mockResolvedValue([
      {
        id: 'grant',
        connectionId: 'c',
        toolName: 'lookup',
        currentDevice: true,
        revokedAt: null,
        expiresAt: '2099-01-01T00:00:00Z',
      },
    ]),
    revokeConnectionGrant: vi.fn().mockResolvedValue({}),
  } as unknown as PersonalAgentApi;
  render(<ConnectionSettingsPanel api={api} scope="scope" close={vi.fn()} presentation="page" />);
  fireEvent.click(await screen.findByRole('button', { name: '连接 工具授权' }));
  const checkbox = screen.getByRole('checkbox', { name: '授权此设备查询 lookup' });
  expect(checkbox).toBeChecked();
  fireEvent.click(checkbox);
  await waitFor(() => expect(api.revokeConnectionGrant).toHaveBeenCalledWith('grant'));
});

it('retains a pending connection on remount and reconciles before resending credentials', async () => {
  const api = {
    profiles: vi.fn().mockResolvedValue(['contract']),
    connections: vi.fn().mockResolvedValue([]),
    connectionGrants: vi.fn().mockResolvedValue([]),
    createConnection: vi.fn().mockRejectedValue(new TypeError('offline')),
  } as unknown as PersonalAgentApi;
  const props = { api, scope: 'scope', close: vi.fn(), presentation: 'page' as const };
  const first = render(<ConnectionSettingsPanel {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '新建连接' }));
  fireEvent.change(screen.getByRole('textbox', { name: '连接名称' }), { target: { value: '连接' } });
  fireEvent.click(screen.getByRole('combobox', { name: '部署连接' }));
  fireEvent.click(await screen.findByRole('option', { name: 'contract' }));
  fireEvent.change(screen.getByLabelText('连接凭据'), { target: { value: 'test-only-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '创建连接' }));
  await screen.findByRole('alert');
  const operation = vi.mocked(api.createConnection).mock.calls[0]![0];
  first.unmount();
  const second = render(<ConnectionSettingsPanel {...props} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '按原操作核实连接' })).toBeEnabled());
  expect(screen.getByLabelText('连接凭据')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: '按原操作核实连接' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('需要重新输入原连接凭据');
  expect(api.createConnection).toHaveBeenCalledTimes(1);
  second.unmount();
  vi.mocked(api.connections).mockResolvedValue([{ id: operation, tools: [] }] as unknown as Awaited<
    ReturnType<PersonalAgentApi['connections']>
  >);
  render(<ConnectionSettingsPanel {...props} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '按原操作核实连接' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '按原操作核实连接' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '按原操作核实连接' })).not.toBeInTheDocument());
  expect(api.createConnection).toHaveBeenCalledTimes(1);
});

it('keeps a memory correction inside its own row and cancels without writing', async () => {
  const api = {
    memories: vi
      .fn()
      .mockResolvedValue([{ id: 'm', content: '待纠正的记忆', revision: 1, updatedAt: '2026-11-08T00:00:00Z' }]),
    memorySettings: vi.fn().mockResolvedValue({ enabled: true, revision: 1 }),
    saveMemory: vi.fn(),
  } as unknown as PersonalAgentApi;
  render(<MemorySettingsPanel api={api} scope="scope" conversation={null} close={vi.fn()} presentation="page" />);
  fireEvent.click(await screen.findByRole('button', { name: '纠正' }));
  expect(screen.getByRole('textbox', { name: '纠正内容' })).toHaveValue('待纠正的记忆');
  fireEvent.click(screen.getByRole('button', { name: '取消纠正' }));
  expect(screen.queryByRole('textbox', { name: '纠正内容' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '新增记忆' })).toHaveValue('');
  expect(api.saveMemory).not.toHaveBeenCalled();
});

vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useBlocker: () => {},
}));

import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ModelProfileEditor } from '../../../../src/features/settings/model-profile-editor';
import { ModelProfilesPanel } from '../../../../src/features/settings/model-profiles';
import type { ModelProfilesApi } from '../../../../src/features/settings/model-profiles-api';

type Profile = BackendComponents['schemas']['AgentModelProfile'];
const a: Profile = {
  id: 'a',
  revision: 1,
  configurationVersionId: 'version-a',
  name: '模型A',
  baseUrl: 'https://a.test/v1',
  modelName: 'model-a',
  enabled: true,
  archived: false,
  hasApiKey: true,
  reasoningSummary: false,
  options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
  supportedEfforts: [],
};
const b: Profile = {
  ...a,
  id: 'b',
  configurationVersionId: 'version-b',
  name: '模型B',
  baseUrl: 'https://b.test/v1',
  modelName: 'model-b',
};
const catalog = {
  revision: 5,
  defaultSource: 'personal' as const,
  defaultProfileId: 'a',
  items: [a, b],
  nextCursor: null,
};
function setup(overrides: Partial<ModelProfilesApi> = {}) {
  const api = {
    list: vi.fn().mockResolvedValue(catalog),
    create: vi.fn(),
    update: vi.fn().mockResolvedValue(b),
    selectDefault: vi.fn().mockResolvedValue({ source: 'personal', profileId: 'b' }),
    archive: vi.fn().mockResolvedValue(b),
    ...overrides,
  } as unknown as ModelProfilesApi;
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelProfilesPanel api={api} />
    </QueryClientProvider>,
  );
  return { ...view, api };
}
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: async (_name: string, callback: () => unknown) => callback() },
  });
});
it('lists independent models and editing B does not silently change default A', async () => {
  const { api } = setup();
  const saved = await screen.findByRole('group', { name: '已保存模型' });
  expect(within(saved).getByText('模型A')).toBeVisible();
  expect(screen.getByText('模型B')).toBeVisible();
  expect(screen.queryByRole('switch', { name: '启用个人模型' })).not.toBeInTheDocument();
  const row = screen.getByText('模型B').closest('div.border-b')!;
  fireEvent.click(within(row as HTMLElement).getByRole('button', { name: '编辑' }));
  expect(screen.getByRole('form', { name: '编辑模型' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'updated-b' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ baseRevision: 1, modelName: 'updated-b', apiKey: null }),
    ),
  );
  expect(api.selectDefault).not.toHaveBeenCalled();
  expect(api.create).not.toHaveBeenCalled();
});
it('preserves the original operation and keeps key out of persistent storage on an unknown save', async () => {
  const create = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(b);
  setup({ create });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '新模型' } });
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://new.test/v1' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'new-model' } });
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'test-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText(/保存结果尚未确认/);
  expect(JSON.stringify(localStorage)).not.toContain('test-secret');
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create.mock.calls[1]![0]).toEqual(create.mock.calls[0]![0]);
});
it('retains editor input on revision conflict and does not claim connection success', async () => {
  const conflict = new BackendApiError(409, 'revision_conflict', 'conflict');
  setup({ update: vi.fn().mockRejectedValue(conflict) });
  await screen.findByText('模型B');
  fireEvent.click(
    within(screen.getByText('模型B').closest('div.border-b') as HTMLElement).getByRole('button', { name: '编辑' }),
  );
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: '保留输入' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('输入已保留');
  expect(screen.getByLabelText('模型标识')).toHaveValue('保留输入');
  expect(screen.queryByText(/连接正常/)).not.toBeInTheDocument();
});
it('requires a replacement when archiving the default and submits it atomically', async () => {
  const { api } = setup();
  const saved = await screen.findByRole('group', { name: '已保存模型' });
  fireEvent.click(
    within(within(saved).getByText('模型A').closest('div.border-b') as HTMLElement).getByRole('button', {
      name: '移除',
    }),
  );
  expect(screen.getByRole('button', { name: '确认移除' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('选择替代默认模型'));
  fireEvent.click(await screen.findByRole('option', { name: '模型B' }));
  fireEvent.click(screen.getByRole('button', { name: '确认移除' }));
  await waitFor(() =>
    expect(api.archive).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({
        baseRevision: 1,
        catalogRevision: 5,
        replacement: expect.objectContaining({ profileId: 'b', expectedModelVersion: 'version-b' }),
      }),
    ),
  );
});
it('refuses to append pages from a different catalog revision', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ ...catalog, items: [a], nextCursor: 'cursor' })
    .mockResolvedValueOnce({ ...catalog, revision: 6, items: [b] });
  setup({ list });
  fireEvent.click(await screen.findByRole('button', { name: '加载更多' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('模型目录已变化');
  expect(screen.queryByText('模型B')).not.toBeInTheDocument();
});

it('ignores a late directory from an unmounted owner', async () => {
  let finish!: (value: typeof catalog) => void;
  const oldList = vi.fn(
    () =>
      new Promise<typeof catalog>(resolve => {
        finish = resolve;
      }),
  );
  const first = setup({ list: oldList });
  await waitFor(() => expect(oldList).toHaveBeenCalled());
  first.unmount();
  setup({ list: vi.fn().mockResolvedValue({ ...catalog, items: [{ ...b, name: '新账号模型' }] }) });
  expect(await screen.findByText('新账号模型')).toBeVisible();
  finish(catalog);
  expect(screen.queryByText('模型A')).not.toBeInTheDocument();
});
it('pauses one profile without changing another profile or the default', async () => {
  const { api } = setup();
  await screen.findByText('模型B');
  const row = screen.getByText('模型B').closest('div.border-b') as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: '暂停新任务' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ enabled: false, baseRevision: 1, apiKey: null, modelName: 'model-b' }),
    ),
  );
  expect(api.selectDefault).not.toHaveBeenCalled();
});
it('declares image capability and supported reasoning choices without guessing from the model name', async () => {
  const { api } = setup();
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '模型C' } });
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://c.test/v1' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'model-c' } });
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'secret-c' } });
  fireEvent.click(screen.getByText('高级设置'));
  fireEvent.change(screen.getByLabelText('已支持的推理强度'), { target: { value: 'low,high' } });
  fireEvent.change(screen.getByLabelText('推理强度'), { target: { value: 'high' } });
  fireEvent.click(screen.getByLabelText('图片输入能力'));
  fireEvent.click(await screen.findByRole('option', { name: '支持' }));
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ reasoningEffort: 'high', supportedEfforts: ['low', 'high'], supportsVision: true }),
    ),
  );
});
it('reuses an unknown default-selection operation after leaving and reopening the settings panel', async () => {
  const selectDefault = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ source: 'personal', profileId: 'b' });
  const first = setup({ selectDefault });
  await screen.findByText('模型B');
  fireEvent.click(
    within(screen.getByText('模型B').closest('div.border-b') as HTMLElement).getByRole('button', { name: '设为默认' }),
  );
  await screen.findByText(/操作结果尚未确认/);
  const original = selectDefault.mock.calls[0]![0];
  first.unmount();
  setup({ selectDefault });
  fireEvent.click(await screen.findByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(2));
  expect(selectDefault.mock.calls[1]![0]).toEqual(original);
});
it('recovers a lost create response after reopening without persisting the key', async () => {
  const create = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(b);
  const first = setup({ create });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '恢复模型' } });
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://restore.test/v1' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'restore-model' } });
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'secret-recovery' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText(/保存结果尚未确认/);
  const original = create.mock.calls[0]![0];
  expect(JSON.stringify(localStorage)).not.toContain('secret-recovery');
  first.unmount();
  setup({ create });
  await screen.findByRole('button', { name: '恢复未确认保存' });
  expect(screen.getAllByRole('button', { name: '编辑' })[0]).toBeEnabled();
  fireEvent.click(await screen.findByRole('button', { name: '恢复未确认保存' }));
  expect(screen.getByLabelText('API Key')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'secret-recovery' } });
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create.mock.calls[1]![0]).toEqual(original);
});
it('two mounted directories do not overwrite an unresolved default operation', async () => {
  let resolveFirst!: (value: { source: 'personal'; profileId: string }) => void;
  const selectDefault = vi.fn().mockImplementation(
    () =>
      new Promise(resolve => {
        resolveFirst = resolve;
      }),
  );
  const first = setup({ selectDefault });
  const second = setup({ selectDefault });
  await waitFor(() => expect(screen.getAllByRole('button', { name: '设为默认' })).toHaveLength(2));
  const buttons = screen.getAllByRole('button', { name: '设为默认' });
  fireEvent.click(buttons[0]!);
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(1));
  const saved = JSON.stringify(localStorage);
  fireEvent.click(buttons[1]!);
  await waitFor(() => expect(screen.getByText('已有未确认的模型操作，请在原页面核实。')).toBeVisible());
  expect(selectDefault).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(localStorage)).toBe(saved);
  resolveFirst({ source: 'personal', profileId: 'b' });
  first.unmount();
  second.unmount();
});
it('a late completed operation cannot delete a newer stored intent', async () => {
  let resolveFirst!: (value: { source: 'personal'; profileId: string }) => void;
  const selectDefault = vi.fn().mockImplementation(
    () =>
      new Promise(resolve => {
        resolveFirst = resolve;
      }),
  );
  setup({ selectDefault });
  fireEvent.click(await screen.findByRole('button', { name: '设为默认' }));
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(1));
  const key = Object.keys(localStorage).find(item => item.startsWith('dontskb:model-profiles-intent:v1:test:'))!;
  const other = JSON.parse(localStorage.getItem(key)!);
  other.body.operationId = '11111111-1111-4111-8111-111111111111';
  const otherKey = `dontskb:model-profiles-intent:v1:test:${other.body.operationId}`;
  localStorage.setItem(otherKey, JSON.stringify(other));
  resolveFirst({ source: 'personal', profileId: 'b' });
  await waitFor(() => expect(screen.queryByText('操作结果尚未确认，重试将沿用同一操作。')).not.toBeInTheDocument());
  await waitFor(() => expect(localStorage.getItem(otherKey)).toBe(JSON.stringify(other)));
});

it('two mounted editors retain a later operation when the first response arrives', async () => {
  let resolveFirst!: (value: Profile) => void;
  const create = vi.fn().mockImplementation(
    () =>
      new Promise(resolve => {
        resolveFirst = resolve;
      }),
  );
  const api = {
    list: vi.fn(),
    create,
    update: vi.fn(),
    selectDefault: vi.fn(),
    archive: vi.fn(),
  } as unknown as ModelProfilesApi;
  const editor = () => (
    <ModelProfileEditor api={api} profile={null} scope="editors" onClose={() => {}} onSaved={() => {}} />
  );
  render(
    <>
      {editor()}
      {editor()}
    </>,
  );
  const forms = screen.getAllByRole('form', { name: '添加模型' });
  for (const form of forms) {
    fireEvent.change(within(form).getByLabelText('名称'), { target: { value: '模型' } });
    fireEvent.change(within(form).getByLabelText('API 基础地址'), { target: { value: 'https://example.test/v1' } });
    fireEvent.change(within(form).getByLabelText('模型标识'), { target: { value: 'model' } });
    fireEvent.change(within(form).getByLabelText('API Key'), { target: { value: 'synthetic-secret' } });
  }
  fireEvent.click(within(forms[0]!).getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  fireEvent.click(within(forms[1]!).getByRole('button', { name: '保存配置' }));
  expect(create).toHaveBeenCalledTimes(1);
  const firstKey = Object.keys(localStorage).find(key => key.startsWith('dontskb:model-profile-save:v1:editors:'))!;
  const later = JSON.parse(localStorage.getItem(firstKey)!);
  later.body.operationId = '22222222-2222-4222-8222-222222222222';
  const laterKey = `dontskb:model-profile-save:v1:editors:${later.body.operationId}`;
  localStorage.setItem(laterKey, JSON.stringify(later));
  resolveFirst(b);
  await waitFor(() => expect(localStorage.getItem(firstKey)).toBeNull());
  expect(localStorage.getItem(laterKey)).toBe(JSON.stringify(later));
  expect(JSON.stringify(localStorage)).not.toContain('synthetic-secret');
});
it('recovers multiple distinct saved editor operations one at a time', async () => {
  const key = 'dontskb:model-profile-save:v1:test';
  for (const [operationId, name] of [
    ['11111111-1111-4111-8111-111111111111', '待核实 A'],
    ['22222222-2222-4222-8222-222222222222', '待核实 B'],
  ]) {
    localStorage.setItem(
      `${key}:${operationId}`,
      JSON.stringify({
        profile: null,
        requiresKey: true,
        body: {
          operationId,
          baseRevision: 0,
          name,
          baseUrl: 'https://example.test/v1',
          modelName: 'model',
          enabled: true,
        },
      }),
    );
  }
  const create = vi.fn().mockResolvedValue(b);
  setup({ create });
  const recoveries = await screen.findAllByRole('button', { name: '恢复未确认保存' });
  expect(recoveries).toHaveLength(2);
  fireEvent.click(recoveries[1]!);
  expect(screen.getByLabelText('名称')).toHaveValue('待核实 B');
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'original-key' } });
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: '22222222-2222-4222-8222-222222222222' }),
    ),
  );
  await waitFor(() => expect(screen.getAllByRole('button', { name: '恢复未确认保存' })).toHaveLength(1));
  expect(localStorage.getItem(`${key}:11111111-1111-4111-8111-111111111111`)).not.toBeNull();
});
it('keeps a directory intent after an operation conflict', async () => {
  const selectDefault = vi.fn().mockRejectedValue(new BackendApiError(409, 'operation_conflict', 'conflict'));
  setup({ selectDefault });
  fireEvent.click(await screen.findByRole('button', { name: '设为默认' }));
  await screen.findByRole('button', { name: '核实并重试' });
  const intent = JSON.parse(
    localStorage.getItem(
      Object.keys(localStorage).find(key => key.startsWith('dontskb:model-profiles-intent:v1:test:'))!,
    )!,
  );
  expect(intent.body.operationId).toBe(selectDefault.mock.calls[0]![0].operationId);
});
it('exposes each remaining directory intent after the previous one resolves', async () => {
  const key = 'dontskb:model-profiles-intent:v1:test';
  const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  for (const operationId of ids)
    localStorage.setItem(
      `${key}:${operationId}`,
      JSON.stringify({
        kind: 'default',
        body: {
          operationId,
          catalogRevision: 5,
          selection: {
            source: 'personal',
            profileId: 'b',
            expectedModelVersion: 'version-b',
            expectedRevision: 1,
            catalogRevision: 5,
          },
        },
      }),
    );
  const selectDefault = vi.fn().mockResolvedValue({ source: 'personal', profileId: 'b' });
  setup({ selectDefault });
  fireEvent.click(await screen.findByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('button', { name: '核实并重试' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(2));
  expect(selectDefault.mock.calls.map(call => call[0].operationId).sort()).toEqual(ids);
});
it('shows an intent recorded by another instance while a new directory operation is in flight', async () => {
  let finish!: (value: { source: 'personal'; profileId: string }) => void;
  const selectDefault = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce({ source: 'personal', profileId: 'b' });
  setup({ selectDefault });
  fireEvent.click(await screen.findByRole('button', { name: '设为默认' }));
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(1));
  const operationId = '33333333-3333-4333-8333-333333333333';
  localStorage.setItem(
    `dontskb:model-profiles-intent:v1:test:${operationId}`,
    JSON.stringify({ kind: 'default', body: { ...selectDefault.mock.calls[0]![0], operationId } }),
  );
  finish({ source: 'personal', profileId: 'b' });
  const retry = await screen.findByRole('button', { name: '核实并重试' });
  fireEvent.click(retry);
  await waitFor(() => expect(selectDefault).toHaveBeenCalledTimes(2));
  expect(selectDefault.mock.calls[1]![0].operationId).toBe(operationId);
});

it('replays the original recovered create operation under React StrictMode', async () => {
  const operationId = '44444444-4444-4444-8444-444444444444';
  localStorage.setItem(
    `dontskb:model-profile-save:v1:strict:${operationId}`,
    JSON.stringify({
      profile: null,
      requiresKey: true,
      body: {
        operationId,
        baseRevision: 0,
        name: '恢复 B',
        baseUrl: 'https://b.test/v1',
        modelName: 'b',
        enabled: true,
      },
    }),
  );
  const create = vi.fn().mockResolvedValue(b);
  const api = {
    list: vi.fn(),
    create,
    update: vi.fn(),
    selectDefault: vi.fn(),
    archive: vi.fn(),
  } as unknown as ModelProfilesApi;
  render(
    <StrictMode>
      <ModelProfileEditor api={api} profile={null} scope="strict" onClose={() => {}} onSaved={() => {}} />
    </StrictMode>,
  );
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-key' } });
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(create).toHaveBeenCalled());
  expect(create.mock.calls[0]![0].operationId).toBe(operationId);
});
it('reloads a conflicting profile only after an explicit successful read', async () => {
  const latest = { ...b, revision: 2, name: '远端配置', modelName: 'remote-model' };
  const list = vi
    .fn()
    .mockResolvedValueOnce(catalog)
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ ...catalog, items: [a, latest] });
  const update = vi
    .fn()
    .mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'conflict'))
    .mockResolvedValue(latest);
  setup({ list, update });
  fireEvent.click(
    within((await screen.findByText('模型B')).closest('div.border-b') as HTMLElement).getByRole('button', {
      name: '编辑',
    }),
  );
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '本地草稿' } });
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'local-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText(/输入已保留/);
  fireEvent.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await screen.findByText(/读取失败/);
  expect(screen.getByLabelText('名称')).toHaveValue('本地草稿');
  expect(screen.getByLabelText('API Key')).toHaveValue('local-secret');
  fireEvent.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await waitFor(() => expect(screen.getByLabelText('名称')).toHaveValue('远端配置'));
  expect(screen.getByLabelText('API Key')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '重新编辑' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith('b', expect.objectContaining({ baseRevision: 2, apiKey: null })),
  );
});

it('keeps an unset default empty and asks for a confirmed personal model', async () => {
  const { api } = setup({
    list: vi.fn().mockResolvedValue({ ...catalog, defaultSource: null, defaultProfileId: null }),
  });
  expect(await screen.findByText('选择默认模型')).toBeVisible();
  expect(screen.queryByText('系统默认')).not.toBeInTheDocument();
  expect(api.selectDefault).not.toHaveBeenCalled();
});

it('renders empty-state CTA and handles malformed baseUrl safely without crashing', async () => {
  const emptyView = setup({
    list: vi.fn().mockResolvedValue({ ...catalog, items: [], defaultSource: null, defaultProfileId: null }),
  });
  expect(await screen.findByText('还没有保存的模型')).toBeVisible();
  expect(screen.getByRole('button', { name: '添加模型' })).toBeVisible();
  emptyView.unmount();

  setup({
    list: vi.fn().mockResolvedValue({
      ...catalog,
      items: [{ ...a, baseUrl: 'not-a-valid-url' }],
    }),
  });
  expect(await screen.findByText(/not-a-valid-url/)).toBeVisible();
});

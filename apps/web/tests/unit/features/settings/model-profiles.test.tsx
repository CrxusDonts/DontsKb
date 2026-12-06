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
  providerId: 'p',
  modelName: 'model-a',
  enabled: true,
  archived: false,
  reasoningSummary: false,
  options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
  supportedEfforts: [],
};
const b: Profile = {
  ...a,
  id: 'b',
  configurationVersionId: 'version-b',
  name: '模型B',
  providerId: 'p',
  modelName: 'model-b',
};
const provider = {
  id: 'p',
  name: '服务商',
  apiStyle: 'responses' as const,
  baseUrl: 'https://a.test/v1',
  hasApiKey: true,
  revision: 1,
  useProxy: false,
  archived: false,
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
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [provider] }),
    createProvider: vi.fn(),
    updateProvider: vi.fn(),
    archiveProvider: vi.fn(),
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
  const saved = await screen.findByRole('group', { name: '服务商 · https://a.test/v1' });
  expect(within(saved).getByText('模型A')).toBeVisible();
  expect(screen.getByText('模型B')).toBeVisible();
  expect(screen.queryByRole('switch', { name: '启用个人模型' })).not.toBeInTheDocument();
  const row = screen.getByText('模型B').closest('[data-settings-row]')!;
  fireEvent.click(within(row as HTMLElement).getByRole('button', { name: '编辑' }));
  expect(screen.getByRole('form', { name: '编辑模型' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'updated-b' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ baseRevision: 1, modelName: 'updated-b', providerId: 'p' }),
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
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'new-model' } });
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
    within(screen.getByText('模型B').closest('[data-settings-row]') as HTMLElement).getByRole('button', {
      name: '编辑',
    }),
  );
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: '保留输入' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('输入已保留');
  expect(screen.getByLabelText('模型标识')).toHaveValue('保留输入');
  expect(screen.queryByText(/连接正常/)).not.toBeInTheDocument();
});
it('requires a replacement when archiving the default and submits it atomically', async () => {
  const { api } = setup();
  const saved = await screen.findByRole('group', { name: '服务商 · https://a.test/v1' });
  fireEvent.click(
    within(within(saved).getByText('模型A').closest('[data-settings-row]') as HTMLElement).getByRole('button', {
      name: '移除',
    }),
  );
  expect(screen.getByRole('button', { name: '确认移除' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('选择替代默认模型'));
  fireEvent.click(await screen.findByRole('option', { name: '模型B · model-b · 服务商' }));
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
it('restarts pagination when the catalog changes', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ ...catalog, items: [a], nextCursor: 'cursor' })
    .mockResolvedValue({ ...catalog, revision: 6, items: [b] });
  const listProviders = vi
    .fn()
    .mockResolvedValueOnce({ revision: 5, items: [provider] })
    .mockResolvedValue({ revision: 6, items: [provider] });
  setup({ list, listProviders });
  expect(await screen.findByText('模型B')).toBeVisible();
  expect(screen.queryByText('模型A')).not.toBeInTheDocument();
  expect(list).toHaveBeenLastCalledWith(undefined, undefined);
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
  const row = screen.getByText('模型B').closest('[data-settings-row]') as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: '暂停新任务' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ enabled: false, baseRevision: 1, providerId: 'p', modelName: 'model-b' }),
    ),
  );
  expect(api.selectDefault).not.toHaveBeenCalled();
});
it('declares image capability and supported reasoning choices via preset/effort chips and default effort select', async () => {
  const { api } = setup();
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '模型C' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'model-c' } });
  fireEvent.click(screen.getByText('高级设置'));
  expect(screen.getByText('未自动识别（未知模型），可一键启用预设')).toBeVisible();
  const chipsGroup = screen.getByRole('group', { name: '自定义思考强度档位' });
  fireEvent.click(within(chipsGroup).getByRole('button', { name: '低' }));
  fireEvent.click(within(chipsGroup).getByRole('button', { name: '高' }));
  fireEvent.click(screen.getByLabelText('默认思考强度'));
  fireEvent.click(await screen.findByRole('option', { name: '高（high）' }));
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
    within(screen.getByText('模型B').closest('[data-settings-row]') as HTMLElement).getByRole('button', {
      name: '设为默认',
    }),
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
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'restore-model' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText(/保存结果尚未确认/);
  const original = create.mock.calls[0]![0];
  expect(JSON.stringify(localStorage)).not.toContain('secret-recovery');
  first.unmount();
  setup({ create });
  await screen.findByRole('button', { name: '恢复未确认保存' });
  expect(screen.getAllByRole('button', { name: '编辑' })[0]).toBeEnabled();
  fireEvent.click(await screen.findByRole('button', { name: '恢复未确认保存' }));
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
    <ModelProfileEditor
      api={api}
      providers={[provider]}
      profile={null}
      scope="editors"
      onClose={() => {}}
      onSaved={() => {}}
    />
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
    fireEvent.change(within(form).getByLabelText('模型标识'), { target: { value: 'model' } });
  }
  fireEvent.click(within(forms[0]!).getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ maxOutputTokens: null }));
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
        requiresKey: false,
        body: {
          operationId,
          baseRevision: 0,
          name,
          providerId: 'p',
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
      requiresKey: false,
      body: {
        operationId,
        baseRevision: 0,
        name: '恢复 B',
        providerId: 'p',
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
      <ModelProfileEditor
        api={api}
        providers={[provider]}
        profile={null}
        scope="strict"
        onClose={() => {}}
        onSaved={() => {}}
      />
    </StrictMode>,
  );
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
    within((await screen.findByText('模型B')).closest('[data-settings-row]') as HTMLElement).getByRole('button', {
      name: '编辑',
    }),
  );
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '本地草稿' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText(/输入已保留/);
  fireEvent.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await screen.findByText(/读取失败/);
  expect(screen.getByLabelText('名称')).toHaveValue('本地草稿');
  fireEvent.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await waitFor(() => expect(screen.getByLabelText('名称')).toHaveValue('远端配置'));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '重新编辑' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith('b', expect.objectContaining({ baseRevision: 2, providerId: 'p' })),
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
    list: vi.fn().mockResolvedValue(catalog),
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [{ ...provider, baseUrl: 'not-a-valid-url' }] }),
  });
  expect(await screen.findByText(/not-a-valid-url/)).toBeVisible();
});

it('shows providers separately from their models', async () => {
  setup({
    listProviders: vi.fn().mockResolvedValue({
      revision: 5,
      items: [
        {
          id: 'p',
          name: 'Google',
          apiStyle: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com',
          hasApiKey: true,
          revision: 1,
          useProxy: false,
          archived: false,
        },
      ],
    }),
  } as Partial<ModelProfilesApi>);
  expect(
    await screen.findByRole('group', { name: 'Google · https://generativelanguage.googleapis.com' }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: '添加服务商' })).toBeVisible();
});

it('creates a Gemini provider using its native endpoint and explicit proxy choice', async () => {
  const createProvider = vi.fn().mockResolvedValue(provider);
  setup({ createProvider });
  fireEvent.click(await screen.findByRole('button', { name: '添加服务商' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'Google' } });
  fireEvent.click(screen.getByRole('combobox', { name: '响应协议' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Gemini' }));
  expect(screen.getByLabelText('API 基础地址')).toHaveValue('https://generativelanguage.googleapis.com');
  expect(screen.getByText(/模型密钥和对话内容会发送给自托管代理/)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: '使用出站代理' }));
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '保存服务商' }));
  await waitFor(() =>
    expect(createProvider).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Google', apiStyle: 'gemini', useProxy: true, apiKey: 'synthetic-secret' }),
    ),
  );
  expect(JSON.stringify(localStorage)).not.toContain('synthetic-secret');
});

it('shows outbound proxy switch for official api.openai.com Responses provider and hides it for OpenAI-compatible hosts', async () => {
  const createProvider = vi.fn().mockResolvedValue(provider);
  setup({ createProvider });
  fireEvent.click(await screen.findByRole('button', { name: '添加服务商' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'OpenAI Official' } });

  // OpenAI-compatible third-party host does not expose the outbound proxy toggle.
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://openrouter.ai/api/v1' } });
  expect(screen.queryByRole('switch', { name: '使用出站代理' })).not.toBeInTheDocument();

  // Official api.openai.com unlocks the toggle.
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://api.openai.com/v1' } });
  const proxySwitch = screen.getByRole('switch', { name: '使用出站代理' });
  expect(proxySwitch).toBeVisible();
  fireEvent.click(proxySwitch);

  // Switching away from api.openai.com hides and resets useProxy so stale state cannot leak.
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://api.deepseek.com/v1' } });
  expect(screen.queryByRole('switch', { name: '使用出站代理' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://api.openai.com/v1' } });
  const reappearedSwitch = screen.getByRole('switch', { name: '使用出站代理' });
  expect(reappearedSwitch).not.toBeChecked();
  fireEvent.click(reappearedSwitch);

  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-synthetic' } });
  fireEvent.click(screen.getByRole('button', { name: '保存服务商' }));
  await waitFor(() =>
    expect(createProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'OpenAI Official',
        apiStyle: 'responses',
        baseUrl: 'https://api.openai.com/v1',
        useProxy: true,
        apiKey: 'sk-synthetic',
      }),
    ),
  );
});

it('restores an unconfirmed provider save without storing its key', async () => {
  const createProvider = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(provider);
  const first = setup({ createProvider });
  fireEvent.click(await screen.findByRole('button', { name: '添加服务商' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'New' } });
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://example.test/v1' } });
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '保存服务商' }));
  await screen.findByText(/保存未确认/);
  const original = createProvider.mock.calls[0]![0];
  expect(JSON.stringify(localStorage)).not.toContain('synthetic-secret');
  first.unmount();
  setup({ createProvider });
  fireEvent.click(await screen.findByRole('button', { name: '恢复服务商保存' }));
  expect(screen.getByRole('button', { name: '核实并重试' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(createProvider).toHaveBeenCalledTimes(2));
  expect(createProvider.mock.calls[1]![0]).toEqual(original);
});

it('requires a new key after changing a provider endpoint', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: '编辑服务商 服务商' }));
  expect(screen.getByLabelText('API Key')).not.toBeRequired();
  expect(screen.queryByRole('switch', { name: '使用出站代理' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('API 基础地址'), { target: { value: 'https://different.test/v1' } });
  expect(screen.getByLabelText('API Key')).toBeRequired();
});

it('disables reasoning controls on non-reasoning Gemini models and unlocks preset chips + reasoning summary on Gemini thinking models', async () => {
  const create = vi.fn().mockResolvedValue(a);
  const first = setup({
    create,
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [{ ...provider, apiStyle: 'gemini' }] }),
  });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'Gemini 2.0' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'gemini-2.0-flash' } });
  fireEvent.click(screen.getByText('高级设置'));
  expect(screen.getAllByText('当前模型不支持思考强度配置').length).toBeGreaterThan(0);
  expect(screen.getByRole('switch', { name: '显示推理摘要' })).toBeDisabled();
  expect(screen.getByLabelText('默认思考强度')).toBeDisabled();
  expect(screen.getByLabelText('图片输入能力')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'p',
        reasoningSummary: false,
        reasoningEffort: null,
        supportedEfforts: [],
      }),
    ),
  );

  // Now test a Gemini thinking model (gemini-4-neon): auto-inferred efforts + reasoning summary defaults to true + default effort unlocked!
  first.unmount();
  const createThinking = vi.fn().mockResolvedValue(a);
  const second = setup({
    create: createThinking,
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [{ ...provider, apiStyle: 'gemini' }] }),
  });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'Gemini 4 Neon' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'gemini-4-neon' } });
  fireEvent.click(screen.getByText('高级设置'));
  expect(screen.getByText('自动识别：低 / 中 / 高')).toBeVisible();
  const summarySwitch = screen.getByRole('switch', { name: '显示推理摘要' });
  expect(summarySwitch).toBeEnabled();
  expect(summarySwitch).toBeChecked();
  // `无 / 低 / 中 / 高` is not offered on Gemini THINKING_LEVEL models
  const presets = screen.getByRole('group', { name: '思考强度预设' });
  expect(within(presets).getByRole('button', { name: '恢复自动' })).toBeVisible();
  expect(within(presets).getByRole('button', { name: '低 / 中 / 高' })).toBeVisible();
  expect(within(presets).queryByRole('button', { name: '无 / 低 / 中 / 高' })).not.toBeInTheDocument();

  // Keep supportedEfforts auto ([]) and default reasoningSummary=true while selecting default effort "高"
  fireEvent.click(screen.getByLabelText('默认思考强度'));
  fireEvent.click(await screen.findByRole('option', { name: '高（high）' }));
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(createThinking).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'p',
        modelName: 'gemini-4-neon',
        reasoningSummary: true,
        reasoningEffort: 'high',
        supportedEfforts: [],
      }),
    ),
  );

  // Verify quick pause/resume toggle preserves Gemini reasoningSummary, reasoningEffort, and supportedEfforts.
  second.unmount();
  const geminiProfile: Profile = {
    ...b,
    id: 'gem-1',
    name: 'Gemini 4 Neon',
    modelName: 'gemini-4-neon',
    reasoningSummary: true,
    options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180, reasoningEffort: 'high' },
    supportedEfforts: ['low', 'medium', 'high'],
  };
  const updateGemini = vi.fn().mockResolvedValue({ ...geminiProfile, enabled: false });
  const third = setup({
    list: vi.fn().mockResolvedValue({ ...catalog, items: [geminiProfile] }),
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [{ ...provider, apiStyle: 'gemini' }] }),
    update: updateGemini,
  });
  const gemRow = (await screen.findByText('Gemini 4 Neon')).closest('[data-settings-row]') as HTMLElement;
  fireEvent.click(within(gemRow).getByRole('button', { name: '暂停新任务' }));
  await waitFor(() =>
    expect(updateGemini).toHaveBeenCalledWith(
      'gem-1',
      expect.objectContaining({
        enabled: false,
        reasoningSummary: true,
        reasoningEffort: 'high',
        supportedEfforts: ['low', 'medium', 'high'],
      }),
    ),
  );

  // Verify user can still explicitly turn reasoningSummary OFF when creating a new Gemini thinking profile.
  third.unmount();
  const createThinkingOff = vi.fn().mockResolvedValue(a);
  setup({
    create: createThinkingOff,
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [{ ...provider, apiStyle: 'gemini' }] }),
  });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'Gemini Off' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'gemini-4-neon' } });
  fireEvent.click(screen.getByText('高级设置'));
  const offSwitch = screen.getByRole('switch', { name: '显示推理摘要' });
  expect(offSwitch).toBeChecked();
  fireEvent.click(offSwitch);
  expect(offSwitch).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(createThinkingOff).toHaveBeenCalledWith(
      expect.objectContaining({
        modelName: 'gemini-4-neon',
        reasoningSummary: false,
      }),
    ),
  );
});

it('groups every model under its provider, including empty providers', async () => {
  const other = { ...provider, id: 'q', name: '第二服务商', baseUrl: 'https://b.test/v1' };
  const empty = { ...provider, id: 'r', name: '空服务商', baseUrl: 'https://c.test/v1' };
  setup({
    list: vi.fn().mockResolvedValue({ ...catalog, items: [a, { ...b, providerId: 'q' }] }),
    listProviders: vi.fn().mockResolvedValue({ revision: 5, items: [provider, other, empty] }),
  });
  const first = await screen.findByRole('group', { name: '服务商 · https://a.test/v1' });
  const second = screen.getByRole('group', { name: '第二服务商 · https://b.test/v1' });
  const third = screen.getByRole('group', { name: '空服务商 · https://c.test/v1' });
  expect(within(first).getByText('模型A')).toBeVisible();
  expect(within(first).queryByText('模型B')).not.toBeInTheDocument();
  expect(within(second).getByText('模型B')).toBeVisible();
  expect(within(third).getByText('还没有保存的模型')).toBeVisible();
  fireEvent.click(within(second).getByRole('button', { name: '添加模型' }));
  expect(screen.getByRole('combobox', { name: '服务商' })).toHaveTextContent('第二服务商 · https://b.test/v1');
});

it('archives a provider through the Native confirm dialog instead of window.confirm', async () => {
  const archiveProvider = vi.fn().mockResolvedValue(undefined);
  const windowConfirm = vi.spyOn(window, 'confirm');
  const prevShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const prevClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.removeAttribute('open');
    },
  });
  try {
    setup({
      archiveProvider,
      list: vi.fn().mockResolvedValue({ ...catalog, items: [] }),
    });
    fireEvent.click(await screen.findByRole('button', { name: '移除服务商 服务商' }));
    expect(windowConfirm).not.toHaveBeenCalled();
    const confirmButton = await screen.findByRole('button', { name: '归档服务商' });
    fireEvent.click(confirmButton);
    await waitFor(() =>
      expect(archiveProvider).toHaveBeenCalledWith(
        'p',
        expect.objectContaining({ baseRevision: 1, catalogRevision: 5, replacement: null }),
      ),
    );
  } finally {
    windowConfirm.mockRestore();
    if (prevShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', prevShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (prevClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', prevClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  }
});

it('validates, saves, displays, preserves on toggle, and recovers contextWindowTokens', async () => {
  const create = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({
      ...b,
      id: 'c',
      name: '长窗模型',
      modelName: 'long-ctx',
      options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180, contextWindowTokens: 200000 },
    });
  const first = setup({ create });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '长窗模型' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'long-ctx' } });
  fireEvent.click(screen.getByText('高级设置'));

  const ctxInput = screen.getByLabelText('上下文窗口（tokens）');
  expect(ctxInput).toHaveAttribute('placeholder', '留空自动（按模型推断）');
  expect(screen.getByText(/达到约 75%~80% 或超限时自动压缩上下文/)).toBeVisible();

  // Reject below 8192
  fireEvent.change(ctxInput, { target: { value: '4096' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('上下文窗口需为 8192 到 4000000 之间的整数');
  expect(create).not.toHaveBeenCalled();

  // Reject above 4000000
  fireEvent.change(ctxInput, { target: { value: '4000001' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('上下文窗口需为 8192 到 4000000 之间的整数');
  expect(create).not.toHaveBeenCalled();

  // Reject non-integer
  fireEvent.change(ctxInput, { target: { value: '128000.5' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('上下文窗口需为 8192 到 4000000 之间的整数');
  expect(create).not.toHaveBeenCalled();

  // Reject <= default maxOutputTokens (16384) when maxOutputTokens is blank
  fireEvent.change(ctxInput, { target: { value: '16384' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('上下文窗口必须大于最大输出 token（当前 16384）');
  expect(create).not.toHaveBeenCalled();

  // Reject <= explicit maxOutputTokens
  const maxOutInput = screen.getByLabelText('最大输出 token');
  fireEvent.change(maxOutInput, { target: { value: '32768' } });
  fireEvent.change(ctxInput, { target: { value: '32768' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('上下文窗口必须大于最大输出 token（当前 32768）');
  expect(create).not.toHaveBeenCalled();

  // Valid value -> offline unknown save -> recover preserves contextWindowTokens
  fireEvent.change(maxOutInput, { target: { value: '' } });
  fireEvent.change(ctxInput, { target: { value: '200000' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByText(/保存结果尚未确认/);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ contextWindowTokens: 200000, maxOutputTokens: null }));

  first.unmount();
  const withLongCtx: Profile = {
    ...b,
    options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180, contextWindowTokens: 200000 },
  };
  const update = vi.fn().mockResolvedValue({ ...withLongCtx, enabled: false });
  setup({
    create,
    update,
    list: vi.fn().mockResolvedValue({ ...catalog, items: [a, withLongCtx] }),
  });
  fireEvent.click(await screen.findByRole('button', { name: '恢复未确认保存' }));
  fireEvent.click(screen.getByText('高级设置'));
  expect(screen.getByLabelText('上下文窗口（tokens）')).toHaveValue(200000);
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create.mock.calls[1]![0]).toMatchObject({ contextWindowTokens: 200000 });

  // Badge displayed and pausing preserves contextWindowTokens
  expect(await screen.findByText('上下文 200k')).toBeVisible();
  const row = screen.getByText('模型B').closest('[data-settings-row]') as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: '暂停新任务' }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith('b', expect.objectContaining({ enabled: false, contextWindowTokens: 200000 })),
  );
});

it('allows contextWindowTokens=8192 when maxOutputTokens is smaller and submits null when blank', async () => {
  const create = vi.fn().mockResolvedValue(b);
  const { unmount } = setup({ create });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '小窗模型' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'small-ctx' } });
  fireEvent.click(screen.getByText('高级设置'));
  fireEvent.change(screen.getByLabelText('最大输出 token'), { target: { value: '4096' } });
  fireEvent.change(screen.getByLabelText('上下文窗口（tokens）'), { target: { value: '8192' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ maxOutputTokens: 4096, contextWindowTokens: 8192 })),
  );
  unmount();

  create.mockClear();
  setup({ create });
  fireEvent.click(await screen.findByRole('button', { name: '添加模型' }));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '自动窗模型' } });
  fireEvent.change(screen.getByLabelText('模型标识'), { target: { value: 'auto-ctx' } });
  fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ contextWindowTokens: null })));
});

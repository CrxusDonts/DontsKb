import { BackendApiError } from '@dontskb/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CodeArtifact, CodeArtifactApi } from '../../../../../src/features/personal-agent/code/code-artifact-api';
import { CodeSkillPublisher } from '../../../../../src/features/personal-agent/code/code-skill-publisher';
import { CodeSkillsSettings } from '../../../../../src/features/personal-agent/code/code-skills-settings';

const artifact = {
  artifactId: '00000000-0000-4000-8000-000000000001',
  version: 1,
  title: '绘图',
  entrypoint: 'main.py',
  runtime: 'python',
  files: [],
} as unknown as CodeArtifact;
it.each(['success', 'rejected'] as const)(
  'preserves a newer skill revocation after an old unmounted request is %s',
  async outcome => {
    localStorage.clear();
    let settle!: (value?: unknown) => void;
    let reject!: (reason: unknown) => void;
    const response = new Promise((resolve, fail) => {
      settle = resolve;
      reject = fail;
    });
    const value = {
      id: 'skill',
      name: 'plot',
      description: '绘图',
      artifact: { artifactId: artifact.artifactId, version: 1 },
      entrypoint: 'main.py',
      parameters: '',
      templateId: 'fixed',
      status: 'active',
      revision: 1,
      updatedAt: '2026-11-14T00:00:00Z',
    };
    const api = {
      skills: vi.fn().mockResolvedValue([value]),
      revokeSkill: vi
        .fn()
        .mockReturnValueOnce(response)
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new TypeError('offline')),
    } as unknown as CodeArtifactApi;
    const props = { api, scope: 'owner-origin' };
    async function revoke() {
      fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
      fireEvent.click(screen.getByRole('button', { name: '撤销技能' }));
      fireEvent.click(screen.getByRole('button', { name: '确认撤销技能' }));
    }
    const first = render(<CodeSkillsSettings {...props} />);
    await revoke();
    await waitFor(() => expect(api.revokeSkill).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<CodeSkillsSettings {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: '核实 plot 撤销结果' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '核实 plot 撤销结果' })).not.toBeInTheDocument());
    await revoke();
    await screen.findByText('撤销结果尚未确认，请重试核实原操作。');
    const key = JSON.stringify(['dontskb:code-skill-revoke-intent:v2', props.scope]);
    const newest = localStorage.getItem(key);
    expect(newest).toContain(vi.mocked(api.revokeSkill).mock.calls[2]?.[1]);
    if (outcome === 'success') settle({});
    else reject(new BackendApiError(409, 'operation_conflict', 'stale'));
    await response.catch(() => undefined);
    await waitFor(() => expect(localStorage.getItem(key)).toBe(newest));
  },
);
it('requires an explicit publication and replays the same frozen operation after response loss', async () => {
  localStorage.clear();
  const publishSkill = vi.fn().mockRejectedValue(new Error('response lost'));
  render(
    <CodeSkillPublisher
      artifact={artifact}
      api={{ publishSkill, namedSkill: vi.fn().mockResolvedValue(null) } as unknown as CodeArtifactApi}
      scope="owner-a"
      close={vi.fn()}
    />,
  );
  expect(publishSkill).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: '技能名称' }), { target: { value: 'plot-chart' } });
  fireEvent.change(screen.getByRole('textbox', { name: '用途说明' }), { target: { value: '按输入绘图' } });
  await waitFor(() => expect(screen.getByRole('button', { name: '确认发布技能' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '确认发布技能' }));
  await waitFor(() => expect(publishSkill).toHaveBeenCalledOnce());
  expect(publishSkill.mock.calls[0]?.[0].artifact).toEqual({ artifactId: artifact.artifactId, version: 1 });
  fireEvent.click(await screen.findByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(publishSkill).toHaveBeenCalledTimes(2));
  expect(publishSkill.mock.calls[1]).toEqual(publishSkill.mock.calls[0]);
});
it('shows the bound version and requires explicit revocation before changing the library', async () => {
  const value = {
    id: 'id',
    name: 'plot-chart',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    parameters: '',
    templateId: 'fixed',
    status: 'active',
    revision: 1,
    updatedAt: '2026-11-14T00:00:00Z',
  };
  const skills = vi.fn().mockResolvedValue([value]),
    revokeSkill = vi.fn().mockResolvedValue({ ...value, status: 'revoked', revision: 2 });
  render(<CodeSkillsSettings scope="owner-a" api={{ skills, revokeSkill } as unknown as CodeArtifactApi} />);
  expect(await screen.findByText('plot-chart')).toBeVisible();
  expect(screen.queryByText(/固定版本 v1/)).not.toBeInTheDocument();
  expect(revokeSkill).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '查看 plot-chart 详情' }));
  expect(screen.getByText(/固定版本 v1/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '撤销技能' }));
  fireEvent.click(screen.getByRole('button', { name: '确认撤销技能' }));
  await waitFor(() => expect(revokeSkill).toHaveBeenCalledOnce());
  expect(revokeSkill.mock.calls[0]?.[0]).toMatchObject({ id: 'id', revision: 1 });
});

const existing = { id: 'skill', name: 'plot-chart', status: 'active', revision: 1 };
for (const [status, revision, hint] of [
  ['active', 1, '将更新已有技能'],
  ['revoked', 2, '将重新启用已撤销技能'],
] as const) {
  it(`publishes an existing ${status} skill with the reviewed revision`, async () => {
    localStorage.clear();
    const namedSkill = vi.fn().mockResolvedValue({ ...existing, status, revision });
    const publishSkill = vi.fn().mockResolvedValue({});
    render(
      <CodeSkillPublisher
        artifact={artifact}
        api={{ namedSkill, publishSkill } as unknown as CodeArtifactApi}
        scope="owner-a"
        close={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: '技能名称' }), { target: { value: 'plot-chart' } });
    expect(await screen.findByText(new RegExp(hint))).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '确认发布技能' }));
    await waitFor(() => expect(publishSkill).toHaveBeenCalledOnce());
    expect(publishSkill.mock.calls[0]?.[0]).toMatchObject({ baseRevision: revision, name: 'plot-chart' });
  });
}
it('blocks publication when the current revision could not be checked', async () => {
  localStorage.clear();
  const publishSkill = vi.fn(),
    namedSkill = vi.fn().mockRejectedValue(new Error('offline'));
  render(
    <CodeSkillPublisher
      artifact={artifact}
      api={{ namedSkill, publishSkill } as unknown as CodeArtifactApi}
      scope="owner-a"
      close={vi.fn()}
    />,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('无法核对技能版本');
  expect(screen.getByRole('button', { name: '确认发布技能' })).toBeDisabled();
  expect(publishSkill).not.toHaveBeenCalled();
});
it('requires explicit revision reload after a conflict and preserves the edited description', async () => {
  localStorage.clear();
  const namedSkill = vi.fn().mockResolvedValue(existing);
  const publishSkill = vi
    .fn()
    .mockRejectedValueOnce(new BackendApiError(409, 'operation_conflict', 'conflict'))
    .mockResolvedValue({});
  render(
    <CodeSkillPublisher
      artifact={artifact}
      api={{ namedSkill, publishSkill } as unknown as CodeArtifactApi}
      scope="owner-a"
      close={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: '技能名称' }), { target: { value: 'plot-chart' } });
  fireEvent.change(screen.getByRole('textbox', { name: '用途说明' }), { target: { value: '保留本次输入' } });
  await screen.findByText(/将更新已有技能/);
  fireEvent.click(screen.getByRole('button', { name: '确认发布技能' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('版本已变化');
  expect(screen.getByRole('button', { name: '确认发布技能' })).toBeDisabled();
  const lookups = namedSkill.mock.calls.length;
  namedSkill.mockResolvedValue({ ...existing, revision: 3 });
  fireEvent.click(screen.getByRole('button', { name: '重新核对技能版本' }));
  await waitFor(() => expect(namedSkill.mock.calls.length).toBeGreaterThan(lookups));
  await waitFor(() => expect(screen.getByRole('button', { name: '确认发布技能' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '确认发布技能' }));
  await waitFor(() => expect(publishSkill).toHaveBeenCalledTimes(2));
  expect(publishSkill.mock.calls[1]?.[0]).toMatchObject({ baseRevision: 3, description: '保留本次输入' });
  expect(publishSkill.mock.calls[1]?.[0].operationId).not.toBe(publishSkill.mock.calls[0]?.[0].operationId);
});

it('ignores a late name lookup and freezes the checked revision on an unknown replay', async () => {
  localStorage.clear();
  let late!: (value: unknown) => void;
  const namedSkill = vi.fn((name: string) =>
    name === 'slow-skill'
      ? new Promise(resolve => {
          late = resolve;
        })
      : Promise.resolve({ ...existing, name, revision: 4 }),
  );
  const publishSkill = vi.fn().mockRejectedValue(new Error('lost'));
  render(
    <CodeSkillPublisher
      artifact={artifact}
      api={{ namedSkill, publishSkill } as unknown as CodeArtifactApi}
      scope="owner-a"
      close={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: '技能名称' }), { target: { value: 'slow-skill' } });
  fireEvent.change(screen.getByRole('textbox', { name: '技能名称' }), { target: { value: 'chosen-skill' } });
  await screen.findByText(/将更新已有技能/);
  late({ ...existing, name: 'slow-skill', revision: 9 });
  fireEvent.click(screen.getByRole('button', { name: '确认发布技能' }));
  await waitFor(() => expect(publishSkill).toHaveBeenCalledOnce());
  expect(publishSkill.mock.calls[0]?.[0]).toMatchObject({ name: 'chosen-skill', baseRevision: 4 });
  const calls = namedSkill.mock.calls.length;
  namedSkill.mockResolvedValue({ ...existing, revision: 20 });
  fireEvent.click(await screen.findByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(publishSkill).toHaveBeenCalledTimes(2));
  expect(publishSkill.mock.calls[1]).toEqual(publishSkill.mock.calls[0]);
  expect(namedSkill).toHaveBeenCalledTimes(calls);
});

it('opens the saved code picker from the empty reusable skills state', async () => {
  const api = {
    skills: vi.fn().mockResolvedValue([]),
    list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
  } as unknown as CodeArtifactApi;
  render(<CodeSkillsSettings scope="empty" api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看代码作品' }));
  expect(await screen.findByRole('dialog', { name: '选择代码作品' })).toBeVisible();
});

it('opens the saved source version from skill details', async () => {
  const skill = {
    id: 's',
    name: 'plot',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    status: 'active',
    revision: 1,
  };
  const api = {
    skills: vi.fn().mockResolvedValue([skill]),
    get: vi.fn().mockResolvedValue(artifact),
  } as unknown as CodeArtifactApi;
  render(<CodeSkillsSettings scope="source" api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  fireEvent.click(screen.getByRole('button', { name: '查看来源作品' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith(skill.artifact, expect.any(AbortSignal)));
  expect(await screen.findByRole('dialog', { name: /绘图/ })).toBeVisible();
});

it('retains the original unknown revocation across closing and reopening details', async () => {
  localStorage.clear();
  const skill = {
    id: 's',
    name: 'plot',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    status: 'active',
    revision: 1,
  };
  const revokeSkill = vi.fn().mockRejectedValue(new TypeError('offline'));
  const api = { skills: vi.fn().mockResolvedValue([skill]), revokeSkill } as unknown as CodeArtifactApi;
  const view = render(<CodeSkillsSettings scope="revoke" api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  fireEvent.click(screen.getByRole('button', { name: '撤销技能' }));
  fireEvent.click(screen.getByRole('button', { name: '确认撤销技能' }));
  expect(await screen.findByText(/撤销结果尚未确认/)).toBeVisible();
  view.unmount();
  render(<CodeSkillsSettings scope="revoke" api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  expect(screen.getByRole('alert')).toHaveTextContent('撤销结果尚未确认');
  fireEvent.click(screen.getByRole('button', { name: '核实撤销结果' }));
  await waitFor(() => expect(revokeSkill).toHaveBeenCalledTimes(2));
  expect(revokeSkill.mock.calls[1]).toEqual(revokeSkill.mock.calls[0]);
});
it('shows revocation impact only when revocation is requested', async () => {
  const skill = {
    id: 's',
    name: 'plot',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    status: 'active',
    revision: 1,
  };
  render(
    <CodeSkillsSettings
      scope="impact"
      api={{ skills: vi.fn().mockResolvedValue([skill]) } as unknown as CodeArtifactApi}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  expect(screen.queryByText(/运行沙箱会停止/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '撤销技能' }));
  expect(screen.getByText(/运行沙箱会停止/)).toBeVisible();
});

it('shows an accessible skill list skeleton while the initial request is pending', () => {
  const api = { skills: vi.fn().mockReturnValue(new Promise(() => {})) } as unknown as CodeArtifactApi;
  render(<CodeSkillsSettings api={api} scope="loading" />);
  expect(screen.getByRole('status', { name: '正在读取技能' })).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('button', { name: '查看代码作品' })).not.toBeInTheDocument();
});

it('retains existing skills while refreshing after a revocation', async () => {
  const first = {
    id: 'one',
    name: 'plot',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    status: 'active',
    revision: 1,
  };
  const second = { ...first, id: 'two', name: 'analyze' };
  const api = {
    skills: vi
      .fn()
      .mockResolvedValueOnce([first, second])
      .mockReturnValue(new Promise(() => {})),
    revokeSkill: vi.fn().mockResolvedValue({}),
  } as unknown as CodeArtifactApi;
  render(<CodeSkillsSettings api={api} scope="refresh-list" />);
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  fireEvent.click(screen.getByRole('button', { name: '撤销技能' }));
  fireEvent.click(screen.getByRole('button', { name: '确认撤销技能' }));
  await waitFor(() => expect(api.skills).toHaveBeenCalledTimes(2));
  expect(screen.getByText('analyze')).toBeVisible();
  expect(screen.queryByRole('status', { name: '正在读取技能' })).not.toBeInTheDocument();
});

it('recovers an unknown revocation after remount when the active skill has disappeared', async () => {
  localStorage.clear();
  const skill = {
    id: 'lost',
    name: 'plot',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    status: 'active',
    revision: 1,
  };
  const revokeSkill = vi.fn().mockRejectedValueOnce(new TypeError('response lost')).mockResolvedValue({});
  const skills = vi.fn().mockResolvedValueOnce([skill]).mockResolvedValue([]);
  const api = { skills, revokeSkill } as unknown as CodeArtifactApi;
  const first = render(<CodeSkillsSettings api={api} scope="disappeared" />);
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  fireEvent.click(screen.getByRole('button', { name: '撤销技能' }));
  fireEvent.click(screen.getByRole('button', { name: '确认撤销技能' }));
  await screen.findByText(/撤销结果尚未确认/);
  const original = revokeSkill.mock.calls[0]?.[1];
  first.unmount();
  render(<CodeSkillsSettings api={api} scope="disappeared" />);
  await screen.findByText(/把完成的代码作品保存为技能/);
  fireEvent.click(screen.getByRole('button', { name: '核实 plot 撤销结果' }));
  await waitFor(() => expect(revokeSkill).toHaveBeenCalledTimes(2));
  expect(revokeSkill.mock.calls[1]?.[1]).toBe(original);
  await waitFor(() => expect(screen.queryByRole('button', { name: '核实 plot 撤销结果' })).not.toBeInTheDocument());
});
it('returns to the same skill details when closing its source viewer with Escape', async () => {
  const skill = {
    id: 's',
    name: 'plot',
    description: '绘图',
    artifact: { artifactId: artifact.artifactId, version: 1 },
    entrypoint: 'main.py',
    status: 'active',
    revision: 1,
  };
  const api = {
    skills: vi.fn().mockResolvedValue([skill]),
    get: vi.fn().mockResolvedValue(artifact),
  } as unknown as CodeArtifactApi;
  render(<CodeSkillsSettings scope="source-return" api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看 plot 详情' }));
  fireEvent.click(screen.getByRole('button', { name: '查看来源作品' }));
  await screen.findByRole('dialog', { name: /绘图/ });
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(await screen.findByRole('dialog', { name: 'plot' })).toBeVisible();
  expect(screen.getByRole('button', { name: '查看来源作品' })).toBeVisible();
});

it('ignores obsolete revocation keys without offering to replay them', async () => {
  localStorage.clear();
  const key = JSON.stringify(['dontskb:code-skill-revoke:v1', 'current-owner', 'old-skill', 1]);
  localStorage.setItem(key, 'old-operation');
  const api = { skills: vi.fn().mockResolvedValue([]), revokeSkill: vi.fn() } as unknown as CodeArtifactApi;
  render(<CodeSkillsSettings api={api} scope="current-owner" />);
  await waitFor(() => expect(api.skills).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: /核实.*撤销结果/ })).not.toBeInTheDocument();
  expect(api.revokeSkill).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe('old-operation');
});

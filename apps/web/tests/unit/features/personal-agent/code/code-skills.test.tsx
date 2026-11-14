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
  expect(screen.getByText(/固定版本 v1/)).toBeVisible();
  expect(revokeSkill).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '撤销 plot-chart' }));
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

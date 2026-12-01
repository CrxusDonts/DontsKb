import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentComposer } from '../../../../../src/features/personal-agent/composer/agent-composer';
import type {
  AgentSkillSummary,
  AgentSkillsApi,
} from '../../../../../src/features/personal-agent/skills/agent-skills-api';

const sampleSkills: AgentSkillSummary[] = [
  {
    id: 'builtin:knowledge-synthesis',
    name: 'knowledge-synthesis',
    description: '跨文档综述与严格引文提炼',
    builtin: true,
    enabled: true,
    sourceKind: 'builtin',
    sourceRef: null,
    fileCount: 0,
    files: [],
    revision: 1,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'builtin:data-analysis-chart',
    name: 'data-analysis-chart',
    description: '沙箱数据分析与中文图表美化',
    builtin: true,
    enabled: false,
    sourceKind: 'builtin',
    sourceRef: null,
    fileCount: 1,
    files: [{ path: 'references/chart-style.md', size: 120, sha256: 'a'.repeat(64) }],
    revision: 1,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'user-skill-1',
    name: 'weekly-report',
    description: '周报汇总规范',
    builtin: false,
    enabled: true,
    sourceKind: 'manual',
    sourceRef: null,
    fileCount: 0,
    files: [],
    revision: 1,
    createdAt: '2026-11-20T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
  },
];

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('AgentComposer with Agent Skills', () => {
  it('selects multiple skills with slash, submits skillIds and clears the chips on success', async () => {
    const skillsApi = {
      list: vi.fn(async () => sampleSkills),
    } as unknown as AgentSkillsApi;
    const onSend = vi.fn(async (_opId: string, _goal: string, _options?: unknown) => true as const);

    render(
      <AgentComposer
        scope="skills-composer-test"
        running={false}
        available
        busy={false}
        onSend={onSend}
        skillsApi={skillsApi}
      />,
    );

    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(input, { target: { value: '/' } });
    expect(await screen.findByRole('option', { name: /data-analysis-chart.*本次临时启用/ })).toBeVisible();
    fireEvent.click(screen.getByRole('option', { name: /knowledge-synthesis/ }));
    fireEvent.change(input, { target: { value: '/weekly' } });
    fireEvent.click(await screen.findByRole('option', { name: /weekly-report/ }));

    const chips = screen.getByLabelText('已附加上下文');
    expect(within(chips).getByText('knowledge-synthesis')).toBeVisible();
    expect(within(chips).getByText('weekly-report')).toBeVisible();

    fireEvent.change(input, { target: { value: '请帮我整理本周综述' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0]?.[2]).toMatchObject({
      skillIds: ['builtin:knowledge-synthesis', 'user-skill-1'],
    });
    await waitFor(() => expect(screen.queryByLabelText('已附加上下文')).not.toBeInTheDocument());
  });

  it('reuses the prefetched catalog for slash and isolates the next account', async () => {
    let finish!: (items: AgentSkillSummary[]) => void;
    const list = vi.fn(
      () =>
        new Promise<AgentSkillSummary[]>(resolve => {
          finish = resolve;
        }),
    );
    const component = (owner: string) => (
      <AgentComposer
        scope={owner}
        skillsScope={owner}
        available
        running={false}
        busy={false}
        onSend={vi.fn()}
        skillsApi={{ list } as unknown as AgentSkillsApi}
      />
    );
    const view = render(component('owner-a'));
    expect(list).toHaveBeenCalledTimes(1);
    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(input, { target: { value: '/weekly' } });
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => finish(sampleSkills));
    fireEvent.click(await screen.findByRole('option', { name: /weekly-report/ }));
    fireEvent.change(input, { target: { value: '/weekly' } });
    expect(screen.getByRole('option', { name: /weekly-report/ })).toBeVisible();
    expect(list).toHaveBeenCalledTimes(1);
    view.rerender(component('owner-b'));
    fireEvent.change(input, { target: { value: '/weekly' } });
    expect(screen.queryByRole('option', { name: /weekly-report/ })).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => finish([]));
  });

  it('only offers a direct supplement after the selected skill is removed', async () => {
    const skillsApi = {
      list: vi.fn(async () => sampleSkills),
    } as unknown as AgentSkillsApi;
    const onSend = vi.fn(async (_opId: string, _goal: string, _options?: unknown) => true as const);

    render(
      <AgentComposer
        scope="skills-steer-test"
        running
        available
        busy={false}
        activeTask={{ id: 'task-1', goalRevision: 1 }}
        onSend={onSend}
        skillsApi={skillsApi}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), {
      target: { value: '/weekly' },
    });
    fireEvent.click(await screen.findByRole('option', { name: /weekly-report/ }));

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '生成报告' } });
    expect(screen.queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移除技能 weekly-report' }));
    expect(screen.getByRole('button', { name: '补充到当前任务' })).toBeVisible();
  });
});

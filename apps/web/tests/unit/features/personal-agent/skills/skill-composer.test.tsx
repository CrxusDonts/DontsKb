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
  it('selects skills from the + menu, renders chips, submits skillIds and clears on success', async () => {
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

    const plus = screen.getByRole('button', { name: '添加附件' });
    fireEvent.pointerDown(plus);
    fireEvent.click(plus);

    const skillItem = await screen.findByRole('menuitem', { name: /使用技能/ });
    expect(screen.queryByRole('menuitem', { name: /添加代码作品/ })).not.toBeInTheDocument();
    fireEvent.click(skillItem);

    const dialog = await screen.findByRole('dialog', { name: '选择本次任务使用的技能' });
    expect(await within(dialog).findByText('knowledge-synthesis')).toBeVisible();
    expect(within(dialog).getByText('本次临时启用')).toBeVisible();

    fireEvent.click(within(dialog).getByText('knowledge-synthesis'));
    fireEvent.click(within(dialog).getByText('weekly-report'));
    expect(within(dialog).getByText('已选 2 / 5 个技能')).toBeVisible();

    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }));

    const chips = screen.getByLabelText('已附加上下文');
    expect(within(chips).getByText('knowledge-synthesis')).toBeVisible();
    expect(within(chips).getByText('weekly-report')).toBeVisible();

    fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), {
      target: { value: '请帮我整理本周综述' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0]?.[2]).toMatchObject({
      skillIds: ['builtin:knowledge-synthesis', 'user-skill-1'],
    });
    await waitFor(() => expect(screen.queryByLabelText('已附加上下文')).not.toBeInTheDocument());
  });

  it('shares an in-flight catalog between the toolbar and slash menu and isolates the next account', async () => {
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
    const open = () => fireEvent.click(screen.getByRole('button', { name: '选择技能' }));
    open();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }));
    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(input, { target: { value: '/weekly' } });
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => finish(sampleSkills));
    expect(await screen.findByText('weekly-report')).toBeVisible();
    fireEvent.change(input, { target: { value: '' } });
    open();
    fireEvent.click(await within(screen.getByRole('dialog')).findByText('weekly-report'));
    expect(list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '完成' }));
    view.rerender(component('owner-b'));
    open();
    expect(within(screen.getByRole('dialog')).queryByText('weekly-report')).toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => finish([]));
  });

  it('blocks steering when skills are attached and removes skill chip cleanly', async () => {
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

    const plus = screen.getByRole('button', { name: '添加附件' });
    fireEvent.pointerDown(plus);
    fireEvent.click(plus);
    fireEvent.click(await screen.findByRole('menuitem', { name: /使用技能/ }));

    const dialog = await screen.findByRole('dialog', { name: '选择本次任务使用的技能' });
    fireEvent.click(await within(dialog).findByText('weekly-report'));
    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }));

    fireEvent.click(screen.getByRole('button', { name: '插入引导' }));
    expect(screen.getByText(/引导当前任务不能新增材料/)).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '移除技能 weekly-report' }));
    expect(screen.queryByText(/引导当前任务不能新增材料/)).not.toBeInTheDocument();
  });

  it('opens the skill picker directly from the toolbar quick button and shows selected count', async () => {
    const skillsApi = {
      list: vi.fn(async () => sampleSkills),
    } as unknown as AgentSkillsApi;
    const onSend = vi.fn(async (_opId: string, _goal: string, _options?: unknown) => true as const);

    render(
      <AgentComposer
        scope="skills-quick-btn-test"
        presentation="hero"
        running={false}
        available
        busy={false}
        onSend={onSend}
        skillsApi={skillsApi}
      />,
    );

    const quickButton = screen.getByRole('button', { name: '选择技能' });
    fireEvent.click(quickButton);

    const dialog = await screen.findByRole('dialog', { name: '选择本次任务使用的技能' });
    fireEvent.click(await within(dialog).findByText('knowledge-synthesis'));
    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }));

    expect(quickButton).toHaveTextContent('1/5');
    expect(within(screen.getByLabelText('已附加上下文')).getByText('knowledge-synthesis')).toBeVisible();
  });
});

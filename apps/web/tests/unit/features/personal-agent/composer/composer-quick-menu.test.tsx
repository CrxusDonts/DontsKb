import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentComposer } from '../../../../../src/features/personal-agent/composer/agent-composer';
import {
  detectQuickMenuTrigger,
  scoreSkillMatch,
} from '../../../../../src/features/personal-agent/composer/composer-quick-menu';
import type {
  AgentSkillSummary,
  AgentSkillsApi,
} from '../../../../../src/features/personal-agent/skills/agent-skills-api';

const sampleSkills: AgentSkillSummary[] = [
  {
    id: 'builtin:diagram-design',
    name: 'diagram-design',
    description: '绘制清晰美观的架构图与流程图',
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
    id: 'builtin:knowledge-synthesis',
    name: 'knowledge-synthesis',
    description: '跨文档综述与引文提炼',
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
];

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('composer quick menu trigger & fuzzy match helpers', () => {
  it('detects @ mentions and / skills while ignoring emails and mid-word slashes', () => {
    expect(detectQuickMenuTrigger('@架构', 3, { mention: true, skill: true })).toEqual({
      mode: 'mention',
      start: 0,
      end: 3,
      query: '架构',
    });
    expect(detectQuickMenuTrigger('请参考@设计', 6, { mention: true, skill: true })).toEqual({
      mode: 'mention',
      start: 3,
      end: 6,
      query: '设计',
    });
    expect(detectQuickMenuTrigger('@Release Notes', 14, { mention: true, skill: true })?.query).toBe('Release Notes');
    expect(detectQuickMenuTrigger('@Release\nNotes', 14, { mention: true, skill: true })).toBeNull();
    expect(detectQuickMenuTrigger('user@example.com', 16, { mention: true, skill: true })).toBeNull();

    expect(detectQuickMenuTrigger('/dia', 4, { mention: true, skill: true })).toEqual({
      mode: 'skill',
      start: 0,
      end: 4,
      query: 'dia',
    });
    expect(detectQuickMenuTrigger('请使用 /dia', 8, { mention: true, skill: true })).toEqual({
      mode: 'skill',
      start: 4,
      end: 8,
      query: 'dia',
    });
    expect(detectQuickMenuTrigger('https://example.com', 19, { mention: true, skill: true })).toBeNull();
  });

  it('scores prefix, substring and subsequence skill matches cleanly', () => {
    expect(scoreSkillMatch(sampleSkills[0]!, 'dia')).toBe(100);
    expect(scoreSkillMatch(sampleSkills[0]!, 'design')).toBe(80);
    expect(scoreSkillMatch(sampleSkills[0]!, 'dd')).toBe(60);
    expect(scoreSkillMatch(sampleSkills[0]!, '架构图')).toBe(40);
    expect(scoreSkillMatch(sampleSkills[0]!, 'zzz')).toBe(0);
  });
});

describe('AgentComposer @ and / quick menu interactions', () => {
  it('opens @ mention popover, navigates with keyboard, removes @keyword and mounts page/capture chips', async () => {
    const onSearch = vi.fn(async () => [{ id: 'doc-arch', title: '系统架构笔记', snippet: '分层架构设计' }]);
    const onSearchCaptures = vi.fn(async () => [{ id: 'cap-1', title: '架构灵感卡片', snippet: '碎片摘录' }]);
    const onSend = vi.fn(async (_opId: string, _goal: string, _options?: unknown) => true as const);

    render(
      <AgentComposer
        scope="quick-mention-scope"
        running={false}
        available
        busy={false}
        onSend={onSend}
        onSearch={onSearch}
        onSearchCaptures={onSearchCaptures}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    fireEvent.change(textbox, { target: { value: '请对比 @架构', selectionStart: 7 } });

    const menu = await screen.findByRole('listbox', { name: '引用页面或收集卡片' });
    expect(await within(menu).findByRole('option', { name: /系统架构笔记/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(menu).getByRole('option', { name: /架构灵感卡片/ })).toBeVisible();

    // Move to capture item and mount via Enter (must not send message)
    fireEvent.keyDown(textbox, { key: 'ArrowDown' });
    expect(within(menu).getByRole('option', { name: /架构灵感卡片/ })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(textbox, { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
    expect(textbox).toHaveValue('请对比 ');
    expect(screen.getByRole('button', { name: '移除卡片 架构灵感卡片' })).toBeVisible();
    expect(screen.queryByRole('listbox', { name: '引用页面或收集卡片' })).not.toBeInTheDocument();
  });

  it('opens / skill popover with fuzzy matching, mounts skill and clears /keyword on Enter', async () => {
    const skillsApi = {
      list: vi.fn(async () => sampleSkills),
    } as unknown as AgentSkillsApi;
    const onSend = vi.fn(async (_opId: string, _goal: string, _options?: unknown) => true as const);

    render(
      <AgentComposer
        scope="quick-skill-scope"
        running={false}
        available
        busy={false}
        onSend={onSend}
        skillsApi={skillsApi}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    fireEvent.change(textbox, { target: { value: '/dia', selectionStart: 4 } });

    const menu = await screen.findByRole('listbox', { name: '快捷选择技能' });
    expect(await within(menu).findByRole('option', { name: /diagram-design/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(menu).queryByRole('option', { name: /knowledge-synthesis/ })).not.toBeInTheDocument();

    fireEvent.keyDown(textbox, { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
    expect(textbox).toHaveValue('');
    expect(screen.getByRole('button', { name: '移除技能 diagram-design' })).toBeVisible();

    fireEvent.change(textbox, { target: { value: '画一张微服务架构图', selectionStart: 9 } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledOnce());
    expect(onSend.mock.calls[0]?.[2]).toMatchObject({ skillIds: ['builtin:diagram-design'] });
  });

  it('dismisses quick menu on Escape and stays closed during IME composition', async () => {
    const skillsApi = {
      list: vi.fn(async () => sampleSkills),
    } as unknown as AgentSkillsApi;
    render(
      <AgentComposer
        scope="quick-ime-scope"
        running={false}
        available
        busy={false}
        onSend={vi.fn(async () => true as const)}
        skillsApi={skillsApi}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    fireEvent.compositionStart(textbox);
    fireEvent.change(textbox, { target: { value: '/dia', selectionStart: 4 } });
    expect(screen.queryByRole('listbox', { name: '快捷选择技能' })).not.toBeInTheDocument();

    fireEvent.compositionEnd(textbox);
    const menu = await screen.findByRole('listbox', { name: '快捷选择技能' });
    expect(await within(menu).findByRole('option', { name: /diagram-design/ })).toBeVisible();

    fireEvent.keyDown(textbox, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: '快捷选择技能' })).not.toBeInTheDocument();
  });

  it('triggers skill search after Chinese text, ignores URL slashes, and refetches on query invalidation', async () => {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { agentSkillsQueryKey } = await import('../../../../../src/features/personal-agent/skills/agent-skills-api');
    const { detectQuickMenuTrigger } = await import(
      '../../../../../src/features/personal-agent/composer/composer-quick-menu'
    );
    expect(detectQuickMenuTrigger('帮我/dia', 6, { mention: true, skill: true })).toEqual({
      mode: 'skill',
      start: 2,
      end: 6,
      query: 'dia',
    });
    expect(detectQuickMenuTrigger('https://example.com/dia', 23, { mention: true, skill: true })).toBeNull();

    const list = vi.fn(async () => sampleSkills);
    const skillsApi = { list } as unknown as AgentSkillsApi;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AgentComposer
          scope="quick-query-invalidation"
          running={false}
          available
          busy={false}
          onSend={vi.fn(async () => true as const)}
          skillsApi={skillsApi}
        />
      </QueryClientProvider>,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    fireEvent.change(textbox, { target: { value: '请帮我/dia', selectionStart: 7 } });
    const menu = await screen.findByRole('listbox', { name: '快捷选择技能' });
    expect(await within(menu).findByRole('option', { name: /diagram-design/ })).toBeVisible();
    expect(list).toHaveBeenCalledTimes(1);

    await queryClient.invalidateQueries({ queryKey: agentSkillsQueryKey });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });
});

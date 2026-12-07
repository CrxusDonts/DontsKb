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
    fireEvent.change(textbox, { target: { value: '/diagram-d', selectionStart: 10 } });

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
    fireEvent.change(textbox, { target: { value: '/diagram-d', selectionStart: 10 } });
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

  it('shows /compact in top 命令 section at start of input (even without skillsApi or when skill fetch fails), omits mid-sentence, and inserts /compact with trailing space', async () => {
    const failingSkillsApi = {
      list: vi.fn(async () => {
        throw new Error('skills offline');
      }),
    } as unknown as AgentSkillsApi;
    const completedTask = {
      id: 't-1',
      status: 'completed',
      modelRequests: 1,
      toolCalls: 0,
      activeMillis: 1000,
      createdAt: '2026-12-04T10:00:00Z',
      updatedAt: '2026-12-04T10:01:00Z',
    };
    const onSend = vi.fn(async () => true as const);

    const view = render(
      <AgentComposer
        scope="quick-slash-commands"
        running={false}
        available
        busy={false}
        onSend={onSend}
        skillsApi={failingSkillsApi}
        compactionControl={{
          scopeKey: 'conv-slash',
          tasks: [completedTask as never],
          messages: [],
          hasSnapshot: true,
          compacting: false,
          onCompact: vi.fn(),
        }}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    // Typing `/` at start of input shows `/compact` even when skillsApi rejects!
    fireEvent.change(textbox, { target: { value: '/', selectionStart: 1 } });
    const menu = await screen.findByRole('listbox', { name: '快捷命令与技能' });
    expect(within(menu).getByText('命令')).toBeVisible();
    const compactOption = within(menu).getByRole('option', { name: /\/compact/ });
    expect(compactOption).toBeVisible();
    expect(compactOption).toHaveTextContent('可选：保留重点');
    expect(within(menu).getByText(/Enter \/ Tab 补全命令/)).toBeVisible();
    await waitFor(() => expect(within(menu).getByText('技能列表加载失败')).toBeVisible());
    // `/compact` stays visible despite skill load error
    expect(within(menu).getByRole('option', { name: /\/compact/ })).toBeVisible();

    // Chinese alias matches `/compact`
    fireEvent.change(textbox, { target: { value: '/压缩', selectionStart: 3 } });
    expect(within(menu).getByRole('option', { name: /\/compact/ })).toBeVisible();

    // Selecting `/compact` replaces token with `/compact `, keeps focus, closes menu
    fireEvent.keyDown(textbox, { key: 'Tab' });
    expect(textbox).toHaveValue('/compact ');
    expect(textbox).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();

    // Mid-sentence `/` does NOT show system commands
    const okSkillsApi = { list: vi.fn(async () => sampleSkills) } as unknown as AgentSkillsApi;
    view.rerender(
      <AgentComposer
        scope="quick-slash-mid"
        running={false}
        available
        busy={false}
        onSend={onSend}
        skillsApi={okSkillsApi}
        compactionControl={{
          scopeKey: 'conv-slash-mid',
          tasks: [completedTask as never],
          messages: [],
          hasSnapshot: true,
          compacting: false,
          onCompact: vi.fn(),
        }}
      />,
    );
    const midBox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    fireEvent.change(midBox, { target: { value: '帮我 /', selectionStart: 4 } });
    const midMenu = await screen.findByRole('listbox', { name: '快捷选择技能' });
    expect(within(midMenu).queryByRole('option', { name: /\/compact/ })).not.toBeInTheDocument();
    expect(await within(midMenu).findByRole('option', { name: /diagram-design/ })).toBeVisible();

    // Without skillsApi and on __new__ (disabled), `/` still shows disabled `/compact` with reason
    view.rerender(<AgentComposer scope="quick-slash-new" running={false} available busy={false} onSend={onSend} />);
    const newBox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
    fireEvent.change(newBox, { target: { value: '/com', selectionStart: 4 } });
    const newMenu = await screen.findByRole('listbox', { name: '快捷命令与技能' });
    const disabledOpt = within(newMenu).getByRole('option', { name: /\/compact/ });
    expect(disabledOpt).toBeDisabled();
    expect(disabledOpt).toHaveTextContent('开始对话后可压缩上下文');
  });

  it('supports visual slash commands in quick menu, shows mode badge, and expands prompts on submit', async () => {
    const onSend = vi.fn(async (_opId: string, _goal: string, _options?: unknown) => true as const);

    render(<AgentComposer scope="quick-visual-slash" running={false} available busy={false} onSend={onSend} />);

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;

    // Even on a brand-new conversation (where /compact is disabled), visual commands stay enabled
    fireEvent.change(textbox, { target: { value: '/mind', selectionStart: 5 } });
    const menu = await screen.findByRole('listbox', { name: '快捷命令与技能' });
    const mindmapOption = within(menu).getByRole('option', { name: /\/脑图/ });
    expect(mindmapOption).toBeEnabled();

    // Selecting via Tab inserts `/脑图 ` and shows the quiet mode bar
    fireEvent.keyDown(textbox, { key: 'Tab' });
    expect(textbox).toHaveValue('/脑图 ');
    expect(screen.getByText('思维导图模式 · 直接输入主题，或直接发送整理上一轮回答')).toBeVisible();

    // Submitting with empty argument expands to the follow-up prompt
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0]?.[1]).toBe('请把上面的内容整理成思维导图（dontskb-mindmap），保留核心结构与要点');

    // Submitting with an argument expands with prompt prefix
    fireEvent.change(textbox, { target: { value: '/交互 复利计算器', selectionStart: 9 } });
    expect(screen.getByText('交互微件模式 · Enter 立即发送')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(2));
    expect(onSend.mock.calls[1]?.[1]).toBe(
      '请先参考内置技能 interactive-visual，生成一个紧凑无外链的交互微件（dontskb-widget）来演示：复利计算器',
    );
  });
});

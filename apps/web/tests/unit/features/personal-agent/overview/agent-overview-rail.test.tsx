import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentPage from '../../../../../src/features/personal-agent/agent-page';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import { OVERVIEW_RAIL_COLLAPSED_KEY } from '../../../../../src/features/personal-agent/overview/agent-overview-rail';
import { matchMediaStub } from '../../../../support/match-media';

const { navigate, state, conversationProps } = vi.hoisted(() => ({
  navigate: vi.fn(),
  conversationProps: { current: null as Record<string, any> | null },
  state: {
    origin: 'http://localhost',
    owner: 'owner',
    approvalScope: 'owner-origin',
    approvalMode: 'default' as 'default' | 'bypass',
    workspaceApi: undefined as undefined | ((id: string, signal: AbortSignal) => Promise<unknown>),
    delegatedTaskDetail: undefined as
      | undefined
      | ((taskId: string, childId: string, afterStep?: number, signal?: AbortSignal) => Promise<unknown>),
    cancelDelegatedTask: undefined as undefined | ((taskId: string, childId: string) => Promise<unknown>),
    conversationId: 'conv-wide' as string | null,
    conversation: { id: 'conv-wide', title: '宽屏会话' } as { id: string; title: string } | null,
    snapshot: {
      conversation: { id: 'conv-wide', title: '宽屏会话' },
      messages: [] as Record<string, any>[],
      tasks: [
        {
          id: 'task-1',
          modelRequests: 2,
          toolCalls: 3,
          activeMillis: 15000,
          workspaceOutputs: [
            {
              id: 'out-1',
              relativePath: 'outputs/report.html',
              workspacePath: '/home/user/workspace/outputs/report.html',
              fileName: 'report.html',
              role: 'output',
              contentType: 'text/html',
              size: 512,
              version: 1,
              sha256: 'a'.repeat(64),
              assetId: 'asset-1',
              sourceKind: 'explicit',
            },
          ],
        },
      ] as Record<string, any>[],
    },
    list: { data: [], isPending: false, isError: false, refetch: vi.fn() },
    models: { data: [] },
    busy: false,
    select: vi.fn(),
    create: vi.fn(),
    renameConversation: vi.fn(),
  },
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, useRouter: () => ({ navigate }) }));
vi.mock('../../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: () => state,
}));
vi.mock('../../../../../src/features/personal-agent/conversation/agent-conversation', async importOriginal => {
  const actual =
    await importOriginal<typeof import('../../../../../src/features/personal-agent/conversation/agent-conversation')>();
  return {
    ...actual,
    AgentConversation: (props: Record<string, any>) => {
      conversationProps.current = props;
      return (
        <div data-mock-conversation="" data-wide-column={String(Boolean(props.wideColumn))}>
          <span>共享对话</span>
          {props.recentConversations}
        </div>
      );
    },
  };
});
vi.mock('../../../../../src/features/workspace/workspace-shell', () => ({
  WorkspaceShell: ({ editor, sidebarContext, pageTopBar }: any) => (
    <>
      {sidebarContext}
      {pageTopBar}
      {editor}
    </>
  ),
}));

function setViewport(width: 'wide' | 'split' | 'mobile') {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => {
      if (width === 'wide') return true;
      if (width === 'split') return query !== '(min-width: 1280px)';
      return false;
    }),
  });
}

describe('Adaptive Docked Right Overview Rail & Wide Column', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.removeItem(OVERVIEW_RAIL_COLLAPSED_KEY);
    setViewport('wide');
    conversationProps.current = null;
    state.conversationId = 'conv-wide';
    state.conversation = { id: 'conv-wide', title: '宽屏会话' };
    state.workspaceApi = undefined;
    state.delegatedTaskDetail = undefined;
    state.snapshot.messages = [];
    state.snapshot.tasks = [
      {
        id: 'task-1',
        modelRequests: 2,
        toolCalls: 3,
        activeMillis: 15000,
        workspaceOutputs: [
          {
            id: 'out-1',
            relativePath: 'outputs/report.html',
            workspacePath: '/home/user/workspace/outputs/report.html',
            fileName: 'report.html',
            role: 'output',
            contentType: 'text/html',
            size: 512,
            version: 1,
            sha256: 'a'.repeat(64),
            assetId: 'asset-1',
            sourceKind: 'explicit',
          },
        ],
      },
    ];
  });

  it('auto-docks a compact h-fit floating overview card (272px) on >=1280px without duplicating the top-right trigger and preserves wide max-w-[960px] main column', async () => {
    const workspaceApi = vi.fn();
    const readDetail = vi.fn();
    state.workspaceApi = workspaceApi;
    state.delegatedTaskDetail = readDetail;

    const { container } = render(<AgentPage c="conv-wide" />);
    await screen.findByText('共享对话');

    const railAside = screen.getByRole('complementary', { name: '概览' });
    expect(railAside).toHaveStyle({ width: '272px' });
    const railCard = container.querySelector('[data-agent-overview-rail]');
    expect(railCard).toBeVisible();
    expect(railCard).toHaveClass('h-fit');
    expect(within(railAside).getByText('1 项产物')).toBeVisible();
    expect(workspaceApi).not.toHaveBeenCalled();
    expect(readDetail).not.toHaveBeenCalled();

    // No duplicate top-right 概览 trigger while the floating card is visible
    expect(screen.queryByRole('button', { name: '概览' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '收起概览' })).toBeVisible();
    expect(screen.queryByRole('dialog', { name: '概览' })).not.toBeInTheDocument();

    // Main column stays wide at max-w-[960px] while only the floating card is open
    const mainColumn = container.querySelector('[data-agent-main-column]');
    expect(mainColumn).toHaveClass('max-w-[960px]');
    expect(mainColumn).not.toHaveClass('max-w-3xl');
    expect(conversationProps.current?.wideColumn).toBe(true);
  });

  it('collapses from floating card button, restores top-right 概览 toggle, and persists preference in localStorage', () => {
    const { container, unmount } = render(<AgentPage c="conv-wide" />);

    const mainColumn = container.querySelector('[data-agent-main-column]')!;
    expect(mainColumn).toHaveClass('max-w-[960px]');

    // Reserve the final width immediately. Only the rail moves while the conversation stays readable.
    fireEvent.click(screen.getByRole('button', { name: '收起概览' }));
    expect(screen.queryByRole('complementary', { name: '概览' })).not.toBeInTheDocument();
    const closed = container.querySelector('aside[data-overview-docked="false"]');
    expect(closed).toHaveStyle({ width: '0px' });
    expect(closed).toHaveAttribute('inert');
    expect(closed?.firstElementChild).toHaveClass('invisible', 'motion-safe:transition-[translate,visibility]');
    expect(mainColumn.className).not.toContain('transition-[max-width]');
    expect(window.localStorage.getItem(OVERVIEW_RAIL_COLLAPSED_KEY)).toBe('true');

    const trigger = screen.getByRole('button', { name: '概览' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('title', '展开概览');
    expect(screen.queryByRole('dialog', { name: '概览' })).not.toBeInTheDocument();
    expect(mainColumn).toHaveClass('max-w-[960px]');
    expect(conversationProps.current?.wideColumn).toBe(true);

    // Remount honors persisted collapsed preference
    unmount();
    const remounted = render(<AgentPage c="conv-wide" />);
    expect(screen.queryByRole('complementary', { name: '概览' })).not.toBeInTheDocument();
    expect(remounted.container.querySelector('aside[data-overview-docked="false"]')).toHaveStyle({ width: '0px' });
    expect(remounted.container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');

    // Expand via top-right 概览 button -> floating card slides back open and header toggle hides
    const trigger2 = screen.getByRole('button', { name: '概览' });
    fireEvent.click(trigger2);
    expect(screen.getByRole('complementary', { name: '概览' })).toHaveStyle({ width: '272px' });
    expect(screen.queryByRole('button', { name: '概览' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(OVERVIEW_RAIL_COLLAPSED_KEY)).toBe('false');
    expect(remounted.container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');
  });

  it('hides floating overview card on <1280px viewport, blank home, and empty new conversation, using max-w-[960px] when no workspace is open', async () => {
    // 1. Narrow desktop (<1280px)
    setViewport('split');
    const narrowView = render(<AgentPage c="conv-wide" />);
    expect(narrowView.container.querySelector('[data-agent-overview-rail]')).toBeNull();
    expect(narrowView.container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');
    const narrowTrigger = screen.getByRole('button', { name: '概览' });
    expect(narrowTrigger).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(narrowTrigger);
    expect(await screen.findByRole('dialog', { name: '概览' })).toBeVisible();
    narrowView.unmount();

    // 2. Wide viewport + blank home
    setViewport('wide');
    state.conversationId = null;
    state.conversation = null;
    state.snapshot.tasks = [];
    state.snapshot.messages = [];
    const homeView = render(<AgentPage />);
    expect(homeView.container.querySelector('[data-agent-overview-rail]')).toBeNull();
    expect(homeView.container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');
    homeView.unmount();

    // 3. Wide viewport + empty new conversation
    const emptyNewView = render(<AgentPage view="new" />);
    expect(emptyNewView.container.querySelector('[data-agent-overview-rail]')).toBeNull();
    expect(emptyNewView.container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');
    const emptyTrigger = screen.getByRole('button', { name: '概览' });
    expect(emptyTrigger).toHaveAttribute('aria-haspopup', 'dialog');
    emptyNewView.unmount();
  });

  it('seamlessly hands off from floating overview card to WorkspacePane (never two sidebars at once) and restores card on close', async () => {
    const { container } = render(<AgentPage c="conv-wide" />);
    const rail = screen.getByRole('complementary', { name: '概览' });
    expect(container.querySelector('[data-agent-overview-rail]')).toBeVisible();
    expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();

    // Click 产物与文件 inside floating card -> opens WorkspacePane, immediately unmounts floating card
    fireEvent.click(within(rail).getByRole('button', { name: /产物与文件/ }));
    expect(screen.getByRole('region', { name: '产物预览' })).toBeVisible();
    expect(container.querySelector('[data-agent-overview-rail]')).toBeNull();
    expect(screen.queryByRole('complementary', { name: '概览' })).not.toBeInTheDocument();

    // Main column tightens to max-w-3xl while WorkspacePane is open
    expect(container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-3xl');
    expect(conversationProps.current?.wideColumn).toBe(false);

    // While WorkspacePane is open, top-right 概览 falls back to Popover mode
    const triggerWhileWsOpen = screen.getByRole('button', { name: '概览' });
    expect(triggerWhileWsOpen).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(triggerWhileWsOpen);
    const popover = await screen.findByRole('dialog', { name: '概览' });
    expect(within(popover).getByRole('button', { name: '收起工作区' })).toBeVisible();

    // Closing WorkspacePane restores floating overview card and wide main column cleanly
    fireEvent.click(within(popover).getByRole('button', { name: '收起工作区' }));
    expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();
    expect(container.querySelector('[data-agent-overview-rail]')).toBeVisible();
    expect(container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');
    expect(screen.queryByRole('button', { name: '概览' })).not.toBeInTheDocument();
  });

  it('tightens main column from max-w-[960px] to max-w-3xl when WorkspacePane opens on <1280px split viewport', async () => {
    setViewport('split');
    const { container } = render(<AgentPage c="conv-wide" />);
    expect(container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-[960px]');
    expect(conversationProps.current?.wideColumn).toBe(true);

    await act(async () => {
      conversationProps.current?.onOpenWorkspaceFiles?.('task-1');
    });
    expect(screen.getByRole('region', { name: '文件与终端' })).toBeVisible();
    expect(container.querySelector('[data-agent-main-column]')).toHaveClass('max-w-3xl');
    expect(conversationProps.current?.wideColumn).toBe(false);
  });
});

describe('AgentConversation adaptive column width vs layout="panel"', () => {
  it('widens ConversationContent to max-w-[960px] only for layout="page" with wideColumn=true and keeps layout="panel" at max-w-3xl', async () => {
    // Use the real AgentConversation module directly via vi.importActual
    const actual = await vi.importActual<
      typeof import('../../../../../src/features/personal-agent/conversation/agent-conversation')
    >('../../../../../src/features/personal-agent/conversation/agent-conversation');
    const RealAgentConversation = actual.AgentConversation;
    expect(RealAgentConversation).not.toBe(AgentConversation);

    const mockAgent = {
      origin: 'http://localhost',
      owner: null,
      approvalScope: 'owner-origin',
      approvalMode: 'default',
      conversationId: null,
      snapshot: null,
      list: { data: [], isPending: false, isError: false, refetch: vi.fn() },
      models: { data: [], isPending: false, refetch: vi.fn() },
      busy: false,
      connected: true,
      error: null,
      select: vi.fn(),
      create: vi.fn(),
      retry: vi.fn(),
      proposalApi: {},
      pendingEdit: () => null,
      pendingQueueAction: () => null,
    } as any;

    const widePage = render(<RealAgentConversation layout="page" wideColumn={true} agent={mockAgent} />);
    const wideContent = widePage.container.querySelector('[data-slot="conversation-content"]');
    expect(wideContent).toHaveClass('max-w-[960px]');
    expect(wideContent).not.toHaveClass('max-w-3xl');
    widePage.unmount();

    const narrowPage = render(<RealAgentConversation layout="page" wideColumn={false} agent={mockAgent} />);
    const narrowContent = narrowPage.container.querySelector('[data-slot="conversation-content"]');
    expect(narrowContent).toHaveClass('max-w-3xl');
    expect(narrowContent).not.toHaveClass('max-w-[960px]');
    narrowPage.unmount();

    // Companion drawer layout="panel" MUST stay max-w-3xl unchanged
    const panelView = render(<RealAgentConversation layout="panel" wideColumn={true} agent={mockAgent} />);
    const panelContent = panelView.container.querySelector('[data-slot="conversation-content"]');
    expect(panelContent).toHaveClass('max-w-3xl');
    expect(panelContent).not.toHaveClass('max-w-[960px]');
    panelView.unmount();
  });
});

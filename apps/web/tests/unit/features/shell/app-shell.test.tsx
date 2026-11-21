import { act, cleanup, createEvent, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppShell } from '../../../../src/features/shell/app-shell';
import { type ShellLayout, useShellLayout } from '../../../../src/features/shell/shell-layout-state';
import { TopBar } from '../../../../src/features/shell/top-bar';
import { type ShellShortcutHandlers, useShellShortcuts } from '../../../../src/features/shell/use-shell-shortcuts';

const initial: ShellLayout = { sidebarCollapsed: false, rightPanel: null, mobileDrawerOpen: false };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function viewport(width: number) {
  let currentWidth = width;
  const queries = new Map<string, { listeners: Set<() => void>; media: MediaQueryList }>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      if (!queries.has(query)) {
        const listeners = new Set<() => void>();
        const media = {
          get matches() {
            return currentWidth >= Number(query.match(/\d+/)?.[0]);
          },
          media: query,
          addEventListener: vi.fn((_event: string, listener: () => void) => listeners.add(listener)),
          removeEventListener: vi.fn((_event: string, listener: () => void) => listeners.delete(listener)),
        } as unknown as MediaQueryList;
        queries.set(query, { listeners, media });
      }
      return queries.get(query)?.media;
    }),
  );
  return {
    queries,
    resize(nextWidth: number) {
      currentWidth = nextWidth;
      act(() => {
        for (const query of queries.values()) for (const listener of query.listeners) listener();
      });
    },
  };
}

function LayoutDemo({ navigationDisabled = false }: { navigationDisabled?: boolean }) {
  const [layout, dispatch] = useShellLayout();
  return (
    <AppShell
      sidebar={<button type="button">页面树</button>}
      topBar={
        <TopBar
          title="写作计划"
          status="已保存"
          actions={
            <button type="button" onClick={() => dispatch({ type: 'togglePanel', panel: 'details' })}>
              详情
            </button>
          }
        />
      }
      layout={layout}
      dispatch={dispatch}
      rightPanel={layout.rightPanel && <button type="button">面板操作</button>}
      rightPanelLabel="页面详情"
      onCloseRightPanel={() => dispatch({ type: 'closePanel' })}
      mobileNav={<button type="button">知识库</button>}
      navigationDisabled={navigationDisabled}
    >
      <p>正文内容</p>
    </AppShell>
  );
}

describe('AppShell', () => {
  it('renders sidebar, top bar, main content and the named nonmodal desktop panel', () => {
    render(
      <AppShell
        sidebar="侧栏内容"
        layout={{ ...initial, rightPanel: 'details' }}
        dispatch={vi.fn()}
        topBar={<TopBar title="页面标题" status="已保存" actions={<button type="button">更多</button>} />}
        rightPanel="详情内容"
        rightPanelLabel="页面详情"
      >
        正文内容
      </AppShell>,
    );
    expect(screen.getByText('侧栏内容')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('正文内容');
    expect(screen.getByRole('complementary', { name: '页面详情' })).toHaveTextContent('详情内容');
    expect(screen.getByText('页面标题')).toBeInTheDocument();
    expect(screen.getByText('已保存')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('expands an inert collapsed sidebar', async () => {
    localStorage.setItem('dontskb:shell-sidebar-collapsed', 'true');
    render(<LayoutDemo />);
    expect(screen.getByText('页面树').closest('[inert]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '展开侧栏' }));
    expect(screen.queryByRole('button', { name: '展开侧栏' })).not.toBeInTheDocument();
    expect(screen.getByText('页面树').closest('[inert]')).toBeNull();
    expect(localStorage.getItem('dontskb:shell-sidebar-collapsed')).toBe('false');
  });

  it('persists only details and never restores an Agent panel', () => {
    const { result, unmount } = renderHook(() => useShellLayout());
    act(() => result.current[1]({ type: 'togglePanel', panel: 'details' }));
    expect(localStorage.getItem('dontskb:shell-right-panel')).toBe('details');
    act(() => result.current[1]({ type: 'togglePanel', panel: 'agent' }));
    expect(localStorage.getItem('dontskb:shell-right-panel')).toBeNull();
    unmount();
    expect(renderHook(() => useShellLayout()).result.current[0].rightPanel).toBeNull();
  });

  it('continues working when local storage access is denied', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = renderHook(() => useShellLayout());
    act(() => result.current[1]({ type: 'toggleSidebar' }));
    expect(result.current[0].sidebarCollapsed).toBe(true);
  });

  it('uses a modal right Sheet on tablet and restores focus after Escape', async () => {
    viewport(900);
    render(<LayoutDemo />);
    const trigger = screen.getByRole('button', { name: '详情' });
    await userEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '页面详情' });
    expect(dialog).toHaveAttribute('data-side', 'right');
    expect(screen.getByText('正文内容').closest('[inert]')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(screen.getByText('正文内容').closest('[inert]')).toBeNull();
  });

  it('opens the mobile sidebar with background inert and traps and restores focus', async () => {
    viewport(375);
    render(<LayoutDemo />);
    expect(screen.queryByRole('button', { name: '页面树' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '知识库' })).toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: '打开侧栏' });
    await userEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '侧栏导航' });
    expect(dialog).toHaveAttribute('data-side', 'left');
    expect(screen.getByText('正文内容').closest('[inert]')).not.toBeNull();
    for (let index = 0; index < 4; index++) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('makes sidebar and mobile navigation inert when navigation is disabled', () => {
    const media = viewport(1280);
    render(<LayoutDemo navigationDisabled />);
    expect(screen.getByText('页面树').closest('[inert]')).not.toBeNull();
    media.resize(375);
    expect(screen.getByText('知识库').closest('[inert]')).not.toBeNull();
    expect(screen.getByRole('button', { name: '打开侧栏' })).toBeDisabled();
  });

  it('responds at 768 and 1180px and subscribes only once per breakpoint', async () => {
    const media = viewport(1180);
    localStorage.setItem('dontskb:shell-right-panel', 'details');
    const { rerender, unmount } = render(<LayoutDemo />);
    expect(screen.getByRole('complementary', { name: '页面详情' })).toBeInTheDocument();
    media.resize(1179);
    expect(screen.getByRole('dialog', { name: '页面详情' })).toBeInTheDocument();
    media.resize(768);
    expect(screen.queryByText('知识库')).not.toBeInTheDocument();
    media.resize(767);
    expect(screen.getByText('知识库')).toBeInTheDocument();
    rerender(<LayoutDemo navigationDisabled />);
    for (const { media: query } of media.queries.values()) expect(query.addEventListener).toHaveBeenCalledTimes(1);
    unmount();
    for (const { listeners, media: query } of media.queries.values()) {
      expect(listeners.size).toBe(0);
      expect(query.removeEventListener).toHaveBeenCalledTimes(1);
    }
  });
});

describe('shell shortcuts', () => {
  it.each(['metaKey', 'ctrlKey'] as const)('dispatches the exact shortcuts with %s', modifier => {
    const handlers = {
      onCommandPalette: vi.fn(),
      onCreatePage: vi.fn(),
      onAgent: vi.fn(),
      onDetails: vi.fn(),
      onToggleSidebar: vi.fn(),
      onShortcutHelp: vi.fn(),
    };
    renderHook(() => useShellShortcuts(handlers));
    for (const [key, shiftKey, handler] of [
      ['k', false, handlers.onCommandPalette],
      ['j', false, handlers.onAgent],
      ['I', true, handlers.onDetails],
      ['\\', false, handlers.onToggleSidebar],
      ['/', false, handlers.onShortcutHelp],
    ] as const) {
      expect(fireEvent.keyDown(window, { key, shiftKey, [modifier]: true })).toBe(false);
      expect(handler).toHaveBeenCalledTimes(1);
    }
    expect(fireEvent.keyDown(window, { key: '˜', code: 'KeyN', altKey: true, [modifier]: true })).toBe(false);
    expect(handlers.onCreatePage).toHaveBeenCalledTimes(1);
  });

  it.each([
    { isComposing: true, key: 'j', metaKey: true },
    { keyCode: 229, key: 'k', ctrlKey: true },
    { key: 'i', metaKey: true },
    { key: 'k', metaKey: true, shiftKey: true },
    { key: 'j', ctrlKey: true, altKey: true },
    { key: 'k' },
  ])('preserves editor and IME input for %j', event => {
    const handler = vi.fn();
    renderHook(() => useShellShortcuts({ onAgent: handler, onDetails: handler, onCommandPalette: handler }));
    expect(fireEvent.keyDown(window, event)).toBe(true);
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not prevent shortcuts without a handler, including a disabled Agent', () => {
    renderHook(() => useShellShortcuts({}));
    for (const key of ['k', 'j', 'i', '\\', '/']) {
      const event = createEvent.keyDown(window, { key, metaKey: true, shiftKey: key === 'i' });
      fireEvent(window, event);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it('uses updated handlers and removes listeners on unmount', () => {
    const oldHandler = vi.fn();
    const nextHandler = vi.fn();
    const { rerender, unmount } = renderHook((handlers: ShellShortcutHandlers) => useShellShortcuts(handlers), {
      initialProps: { onCommandPalette: oldHandler },
    });
    rerender({ onCommandPalette: nextHandler });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(oldHandler).not.toHaveBeenCalled();
    expect(nextHandler).toHaveBeenCalledTimes(1);
    unmount();
    expect(fireEvent.keyDown(window, { key: 'k', metaKey: true })).toBe(true);
    expect(nextHandler).toHaveBeenCalledTimes(1);
  });
});

it('renders a single modal and utility host when drawer and panel state overlap', () => {
  viewport(375);
  render(
    <AppShell
      sidebar={<button>侧栏</button>}
      rightPanel={<button>详情内容</button>}
      rightPanelLabel="页面详情"
      layout={{ ...initial, mobileDrawerOpen: true, rightPanel: 'details' }}
      dispatch={() => {}}
      overlays={<p>全局浮层宿主</p>}
    >
      <p>正文</p>
    </AppShell>,
  );
  expect(screen.getAllByText('全局浮层宿主')).toHaveLength(1);
  expect(screen.getByRole('dialog', { name: '侧栏导航' })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();
});

it('opens a collection panel independently of the persisted document panel', () => {
  viewport(1280);
  render(
    <AppShell
      sidebar={<div />}
      layout={initial}
      dispatch={vi.fn()}
      rightPanelOpen
      rightPanelLabel="收集详情"
      rightPanel={<div>卡片内容</div>}
    >
      <div>卡片列表</div>
    </AppShell>,
  );
  expect(screen.getByRole('complementary', { name: '收集详情' })).toBeVisible();
  expect(screen.getByText('卡片内容')).toBeVisible();
});

it('keeps the collection list interactive beside a reading panel at laptop width', () => {
  viewport(1082);
  render(
    <AppShell
      sidebar={<div />}
      layout={initial}
      dispatch={vi.fn()}
      rightPanelOpen
      rightPanelSize="reading"
      rightPanelLabel="收集详情"
      rightPanel={<div>卡片正文</div>}
    >
      <button type="button">打开另一张卡片</button>
    </AppShell>,
  );
  expect(screen.queryByRole('dialog', { name: '收集详情' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '打开另一张卡片' })).toBeVisible();
  expect(screen.getByRole('complementary', { name: '收集详情' })).toBeVisible();
});

it('resizes the desktop right panel within 320px–560px, persists width, and resets on double click', () => {
  viewport(1440);
  render(
    <AppShell
      sidebar={<div />}
      layout={{ ...initial, rightPanel: 'details' }}
      dispatch={vi.fn()}
      rightPanelLabel="页面详情"
      rightPanel={<div>详情内容</div>}
    >
      <div>正文</div>
    </AppShell>,
  );
  const handle = screen.getByRole('separator', { name: '调整右侧面板宽度' });
  expect(handle).toHaveAttribute('aria-valuenow', '340');

  fireEvent.pointerDown(handle, { button: 0, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 880 });
  fireEvent.pointerUp(window);
  expect(handle).toHaveAttribute('aria-valuenow', '460');
  expect(localStorage.getItem('dontskb:shell-right-panel-width')).toBe('460');

  fireEvent.pointerDown(handle, { button: 0, clientX: 880 });
  fireEvent.pointerMove(window, { clientX: 400 });
  fireEvent.pointerUp(window);
  expect(handle).toHaveAttribute('aria-valuenow', '560');

  fireEvent.doubleClick(handle);
  expect(handle).toHaveAttribute('aria-valuenow', '340');
  expect(localStorage.getItem('dontskb:shell-right-panel-width')).toBeNull();
});

it('toggles scroll-aware top bar appearance with seamlessAtTop and scrolled props', () => {
  const { rerender } = render(<TopBar title="标题" seamlessAtTop scrolled={false} />);
  const banner = screen.getByRole('banner');
  expect(banner).toHaveAttribute('data-scrolled', 'false');
  expect(banner).toHaveAttribute('data-seamless-top', 'true');
  rerender(<TopBar title="标题" seamlessAtTop scrolled />);
  expect(banner).toHaveAttribute('data-scrolled', 'true');
});

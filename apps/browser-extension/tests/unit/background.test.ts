import { expect, it, vi } from 'vitest';
import { area } from '../support/storage';
it('installs a single selection menu and extracts only for its explicit click, keeping source on metadata failure', async () => {
  const local = area();
  local.data.auth = { server: 'https://kb.example', profile: 'default', login: null, errorCode: null };
  const onClicked = { addListener: vi.fn() };
  const onInstalled = { addListener: vi.fn() };
  const create = vi.fn();
  const executeScript = vi.fn(async () => {
    throw new Error('metadata unavailable');
  });
  vi.stubGlobal('navigator', { locks: { request: async (_name: string, action: () => Promise<unknown>) => action() } });
  vi.stubGlobal('chrome', {
    storage: { local, session: area() },
    permissions: { contains: async () => true, onRemoved: { addListener: vi.fn() }, onAdded: { addListener: vi.fn() } },
    runtime: {
      id: 'our-id',
      getURL: (path: string) => `chrome-extension://our-id/${path}`,
      onMessage: { addListener: vi.fn() },
      onStartup: { addListener: vi.fn() },
      onInstalled,
    },
    tabs: { create: vi.fn() },
    scripting: { executeScript },
    contextMenus: { removeAll: vi.fn(async () => {}), create, onClicked },
    alarms: { create: vi.fn(async () => {}), clear: vi.fn(async () => true), onAlarm: { addListener: vi.fn() } },
    action: {
      setBadgeText: vi.fn(async () => {}),
      setBadgeBackgroundColor: vi.fn(async () => {}),
      setTitle: vi.fn(async () => {}),
    },
  });
  try {
    const background = await import('../../src/background');
    expect(executeScript).not.toHaveBeenCalled();
    await background.installSelectionMenu();
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: background.SELECTION_MENU, contexts: ['selection'] }),
    );
    expect(onClicked.addListener).toHaveBeenCalledTimes(1);
    await background.handleSelectionMenu({ menuItemId: 'unrelated', editable: false, selectionText: 'ignored' }, {
      id: 7,
    } as chrome.tabs.Tab);
    await background.handleSelectionMenu(
      { menuItemId: background.SELECTION_MENU, editable: true, selectionText: 'private-form' },
      { id: 7 } as chrome.tabs.Tab,
    );
    expect(executeScript).not.toHaveBeenCalled();
    await background.handleSelectionMenu(
      {
        menuItemId: background.SELECTION_MENU,
        editable: false,
        selectionText: '选区内容',
        pageUrl: 'https://example.com/a',
      },
      { id: 7, title: '文章' } as chrome.tabs.Tab,
    );
    expect(executeScript).toHaveBeenCalledTimes(1);
    expect((local.data.captureQueue as { jobs: unknown[] }).jobs).toEqual([
      expect.objectContaining({
        state: 'queued',
        server: 'https://kb.example',
        input: expect.objectContaining({ rawText: '选区内容', sourceUrl: 'https://example.com/a' }),
      }),
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

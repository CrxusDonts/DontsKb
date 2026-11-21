import { expect, it, vi } from 'vitest';
import { area, locks } from '../support/storage';

it('installs a single selection menu and extracts only for its explicit click, keeping source on metadata failure', async () => {
  const local = area();
  local.data['dontskb.java.v1.auth'] = {
    server: 'https://kb.example',
    profile: 'default',
    login: null,
    errorCode: null,
  };
  const onMessage = { addListener: vi.fn() };
  const onClicked = { addListener: vi.fn() };
  const onInstalled = { addListener: vi.fn() };
  const create = vi.fn();
  const executeScript = vi.fn(async (): Promise<{ result: Record<string, unknown> }[]> => {
    throw new Error('metadata unavailable');
  });
  vi.stubGlobal('navigator', { locks: { request: locks() } });
  vi.stubGlobal('chrome', {
    storage: { local, session: area() },
    permissions: { contains: async () => true, onRemoved: { addListener: vi.fn() }, onAdded: { addListener: vi.fn() } },
    runtime: {
      id: 'our-id',
      getURL: (path: string) => `chrome-extension://our-id/${path}`,
      onMessage,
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
    expect((local.data['dontskb.java.v1.captureQueue'] as { jobs: unknown[] }).jobs).toEqual([
      expect.objectContaining({
        state: 'queued',
        server: 'https://kb.example',
        input: expect.objectContaining({ rawText: '选区内容', sourceUrl: 'https://example.com/a' }),
      }),
    ]);
    executeScript.mockResolvedValueOnce([
      {
        result: {
          url: 'https://frame.example/article',
          title: 'Frame title',
          description: 'Frame description',
          siteName: 'Frame',
          author: 'Frame Author',
          coverImageUrl: 'https://frame.example/cover.png',
          readableMarkdown: '# Frame\n\nBody',
          selection: null,
        },
      },
    ]);
    await background.handleSelectionMenu(
      {
        menuItemId: background.SELECTION_MENU,
        editable: false,
        selectionText: 'iframe quote',
        pageUrl: 'https://top.example',
        frameUrl: 'https://frame.example/article',
        frameId: 4,
      },
      { id: 7, title: 'Top title' } as chrome.tabs.Tab,
    );
    expect(executeScript).toHaveBeenLastCalledWith(expect.objectContaining({ target: { tabId: 7, frameIds: [4] } }));
    expect(
      (local.data['dontskb.java.v1.captureQueue'] as { jobs: { input: unknown }[] }).jobs.at(-1)?.input,
    ).toMatchObject({
      sourceUrl: 'https://frame.example/article',
      rawText: 'iframe quote',
      clientSnapshot: {
        title: 'Frame title',
        description: 'Frame description',
        siteName: 'Frame',
        author: 'Frame Author',
        coverImageUrl: 'https://frame.example/cover.png',
        readableMarkdown: '# Frame\n\nBody',
      },
    });
    await background.handleSelectionMenu(
      {
        menuItemId: background.SELECTION_MENU,
        editable: false,
        selectionText: 'restricted iframe',
        pageUrl: 'https://top.example',
        frameUrl: 'https://restricted.example/article',
        frameId: 5,
      },
      { id: 7, title: 'Top secret title' } as chrome.tabs.Tab,
    );
    expect(
      (local.data['dontskb.java.v1.captureQueue'] as { jobs: { input: unknown }[] }).jobs.at(-1)?.input,
    ).toMatchObject({
      sourceUrl: 'https://restricted.example/article',
      rawText: 'restricted iframe',
    });
    expect(
      JSON.stringify((local.data['dontskb.java.v1.captureQueue'] as { jobs: unknown[] }).jobs.at(-1)),
    ).not.toContain('Top secret title');

    // Selection inside about:blank / about:srcdoc / URL-less iframe falls back to pageUrl || tab.url.
    for (const frameInfo of [
      {
        frameUrl: 'about:blank',
        frameId: 6,
        pageUrl: 'https://top.example/article',
        tabUrl: 'https://tab.example/fallback',
      },
      { frameUrl: 'about:srcdoc', frameId: 7, pageUrl: undefined, tabUrl: 'https://tab.example/srcdoc-host' },
      { frameUrl: undefined, frameId: 8, pageUrl: 'https://top.example/no-frame-url', tabUrl: undefined },
    ]) {
      await background.handleSelectionMenu(
        {
          menuItemId: background.SELECTION_MENU,
          editable: false,
          selectionText: `frame quote ${frameInfo.frameId}`,
          ...(frameInfo.pageUrl ? { pageUrl: frameInfo.pageUrl } : {}),
          ...(frameInfo.frameUrl ? { frameUrl: frameInfo.frameUrl } : {}),
          frameId: frameInfo.frameId,
        },
        { id: 7, title: 'Top frame title', ...(frameInfo.tabUrl ? { url: frameInfo.tabUrl } : {}) } as chrome.tabs.Tab,
      );
      expect(
        (local.data['dontskb.java.v1.captureQueue'] as { jobs: { input: unknown }[] }).jobs.at(-1)?.input,
      ).toMatchObject({
        sourceUrl: frameInfo.pageUrl ?? frameInfo.tabUrl,
        rawText: `frame quote ${frameInfo.frameId}`,
      });
    }
    const dispatch = (value: unknown) =>
      new Promise<{ ok: boolean; errorCode?: string; data?: unknown }>(resolve =>
        onMessage.addListener.mock.calls[0]![0](
          value,
          { id: 'our-id', url: 'chrome-extension://our-id/src/popup/index.html' },
          resolve,
        ),
      );
    for (const job of (local.data['dontskb.java.v1.captureQueue'] as { jobs: { state: string }[] }).jobs)
      job.state = 'failed';
    const previous = JSON.stringify(local.data['dontskb.java.v1.captureQueue']);
    // This is the actual popup transport: capture an old status, switch the
    // stored connection, and only then dispatch its frozen request.
    const session = {
      version: 1,
      state: 'active',
      origin: 'https://kb.example',
      protocol: 'java-opaque-v1' as const,
      tokenType: 'Bearer' as const,
      token: 'fixture-only',
      expiresAt: '2099-01-01T00:00:00Z',
      user: { id: 'a', username: 'w' },
    };
    local.data['dontskb.java.v1.session'] = session;
    const old = (await dispatch({ type: 'GET_STATUS' })).data as {
      server: string;
      identity: { id: string; username: string };
    };
    const expected = { server: old.server, identity: old.identity };
    const input = {
      clientOperationId: crypto.randomUUID(),
      sourceUrl: 'https://private.example/a',
      rawText: 'frozen A content',
    };
    for (const next of [
      { ...session, user: { id: 'b', username: 'w' } },
      { ...session, origin: 'https://other.example' },
    ]) {
      local.data['dontskb.java.v1.session'] = next;
      local.data['dontskb.java.v1.auth'] = { server: next.origin, profile: 'default', login: null, errorCode: null };
      expect(await dispatch({ type: 'CAPTURE_CURRENT_PAGE', input, expected })).toEqual({
        ok: false,
        errorCode: 'CAPTURE_BINDING_MISMATCH',
      });
      expect(await dispatch({ type: 'RETRY_JOB', id: input.clientOperationId, expected })).toEqual({
        ok: false,
        errorCode: 'CAPTURE_BINDING_MISMATCH',
      });
      expect(JSON.stringify(local.data['dontskb.java.v1.captureQueue'])).toBe(previous);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

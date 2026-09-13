import { createCaptureClient } from '@dontskb/sdk/browser';
import { ExtensionAuth } from './auth';
import { CaptureQueue } from './capture-queue';
import { parseMessage, type Reply, stableError, trustedSender } from './messages';
import { readTabMetadata, toCaptureInput } from './page-metadata';
import { ExtensionSessionStore } from './session-store';
import { webLock } from './storage';

const LOGIN_ALARM = 'dontskb-login';
const QUEUE_ALARM = 'dontskb-queue';
const store = new ExtensionSessionStore(chrome.storage.local, chrome.storage.session, webLock);
const queue = new CaptureQueue(chrome.storage.local, webLock);
const auth = new ExtensionAuth({
  local: chrome.storage.local,
  store,
  lock: webLock,
  makeClient: baseUrl => createCaptureClient({ baseUrl, sessionStore: store, timeoutMs: 10000 }),
  contains: permission => chrome.permissions.contains(permission),
  schedule: when => chrome.alarms.create(LOGIN_ALARM, { when }),
  clear: async () => {
    await chrome.alarms.clear(LOGIN_ALARM);
  },
  open: async url => {
    await chrome.tabs.create({ url });
  },
});
let authGeneration = 0;
let changingAuth = 0;
async function recover() {
  if (changingAuth) return;
  const generation = authGeneration;
  await auth.resume();
  const sender = await auth.sender();
  if (!sender) {
    await updateBadge();
    return;
  }
  await queue.run({ ...sender, isCurrent: () => generation === authGeneration && changingAuth === 0 });
  await updateBadge();
}
async function changeAuth<T>(action: () => Promise<T>) {
  ++authGeneration;
  ++changingAuth;
  try {
    await queue.invalidate();
    return await action();
  } finally {
    --changingAuth;
  }
}
let recovering: Promise<void> | null = null;
function wake() {
  if (recovering) return;
  recovering = recover()
    .catch(() => {})
    .finally(() => {
      recovering = null;
    });
}
chrome.runtime.onMessage.addListener((value: unknown, sender, respond: (reply: Reply) => void) => {
  if (!trustedSender(sender, chrome.runtime.id, chrome.runtime.getURL('src/popup/index.html'))) {
    respond({ ok: false, errorCode: 'UNTRUSTED_SENDER' });
    return false;
  }
  const message = parseMessage(value);
  if (!message) {
    respond({ ok: false, errorCode: 'INVALID_MESSAGE' });
    return false;
  }
  void (async () => {
    switch (message.type) {
      case 'GET_STATUS':
        wake();
        return { ...(await auth.status()), pendingCount: await queue.pendingCount() };
      case 'START_LOGIN':
        return changeAuth(() => auth.start(message.server));
      case 'LOGOUT':
        return changeAuth(async () => {
          await auth.logout();
          return auth.status();
        });
      case 'LIST_JOBS': {
        const status = await auth.status();
        return status.server ? queue.recent(status.server, status.identity) : [];
      }
      case 'GET_JOB': {
        const status = await auth.status();
        const jobs = status.server ? await queue.recent(status.server, status.identity) : [];
        return jobs.find(job => job.id === message.id) ?? null;
      }
      case 'RETRY_JOB': {
        const generation = authGeneration;
        const sender = await auth.withCaptureBinding(message.expected, async () => {
          if (changingAuth || generation !== authGeneration) throw new Error('CAPTURE_BINDING_MISMATCH');
          const current = await auth.sender();
          if (!current || changingAuth || generation !== authGeneration) throw new Error('CAPTURE_BINDING_MISMATCH');
          const bound = { ...current, isCurrent: () => generation === authGeneration && changingAuth === 0 };
          await queue.prepareRetry(message.id, bound);
          return bound;
        });
        await queue.run(sender, true, message.id);
        const job = await queue.get(message.id);
        await updateBadge();
        return job;
      }
      case 'CAPTURE_CURRENT_PAGE': {
        const generation = authGeneration;
        const job = await auth.withCaptureBinding(message.expected, async () => {
          if (changingAuth || generation !== authGeneration) throw new Error('CAPTURE_BINDING_MISMATCH');
          return queue.enqueue(message.input, message.expected.server, message.expected.identity);
        });
        await updateBadge();
        wake();
        return job;
      }
    }
  })().then(
    data => respond({ ok: true, data }),
    error => respond({ ok: false, errorCode: stableError(error) }),
  );
  return true;
});
chrome.alarms.onAlarm.addListener(alarm => {
  if ([LOGIN_ALARM, QUEUE_ALARM].includes(alarm.name)) wake();
});
chrome.runtime.onStartup.addListener(wake);
export const SELECTION_MENU = 'dontskb-capture-selection';
export async function installSelectionMenu() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: SELECTION_MENU,
    title: '收集选中文字',
    contexts: ['selection'],
    documentUrlPatterns: ['http://*/*', 'https://*/*'],
  });
}
/** Handles only the registered explicit selection gesture. */
export async function handleSelectionMenu(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
  if (info.editable || info.menuItemId !== SELECTION_MENU || tab?.id === undefined || !info.selectionText?.trim())
    return;
  try {
    const status = await auth.status();
    if (!status.server) throw new Error('LOGIN_REQUIRED');
    const inFrame = !!info.frameUrl || (info.frameId !== undefined && info.frameId !== 0);
    const sourceUrl = info.frameUrl || (inFrame ? '' : info.pageUrl || tab.url || '');
    let page = {
      url: sourceUrl,
      title: !inFrame && tab.title ? [...tab.title].slice(0, 300).join('') : null,
      description: null as string | null,
      siteName: null as string | null,
      selection: info.selectionText,
    };
    try {
      if (inFrame && info.frameId === undefined) throw new Error('FRAME_UNAVAILABLE');
      const metadata = await readTabMetadata(tab.id, info.frameId);
      if (metadata.url === sourceUrl) page = { ...metadata, selection: info.selectionText };
    } catch {
      /* The gesture's explicit selection and source survive missing metadata. */
    }
    const expected = { server: status.server, identity: status.identity };
    const generation = authGeneration;
    await auth.withCaptureBinding(
      expected,
      async () => {
        if (changingAuth || generation !== authGeneration) throw new Error('CAPTURE_BINDING_MISMATCH');
        return queue.enqueue(toCaptureInput(page, '', crypto.randomUUID()), expected.server, expected.identity);
      },
      true,
    );
    await updateBadge();
    wake();
  } catch (error) {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setTitle({
      title:
        error instanceof Error && error.message === 'SELECTION_TOO_LONG'
          ? '选区过长，请收集少于 20000 字的内容'
          : '请打开收集箱检查连接后重试',
    });
  }
}
async function updateBadge() {
  const status = await auth.status();
  const jobs = status.server ? await queue.recent(status.server, status.identity) : [];
  const pending = jobs.some(job => job.state !== 'succeeded');
  const failed = jobs.some(job => ['unknown', 'failed'].includes(job.state));
  await chrome.action.setBadgeBackgroundColor({ color: failed ? '#923d34' : '#355d47' });
  await chrome.action.setBadgeText({
    text: failed || status.state === 'permission_missing' ? '!' : pending ? '…' : jobs.length ? '✓' : '',
  });
  await chrome.action.setTitle({
    title: failed ? '内容已保留，打开收集箱重试' : pending ? '内容已排队，等待保存' : 'DontsKb 收集箱',
  });
}
chrome.contextMenus.onClicked.addListener((info, tab) => {
  void handleSelectionMenu(info, tab);
});
chrome.permissions.onRemoved.addListener(wake);
chrome.permissions.onAdded.addListener(wake);
chrome.runtime.onInstalled.addListener(() => {
  void installSelectionMenu().catch(() => {});
  wake();
});
// Recreate this watchdog after every start: Chrome does not promise alarms survive
// browser restart. It is a wake event, not a permanently running timer.
void chrome.alarms
  .create(QUEUE_ALARM, { periodInMinutes: 0.5 })
  .then(wake)
  .catch(() => {});

import { createCaptureClient } from '@dontskb/sdk/browser';
import { ExtensionAuth } from './auth';
import { CaptureQueue } from './capture-queue';
import { parseMessage, stableError, trustedSender, type Reply } from './messages';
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
  if (!sender) return;
  await queue.run({ ...sender, isCurrent: () => generation === authGeneration && changingAuth === 0 });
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
      case 'GET_JOB':
        return queue.get(message.id);
      case 'CAPTURE_CURRENT_PAGE': {
        const status = await auth.status();
        if (!status.server) throw new Error('SERVER_PERMISSION_REQUIRED');
        const job = await queue.enqueue(message.input, status.server, status.identity);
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
chrome.runtime.onInstalled.addListener(wake);
// Recreate this watchdog after every start: Chrome does not promise alarms survive
// browser restart. It is a wake event, not a permanently running timer.
void chrome.alarms
  .create(QUEUE_ALARM, { periodInMinutes: 0.5 })
  .then(wake)
  .catch(() => {});

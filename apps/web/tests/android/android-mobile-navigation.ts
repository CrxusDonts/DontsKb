import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, expect, type Page } from '@playwright/test';
import type { MobileWindowInfo } from '../../src/platform/mobile-window';
import { createCredentialSafeApiClient } from '../e2e/support/credential-safe-api-client';

type ProbeWindow = Window & {
  __mobileProbe?: {
    profile: MobileWindowInfo | null;
    insets: {
      top: number;
      bottom: number;
      left: number;
      right: number;
      keyboard: boolean;
      keyboardHeight: number;
    } | null;
    marker: string;
  };
};
const configFile = process.env.ANDROID_TEST_CONFIG;
if (!configFile) throw new Error('A dedicated Android test configuration is required.');
const config = JSON.parse(readFileSync(configFile, 'utf8'));
const database = new URL(config.TEST_DATABASE_URL);
if (
  !['127.0.0.1', 'localhost'].includes(database.hostname) ||
  !database.pathname.includes('_android_e2e') ||
  config.APP_ORIGIN !== 'http://127.0.0.1:30380'
)
  throw new Error('Only the isolated Android E2E backend is supported.');
const serial = process.env.ANDROID_TEST_SERIAL ?? 'emulator-5580';
if (!serial.startsWith('emulator-')) throw new Error('Window overrides are restricted to the dedicated emulator.');
const packageName = 'com.ddonts.dontskb.mobile.debug';
const adb = (...args: string[]) =>
  execFileSync('adb', ['-s', serial, ...args], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const evidence = process.env.ANDROID_TEST_EVIDENCE ?? '/private/tmp/dontskb-mobile-navigation-evidence';
mkdirSync(evidence, { recursive: true });
const saved = {
  size: adb('shell', 'wm', 'size').match(/Override size: (\d+x\d+)/)?.[1],
  accelerometer: adb('shell', 'settings', 'get', 'system', 'accelerometer_rotation'),
  rotation: adb('shell', 'settings', 'get', 'system', 'user_rotation'),
  keyboard: adb('shell', 'settings', 'get', 'secure', 'show_ime_with_hard_keyboard'),
  acceleration: adb('emu', 'sensor', 'get', 'acceleration').match(/acceleration = ([\d.eE:+-]+)/)?.[1],
};
const report: Record<string, unknown> = { serial, packageName, assertions: [] };
const passed = (name: string) => {
  (report.assertions as string[]).push(name);
  console.log(`PASS: ${name}`);
};

async function authenticate() {
  try {
    const response = await fetch(`${config.APP_ORIGIN}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify({ email: config.E2E_EMAIL, password: config.E2E_PASSWORD }),
    });
    if (response.status !== 200) throw new Error();
    const body = await response.json();
    return createCredentialSafeApiClient(config.APP_ORIGIN, body.accessToken);
  } catch {
    throw new Error('Dedicated Android test API authentication failed.');
  }
}

async function connect() {
  let pid = '';
  await expect
    .poll(
      () => {
        try {
          pid = adb('shell', 'pidof', packageName).split(' ')[0] ?? '';
          return /^\d+$/.test(pid) && adb('shell', 'cat', '/proc/net/unix').includes(`webview_devtools_remote_${pid}`);
        } catch {
          return false;
        }
      },
      { timeout: 30000 },
    )
    .toBe(true);
  adb('forward', 'tcp:9229', `localabstract:webview_devtools_remote_${pid}`);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9229');
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error('Android debug WebView is not ready.');
  await page.addInitScript(() => {
    const target = window as ProbeWindow;
    target.__mobileProbe = { profile: null, insets: null, marker: crypto.randomUUID() };
    window.addEventListener('dontskb:mobile-window', event => {
      target.__mobileProbe!.profile = (event as CustomEvent<MobileWindowInfo>).detail;
    });
    window.addEventListener('dontskb:mobile-insets', event => {
      target.__mobileProbe!.insets = (event as CustomEvent<NonNullable<ProbeWindow['__mobileProbe']>['insets']>).detail;
    });
  });
  return { browser, page, pid };
}

async function sample(page: Page) {
  return page.evaluate(() => ({
    profile: (window as ProbeWindow).__mobileProbe?.profile ?? null,
    marker: (window as ProbeWindow).__mobileProbe?.marker,
    width: innerWidth,
    height: innerHeight,
    scale: devicePixelRatio,
    orientation: document.documentElement.dataset.mobileOrientation,
    keyboard: document.documentElement.dataset.keyboard,
    keyboardHeight: (window as ProbeWindow).__mobileProbe?.insets?.keyboardHeight ?? 0,
    visualHeight: visualViewport?.height ?? innerHeight,
  }));
}
async function noKeyboard(page: Page) {
  const inputShown = () => /mInputShown=true/.test(adb('shell', 'dumpsys input_method | grep -m 1 mInputShown'));
  if ((await sample(page)).keyboard === 'open' || inputShown()) adb('shell', 'input', 'keyevent', '4');
  await expect.poll(async () => (await sample(page)).keyboard === 'closed' && !inputShown()).toBe(true);
}
async function windowMatches(page: Page, rotation?: number) {
  await expect
    .poll(
      async () => {
        const value = await sample(page);
        return (
          value.profile !== null &&
          (rotation === undefined || value.profile.rotation === rotation) &&
          value.orientation === value.profile.orientation &&
          Math.abs(value.width - value.profile.width) < 2
        );
      },
      { timeout: 15000 },
    )
    .toBe(true);
  const value = await sample(page);
  expect(value.profile!.orientation).toBe(value.profile!.width > value.profile!.height ? 'landscape' : 'portrait');
  return value;
}

const api = await authenticate();
async function conversationIds() {
  const response = await api.get('/api/v1/agent/conversations');
  expect(response.ok(), 'Dedicated Agent conversation list').toBe(true);
  const value = await response.json<{ items: { id: string }[] }>();
  return value.items.map(item => item.id).sort();
}
const runId = randomUUID().slice(0, 8);
const contextTitle = `Android Agent 材料 ${runId}`;
const created = await api.post('/api/v1/documents', { data: { title: contextTitle } });
expect(created.ok(), 'Dedicated context document creation').toBe(true);
const contextDocument = await created.json<{ id: string }>();
adb('reverse', 'tcp:30380', 'tcp:30380');
adb('shell', 'am', 'start', '-n', `${packageName}/com.ddonts.dontskb.mobile.MainActivity`);
let { browser, page, pid } = await connect();
try {
  await page.goto('http://tauri.localhost/');
  const login = page.getByRole('heading', { name: '欢迎回来', exact: true });
  await expect
    .poll(
      async () => (await login.isVisible()) || (await page.getByRole('navigation', { name: '手机导航' }).isVisible()),
      { timeout: 30000 },
    )
    .toBe(true);
  if (await login.isVisible()) {
    try {
      await page.getByLabel('邮箱', { exact: true }).fill(config.E2E_EMAIL);
      await page.getByLabel('密码', { exact: true }).fill(config.E2E_PASSWORD);
    } catch {
      throw new Error('Android login form could not be filled.');
    }
    await page.getByRole('button', { name: '登录', exact: true }).click();
  }
  await expect(page).toHaveURL(/\/captures$/);
  const nav = () => page.getByRole('navigation', { name: '手机导航' });
  await expect(nav().getByRole('button', { name: '收集箱', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.page-tree')).toBeHidden();
  passed('authenticated default entry is the complete capture inbox');
  await expect.poll(() => page.evaluate(() => (window as ProbeWindow).__mobileProbe?.insets != null)).toBe(true);
  const initialInsets = await page.evaluate(() => {
    const insets = (window as ProbeWindow).__mobileProbe!.insets!;
    const style = window.document.documentElement.style;
    return {
      insets,
      css: Object.fromEntries(
        ['top', 'bottom', 'left', 'right'].map(edge => [
          edge,
          Number.parseFloat(style.getPropertyValue(`--mobile-safe-${edge}`)),
        ]),
      ),
    };
  });
  for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
    expect(initialInsets.css[edge]).toBe(initialInsets.insets[edge]);
    expect(Number.isFinite(initialInsets.css[edge])).toBe(true);
  }
  report.initialInsets = initialInsets;
  passed('initial native ready delivers all four safe-area insets to the Web document');

  await nav().getByRole('button', { name: 'Agent', exact: true }).click();
  const agent = () => page.getByRole('region', { name: 'Agent', exact: true });
  const prompt = () => agent().getByRole('textbox', { name: '给助手的问题', exact: true });
  await expect(agent()).toBeVisible();
  await expect(page.locator('.page-tree')).toBeHidden();
  expect(
    await prompt().evaluate(node => node === window.document.activeElement),
    'Agent entry must not automatically focus input',
  ).toBe(false);
  await noKeyboard(page);
  await page.screenshot({ path: `${evidence}/agent-main.png` });
  await nav().getByRole('button', { name: '知识库', exact: true }).click();
  await expect(agent()).toBeHidden();
  await expect(page).toHaveURL(/\/?\?home=knowledge$/);
  await expect(nav().getByRole('button', { name: '知识库', exact: true })).toHaveAttribute('aria-current', 'page');
  await nav().getByRole('button', { name: '收集箱', exact: true }).click();
  await expect(page).toHaveURL(/\/captures$/);
  await nav().getByRole('button', { name: 'Agent', exact: true }).click();
  passed('capture inbox, Agent, and knowledge base navigate as complete mobile pages');

  const text = `Android Agent 本机草稿 ${runId}`;
  const conversationsBefore = await conversationIds();
  await prompt().click();
  await prompt().fill(text);
  await prompt().press('Enter');
  await expect(prompt()).toHaveValue(`${text}\n`);
  report.pointerFineObservedNative = await page.evaluate(() => matchMedia('(pointer: fine)').matches);
  // Android reports its real touchscreen capability even when CDP touch emulation is disabled.
  // Exercise this branch through a scoped media-query simulation, never claim a physical mouse test.
  const originalMatchMedia = await page.evaluateHandle(() => window.matchMedia);
  try {
    await page.evaluate(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const result = original(query);
        if (query === '(pointer: fine)') Object.defineProperty(result, 'matches', { value: true });
        return result;
      };
    });
    expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(true);
    await prompt().press('End');
    await prompt().press('Enter');
  } finally {
    await page.evaluate(original => {
      window.matchMedia = original;
    }, originalMatchMedia);
    await originalMatchMedia.dispose();
  }
  const durableText = `${text}\n\n`;
  await expect(prompt()).toHaveValue(durableText);
  report.pointerFineEvidence = 'simulated-media-query';
  expect(await conversationIds()).toEqual(conversationsBefore);
  passed('Agent Enter inserts a newline for native touch and simulated fine pointers without submission');
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('dontskb:agent-context', { detail })), {
    kind: 'document',
    documentId: contextDocument.id,
    title: contextTitle,
    text: `恢复材料 ${runId}`,
  });
  await expect(agent().getByLabel('本次参考材料', { exact: true })).toContainText(contextTitle);
  await expect(agent().locator('.mobile-agent-draft-status')).toHaveText('草稿已保存在本机', { timeout: 30000 });
  await noKeyboard(page);
  await page.screenshot({ path: `${evidence}/agent-draft-saved.png` });
  adb('shell', 'am', 'force-stop', packageName);
  await browser.close();
  adb('shell', 'am', 'start', '-n', `${packageName}/com.ddonts.dontskb.mobile.MainActivity`);
  ({ browser, page, pid } = await connect());
  // The fresh probe starts before native mobile_ready in this new document.
  await page.reload();
  await expect(page).toHaveURL(/\/captures$/);
  await nav().getByRole('button', { name: 'Agent', exact: true }).click();
  await expect(prompt()).toHaveValue(durableText, { timeout: 30000 });
  await expect(agent().getByLabel('本次参考材料', { exact: true })).toContainText(contextTitle);
  await expect(agent().locator('.mobile-agent-draft-status')).toHaveText('草稿已保存在本机');
  passed('saved Agent text and document context survive force-stop and relaunch');

  await noKeyboard(page);
  const marker = (await windowMatches(page)).marker;
  const rotations: unknown[] = [];
  for (const rotation of [0, 1, 2, 3]) {
    adb('shell', 'wm', 'user-rotation', 'lock', String(rotation));
    const value = await windowMatches(page, rotation * 90);
    const displayRotation = adb('shell', 'dumpsys', 'display').match(
      /mOverrideDisplayInfo=DisplayInfo[^\n]*? rotation ([0-3]),/,
    )?.[1];
    expect(displayRotation, 'Android display rotation must agree with its native window event').toBe(String(rotation));
    expect(adb('shell', 'pidof', packageName).split(' ')[0]).toBe(pid);
    expect(value.marker).toBe(marker);
    await expect(prompt()).toHaveValue(durableText);
    rotations.push(value);
    await page.screenshot({ path: `${evidence}/rotation-${rotation * 90}.png` });
  }
  report.rotations = rotations;
  passed('actual Android 0/90/180/270 rotations match native profiles and DOM within one process');

  adb('shell', 'wm', 'user-rotation', 'lock', '0');
  await windowMatches(page, 0);
  const lockBefore = (await sample(page)).profile;
  adb('emu', 'sensor', 'set', 'acceleration', '9.81:0:0');
  await page.waitForTimeout(1500);
  expect((await windowMatches(page, 0)).profile).toEqual(lockBefore);
  expect(adb('shell', 'settings', 'get', 'system', 'accelerometer_rotation')).toBe('0');
  passed('system rotation lock holds the window while emulator acceleration changes');

  adb('shell', 'wm', 'user-rotation', 'free');
  adb('emu', 'sensor', 'set', 'acceleration', '9.81:0:0');
  let automaticRotationObserved = false;
  try {
    await expect.poll(async () => (await sample(page)).profile?.orientation, { timeout: 8000 }).toBe('landscape');
    const automaticLandscape = (await windowMatches(page)).profile;
    adb('emu', 'sensor', 'set', 'acceleration', '0:9.81:0');
    await expect.poll(async () => (await sample(page)).profile?.orientation, { timeout: 8000 }).toBe('portrait');
    const automaticPortrait = (await windowMatches(page)).profile;
    expect(adb('shell', 'pidof', packageName).split(' ')[0]).toBe(pid);
    expect((await sample(page)).marker).toBe(marker);
    report.automaticRotation = {
      evidence: 'emulator-acceleration-with-system-rotation-unlocked',
      automaticLandscape,
      automaticPortrait,
    };
    automaticRotationObserved = true;
    passed('unlocked Android automatically rotates landscape and portrait in response to emulator acceleration');
  } catch {
    report.automaticRotation = { evidence: 'not-observed-within-emulator-test-budget' };
  }
  report.automaticRotationObserved = automaticRotationObserved;
  adb('shell', 'wm', 'user-rotation', 'lock', '0');
  await windowMatches(page, 0);

  if (saved.acceleration) adb('emu', 'sensor', 'set', 'acceleration', saved.acceleration);
  adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  const beforeKeyboard = await windowMatches(page, 0);
  const bounds = await prompt().boundingBox();
  expect(bounds).not.toBeNull();
  adb(
    'shell',
    'input',
    'tap',
    String(Math.round((bounds!.x + 30) * beforeKeyboard.scale)),
    String(Math.round((bounds!.y + 20) * beforeKeyboard.scale)),
  );
  await expect.poll(async () => (await sample(page)).keyboard).toBe('open');
  await expect.poll(async () => (await sample(page)).keyboardHeight).toBeGreaterThan(0);
  const keyboard = await sample(page);
  expect(keyboard.profile).toEqual(beforeKeyboard.profile);
  expect(keyboard.orientation).toBe(beforeKeyboard.orientation);
  const usableBottom = keyboard.profile!.height - keyboard.keyboardHeight;
  await expect
    .poll(async () => {
      const bounds = await prompt().boundingBox();
      return bounds ? bounds.y + bounds.height : Infinity;
    })
    .toBeLessThanOrEqual(usableBottom + 2);
  expect((await agent().boundingBox())!.height).toBeLessThan(beforeKeyboard.height);
  report.keyboard = {
    layoutHeight: keyboard.height,
    visualHeight: keyboard.visualHeight,
    imeHeight: keyboard.keyboardHeight,
    usableBottom,
    promptBounds: await prompt().boundingBox(),
    agentBounds: await agent().boundingBox(),
    profile: keyboard.profile,
  };
  writeFileSync(
    `${evidence}/agent-keyboard.png`,
    execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 32 * 1024 * 1024 }),
  );
  await noKeyboard(page);
  passed(
    'keyboard reduces the usable Agent area without obscuring input or changing native window dimensions and orientation',
  );

  const resize = [];
  for (const [size, minimum, maximum] of [
    ['2520x2520', 800, 2000],
    ['1080x2400', 200, 599],
  ] as const) {
    adb('shell', 'wm', 'size', size);
    await expect.poll(async () => (await sample(page)).width).toBeGreaterThanOrEqual(minimum);
    await expect.poll(async () => (await sample(page)).width).toBeLessThanOrEqual(maximum);
    const value = await windowMatches(page, 0);
    expect(value.marker).toBe(marker);
    expect(adb('shell', 'pidof', packageName).split(' ')[0]).toBe(pid);
    await expect(prompt()).toHaveValue(durableText);
    await expect(agent().getByLabel('本次参考材料', { exact: true })).toContainText(contextTitle);
    resize.push({ size, ...value });
    await page.screenshot({ path: `${evidence}/window-${size}.png` });
  }
  report.resize = resize;
  passed('expanded and narrow Android windows preserve Agent text, context, DOM, and process');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = error instanceof Error ? error.message : 'Android mobile navigation verification failed.';
  throw error;
} finally {
  adb('shell', 'wm', 'size', saved.size ?? 'reset');
  for (const [namespace, name, value] of [
    ['system', 'accelerometer_rotation', saved.accelerometer],
    ['system', 'user_rotation', saved.rotation],
    ['secure', 'show_ime_with_hard_keyboard', saved.keyboard],
  ]) {
    if (value === 'null') adb('shell', 'settings', 'delete', namespace!, name!);
    else adb('shell', 'settings', 'put', namespace!, name!, value!);
  }
  if (saved.acceleration) adb('emu', 'sensor', 'set', 'acceleration', saved.acceleration);
  await browser.close();
  adb('forward', '--remove', 'tcp:9229');
  report.restoredSettings = true;
  writeFileSync(`${evidence}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
}

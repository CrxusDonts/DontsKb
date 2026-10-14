import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';

const file = process.env.ANDROID_TEST_CONFIG;
if (!file) throw new Error('A dedicated Android test configuration is required.');
const config = JSON.parse(readFileSync(file, 'utf8'));
const db = new URL(config.TEST_DATABASE_URL);
if (
  !['localhost', '127.0.0.1'].includes(db.hostname) ||
  !db.pathname.includes('_android_e2e') ||
  config.APP_ORIGIN !== 'http://127.0.0.1:30380'
) {
  throw new Error('Only the dedicated Android E2E backend is supported.');
}
const serial = process.env.ANDROID_TEST_SERIAL ?? 'emulator-5580';
if (!serial.startsWith('emulator-')) throw new Error('This check is restricted to the dedicated emulator.');
const packageName = 'com.ddonts.dontskb.mobile.debug';
const adb = (...args: string[]) =>
  execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
const evidence = process.env.ANDROID_TEST_EVIDENCE ?? '/private/tmp/dontskb-android-update-evidence';
mkdirSync(evidence, { recursive: true });
adb('reverse', 'tcp:30380', 'tcp:30380');
adb('shell', 'am', 'start', '-n', `${packageName}/com.ddonts.dontskb.mobile.MainActivity`);
let pid = '';
await expect
  .poll(
    () => {
      try {
        pid = adb('shell', 'pidof', packageName).split(' ')[0]!;
        return /^\d+$/.test(pid) && adb('shell', 'cat', '/proc/net/unix').includes(`webview_devtools_remote_${pid}`);
      } catch {
        return false;
      }
    },
    { timeout: 30000 },
  )
  .toBe(true);
adb('forward', 'tcp:9230', `localabstract:webview_devtools_remote_${pid}`);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9230');
try {
  const page = browser.contexts()[0]!.pages()[0]!;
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
      throw new Error('Dedicated Android login fields could not be filled.');
    }
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible({ timeout: 30000 });
  }
  await page.goto('http://tauri.localhost/settings');
  await expect(page.getByRole('heading', { name: '应用更新', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('当前版本 0.1.2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '检查更新', exact: true }).click();
  await expect(page.getByText('已是最新版本', { exact: true })).toBeVisible({ timeout: 60000 });
  const state = await page.evaluate(async () => {
    const native = (
      window as unknown as Window & { __TAURI_INTERNALS__: { invoke: (name: string) => Promise<unknown> } }
    ).__TAURI_INTERNALS__;
    return native.invoke('mobile_update_status');
  });
  writeFileSync(
    `${evidence}/current.json`,
    JSON.stringify({ android: adb('shell', 'getprop', 'ro.build.version.release'), state }, null, 2) + '\n',
  );
  writeFileSync(
    `${evidence}/settings-update.png`,
    execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 32 * 1024 * 1024 }),
  );
  console.log(
    'Android 17 WebView: installed package version, manual public Android release check, current state and settings UI passed.',
  );
} finally {
  await browser.close();
  adb('forward', '--remove', 'tcp:9230');
}

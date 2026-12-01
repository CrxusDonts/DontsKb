import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { expectBearerWithoutCookie } from '../tests/e2e/support/credential-safe-assertions.ts';

const expect = playwrightExpect.configure({ timeout: 25000 });
const origin = process.env.DONTS_TEST_ORIGIN,
  evidence = process.env.DONTS_TEST_EVIDENCE;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(evidence);
const fixture = JSON.parse(process.env.DONTS_TEST_HISTORY);
const shots = join(evidence, 'screenshots');
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage(),
  checks = [],
  errors = [];
page.on('pageerror', e => errors.push(e.name));
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/v1/agent/')) {
    expectBearerWithoutCookie(request.headers());
    assert.ok(!url.searchParams.has('token') && !url.searchParams.has('access_token'));
  }
});
async function call(path, body) {
  return page.evaluate(
    async ({ path, body }) => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      const r = await authenticatedFetch(
        '/api/v1/agent/' + path,
        body === undefined
          ? {}
          : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      );
      if (!r.ok) throw new Error('Acceptance HTTP ' + r.status);
      return (await r.json()).data;
    },
    { path, body },
  );
}
async function shot(name) {
  await page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' });
}
const card = id => page.locator(`[data-proposal-id="${id}"]`);
const task = id => page.locator(`[data-row-key="${id}"]`);
async function openHistory() {
  const history = page.getByRole('navigation', { name: 'Agent 会话', exact: true });
  if (page.viewportSize().width >= 768) return history;
  const dialog = page.getByRole('dialog', { name: '会话历史', exact: true });
  if (!(await dialog.isVisible())) {
    await page.getByRole('button', { name: '会话历史', exact: true }).click();
  }
  await expect(dialog).toBeVisible();
  return dialog.getByRole('navigation', { name: 'Agent 会话', exact: true });
}
async function composerVisible() {
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}
try {
  await page.goto(origin + '/login?redirect=%2Fagent');
  await page.getByLabel('用户名', { exact: true }).fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(value => {
    const input = document.querySelector('#login-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname != '/login');
  await page.goto(origin + '/agent?c=' + fixture.ordinary);
  await composerVisible();
  const nav = await openHistory();
  await expect(nav.getByRole('group', { name: '筛选会话' })).toHaveCount(0);
  await nav.getByRole('button', { name: '2 项待你确认', exact: true }).click();
  const item = page.getByRole('menuitem').filter({ hasText: '历史定位条目 1' });
  await expect(item).toHaveCount(1);
  await item.click();
  const chosen = fixture.proposals[1];
  await expect(page).toHaveURL(
    url =>
      url.searchParams.get('c') === fixture.conversation &&
      url.searchParams.get('task') === fixture.task &&
      url.searchParams.get('proposal') === chosen,
  );
  await expect(card(chosen)).toBeFocused();
  await expect(card(chosen)).toBeInViewport({ ratio: 1 });
  assert.equal((await call('proposals/' + chosen)).proposal.status, 'pending');
  await shot('history-desktop-light');
  await page.getByRole('textbox', { name: '给 Agent 发送消息' }).focus();
  await (await openHistory()).getByRole('button', { name: '2 项待你确认' }).click();
  await page.getByRole('menuitem').filter({ hasText: '历史定位条目 1' }).click();
  await expect(card(chosen)).toBeFocused();
  await page.reload();
  await expect(card(chosen)).toBeFocused();
  const plain = (await call('conversations')).find(c => c.id === fixture.ordinary);
  await (await openHistory()).getByRole('button', { name: plain.title, exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('c') === fixture.ordinary && !url.searchParams.has('task'));
  await page.goBack();
  await expect(card(chosen)).toBeFocused();
  checks.push(
    'real list target -> cross-conversation exact approval URL/focus/scroll; repeated click and reload preserve target without approval side effects',
  );
  // Target an older long task, not the latest pending task; loading must not pull us back to the tail.
  await page.goto(origin + `/agent?c=${fixture.conversation}&task=${fixture.firstTask}`);
  await expect(task(fixture.firstTask)).toBeFocused();
  await expect(task(fixture.firstTask)).toBeInViewport();
  await shot('history-long-task');
  const position = await page.getByRole('log').evaluate(el => el.scrollTop);
  await page.waitForTimeout(350);
  assert.equal(await page.getByRole('log').evaluate(el => el.scrollTop), position);
  await page.getByRole('button', { name: '回到最新', exact: true }).click();
  await expect(page).toHaveURL(url => !url.searchParams.has('task'));
  checks.push('older long task stays anchored; explicit return-to-latest clears the location');
  // Plain title selection intentionally has no task/proposal target.
  const list = await call('conversations'),
    ordinary = list.find(c => c.id === fixture.ordinary);
  await (await openHistory()).getByRole('button', { name: ordinary.title, exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('c') === fixture.ordinary && !url.searchParams.has('task'));
  await page.goBack();
  await expect(page).toHaveURL(url => url.searchParams.get('c') === fixture.conversation);
  checks.push('title navigation opens ordinary conversation; browser history restores the preceding conversation');
  for (const [name, width, theme] of [
    ['history-desktop-dark', 1440, 'dark'],
    ['history-mobile-light', 390, 'light'],
    ['history-mobile-dark', 390, 'dark'],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    const history = await openHistory();
    await history.getByRole('button', { name: '2 项待你确认' }).click();
    await page.getByRole('menuitem').filter({ hasText: '历史定位条目 0' }).click();
    await expect(card(fixture.proposals[0])).toBeFocused();
    await expect(page.getByRole('dialog', { name: '会话历史', exact: true })).toHaveCount(0);
    await expect(card(fixture.proposals[0])).toBeInViewport({ ratio: 1 });
    await composerVisible();
    await shot(name);
  }
  checks.push(
    'desktop/mobile light/dark; history dialog closes before exact approval focus, no horizontal overflow, composer remains available',
  );
  await card(fixture.proposals[0]).getByRole('button', { name: '保存到收集箱', exact: true }).click();
  await expect(card(fixture.proposals[0])).toHaveAttribute('data-state', 'applied');
  await (await openHistory()).getByRole('button', { name: '1 项待你确认', exact: true }).click();
  await expect(card(chosen)).toBeFocused();
  await card(chosen).getByRole('button', { name: '拒绝', exact: true }).click();
  await expect(card(chosen)).toHaveAttribute('data-state', 'rejected');
  const receipt = (await call('proposals/' + fixture.proposals[0])).proposal.receipt;
  assert.equal(receipt.action, 'capture_note');
  assert.ok(receipt.targetId && receipt.resultHash);
  await expect
    .poll(
      async () =>
        (await call('conversations'))
          .find(c => c.id === fixture.conversation)
          .attention.filter(a => a.kind === 'approval').length,
    )
    .toBe(0);
  await page.goto(origin + `/agent?c=${fixture.conversation}&task=${fixture.task}&proposal=${chosen}`);
  await expect(card(chosen)).toBeFocused();
  await expect(page.getByText('这项审批已处理，已定位到原记录。')).toBeVisible();
  await shot('history-resolved-approval');
  checks.push(
    'actual confirm creates authoritative capture receipt and reduces hints to one; reject invalidates remaining pending work without removing committed receipt; old URL opens original resolved card',
  );
  await page.goto(origin + `/agent?c=${fixture.conversation}&task=${fixture.task}&proposal=missing`);
  await expect(page.getByText('这项审批已不可用，请查看任务中的最新记录。')).toBeVisible();
  await shot('history-missing-target');
  await page.getByRole('button', { name: '返回会话', exact: true }).click();
  await expect(page).toHaveURL(url => !url.searchParams.has('proposal'));
  // 故意放慢输出，方便检查运行中和排队状态。
  await page.setViewportSize({ width: 1440, height: 1000 });
  const slow = (
    await call(`conversations/${fixture.ordinary}/messages`, {
      operationId: crypto.randomUUID(),
      content: 'SLOW HISTORY_CONTROLLED 历史定位运行任务',
      action: 'new_task',
      rework: false,
    })
  ).task;
  const queued = (
    await call(`conversations/${fixture.ordinary}/messages`, {
      operationId: crypto.randomUUID(),
      content: '排队中的历史定位任务',
      action: 'new_task',
      rework: false,
    })
  ).task;
  await page.goto(origin + '/agent?c=' + fixture.conversation);
  const history = await openHistory();
  await history.getByRole('button', { name: '1 项处理中，1 项排队中', exact: true }).click();
  await page.getByRole('menuitem').filter({ hasText: '排队中的历史定位任务' }).click();
  const queue = page.getByRole('region', { name: '待处理任务' });
  const queuedRow = queue.getByRole('listitem', { name: '排队中的历史定位任务' });
  await expect(queuedRow).toHaveAttribute('data-row-key', queued.id);
  await expect(queuedRow).toBeFocused();
  const active = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await active.focus();
  await expect
    .poll(
      async () =>
        (await call(`conversations/${fixture.ordinary}/snapshot`)).tasks.find(t => t.id === slow.id).currentText
          ?.length ?? 0,
    )
    .toBeGreaterThan(0);
  await expect(task(slow.id)).toContainText('等待中的合约片段。');
  await expect(active).toBeFocused();
  await shot('history-running-task');
  checks.push(
    'real queued/running target menu selects exact queued task; authenticated SSE does not steal composer focus; missing link gives recoverable status',
  );
  // Kill only this run's Java process, then delay only the real snapshot request.
  // Existing messages remain readable through both the error and retry lifecycle.
  assert.equal(new URL(fixture.backendControlOrigin).hostname, '127.0.0.1');
  assert.equal((await fetch(fixture.backendControlOrigin + '/stop', { method: 'POST' })).status, 204);
  const stoppedAt = performance.now();
  // A half-open proxy may retain the reader until the product's 30-second watchdog fires.
  await expect(page.getByRole('alert').filter({ hasText: '连接中断，正在重连。' })).toBeVisible({ timeout: 45000 });
  const disconnectDetectionMs = Math.round(performance.now() - stoppedAt);
  await expect(task(slow.id)).toContainText('等待中的合约片段。');
  await shot('history-disconnected-mobile-dark');
  let releaseSnapshot;
  const snapshotGate = new Promise(resolve => {
    releaseSnapshot = resolve;
  });
  const snapshotPath = '**/api/v1/agent/conversations/' + fixture.ordinary + '/snapshot';
  await page.route(snapshotPath, async route => {
    await snapshotGate;
    await route.continue();
  });
  assert.equal((await fetch(fixture.backendControlOrigin + '/start', { method: 'POST' })).status, 204);
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('status', { name: '正在连接对话' })).toBeVisible();
  await expect(task(slow.id)).toContainText('等待中的合约片段。');
  await shot('history-reconnecting-mobile-dark');
  releaseSnapshot();
  await expect(page.getByRole('status', { name: '正在连接对话' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.unroute(snapshotPath);
  assert.equal((await fetch(fixture.modelControlOrigin + '/__test/history-release')).status, 204);
  checks.push(
    'owned Java JVM killed/restarted, retained committed messages, kit retry and reconnect activity before the actual snapshot returns',
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, 'history-browser-report.json'),
    JSON.stringify(
      {
        checks,
        realJava: true,
        syntheticModel: true,
        interceptedApi: true,
        fabricatedBusinessResponses: false,
        disconnectDetectionMs,
        faultInjection: 'owned JVM restart and delay of the actual snapshot request only',
        physicalImeVerified: false,
      },
      null,
      2,
    ) + '\n',
  );
} catch (error) {
  if (new URL(page.url()).pathname !== '/login') await shot('history-failure');
  throw error;
} finally {
  if (fixture.modelControlOrigin) await fetch(fixture.modelControlOrigin + '/__test/history-release').catch(() => {});
  await browser.close();
}

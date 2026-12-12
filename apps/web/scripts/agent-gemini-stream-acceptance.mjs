import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, expect as playwrightExpect } from '@playwright/test';

const { DONTS_TEST_ORIGIN: origin, DONTS_TEST_CONVERSATION: conversation, DONTS_TEST_EVIDENCE: evidence } = process.env;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(conversation && evidence);
const expect = playwrightExpect.configure({ timeout: 30_000 });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
const checks = [];
page.on('pageerror', error => errors.push(error.message));

async function send(goal) {
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  const response = page.waitForResponse(value => {
    const url = new URL(value.url());
    return (
      url.origin === origin &&
      url.pathname === '/api/v1/agent/conversations/' + conversation + '/messages' &&
      value.request().method() === 'POST'
    );
  });
  await input.fill(goal);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const accepted = await response;
  const { code, data } = await accepted.json();
  assert.ok(accepted.ok(), `Agent rejected new task with HTTP ${accepted.status()} (${code})`);
  assert.equal(data.resolution, 'task_created');
  return page.getByRole('log').locator(`[data-row-key="${data.task.id}"]`);
}

try {
  await page.goto(new URL('/login', origin).href);
  await page.getByLabel('用户名').fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).fill(process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(new URL('/agent?c=' + encodeURIComponent(conversation), origin).href);

  const automatic = await send('核对隔离资料，直接回答它们的共同主题。');
  await expect(automatic).toHaveAttribute('data-state', 'completed');
  await expect(automatic.getByLabel('Agent 回答')).toHaveText('三份隔离资料的共同主题是校对工作。');
  checks.push('web completed the interrupted task without any user resume');

  const paused = await send('整理一份简短的工作笔记。');
  const banner = paused.locator('[data-slot="task-banner"]');
  const reason = banner.getByText('模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。', { exact: true });
  await expect(paused).toHaveAttribute('data-state', 'blocked');
  checks.push('web admitted two consecutive requests without refreshing an initially unbound conversation');
  await expect(reason).toBeVisible();
  await page.reload();
  await expect(reason).toBeVisible();

  const followup = await send('请用一句话解释什么是校对。');
  await expect(followup).toHaveAttribute('data-state', 'completed');
  await expect(followup.getByLabel('Agent 回答')).toHaveText('校对是检查并修正文字差错。');
  await expect(paused).toHaveAttribute('data-state', 'blocked');
  checks.push('web accepted and completed a new question while the previous task remained blocked');
  await page.screenshot({ path: join(evidence, 'gemini-new-answer-with-paused-task.png') });

  await banner.getByRole('button', { name: '继续任务' }).click();
  await expect(paused).toHaveAttribute('data-state', 'completed');
  await expect(paused.getByLabel('Agent 回答')).toHaveText('工作笔记已整理完毕。');
  await expect(followup.getByLabel('Agent 回答')).toHaveText('校对是检查并修正文字差错。');
  await page.reload();
  await expect(paused).toHaveAttribute('data-state', 'completed');
  await expect(followup).toHaveAttribute('data-state', 'completed');
  checks.push('web resumed the old task independently and reload retained both replies');
  await page.screenshot({ path: join(evidence, 'gemini-both-answers.png') });
  const disconnected = await send('记录模型断流后的恢复结果。');
  const disconnectedBanner = disconnected.locator('[data-slot="task-banner"]');
  await expect(disconnected).toHaveAttribute('data-state', 'blocked');
  await expect(
    disconnectedBanner.getByText('模型连接在回复完成前中断。已完成的工作已保留。', { exact: true }),
  ).toBeVisible();
  const next = await send('用一句话解释什么是摘要。');
  await expect(next.getByLabel('Agent 回答')).toHaveText('摘要是对要点的简短归纳。');
  await expect(disconnected).toHaveAttribute('data-state', 'blocked');
  await disconnectedBanner.getByRole('button', { name: '继续任务' }).click();
  await expect(disconnected).toHaveAttribute('data-state', 'completed');
  await expect(disconnected.getByLabel('Agent 回答')).toHaveText('已从断流中恢复。');
  const offline = await browser.newContext({ offline: true });
  try {
    const chart = await offline.newPage();
    for (const folder of ['direct', 'skeleton', 'scripted']) {
      for (const [topic, perSource] of [
        ['审核', 2],
        ['通过', 1],
        ['待复查', 1],
      ]) {
        await chart.goto(pathToFileURL(join(evidence, folder, topic + '.html')).href);
        await expect(chart.getByRole('heading', { name: topic })).toBeVisible();
        const graph = chart.getByRole('img', { name: topic });
        await expect(graph).toBeVisible();
        await expect(chart.getByText(`合计 ${91 * perSource} 项`)).toBeVisible();
        const counts = Array.from(
          { length: 13 },
          (_, i) => `S${String(i + 1).padStart(2, '0')}: ${(i + 1) * perSource}`,
        );
        assert.deepEqual(
          await graph.locator('rect').evaluateAll(bars => bars.map(bar => bar.getAttribute('aria-label'))),
          counts,
        );
      }
    }
    checks.push('Chromium offline opened three independent HTML charts from 13 sources in all three local strategies');
  } finally {
    await offline.close();
  }
  assert.deepEqual(errors, []);
  checks.push('unterminated model stream displayed its own blocker; the next task and manual resume both completed');
  await writeFile(join(evidence, 'gemini-browser-report.json'), JSON.stringify({ checks }, null, 2));
  console.log('Gemini stream browser acceptance passed: ' + checks.join('; '));
} finally {
  await browser.close();
}

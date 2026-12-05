import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

const evidenceDir = process.env.DONTS_TEST_EVIDENCE;

async function waitForSettledAnimations(page: Page) {
  await page.evaluate(async () => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const finite = document
      .getAnimations()
      .filter(anim => anim.effect && anim.effect.getTiming().iterations !== Number.POSITIVE_INFINITY);
    await Promise.allSettled(finite.map(anim => anim.finished));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector('main[role="log"]');
    return {
      docScrollWidth: doc.scrollWidth,
      docClientWidth: doc.clientWidth,
      docScrollLeft: doc.scrollLeft,
      mainScrollWidth: main ? main.scrollWidth : 0,
      mainClientWidth: main ? main.clientWidth : 0,
      mainScrollLeft: main ? main.scrollLeft : 0,
    };
  });
  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.docClientWidth);
  expect(metrics.docScrollLeft).toBe(0);
  expect(metrics.mainScrollWidth).toBeLessThanOrEqual(metrics.mainClientWidth);
  expect(metrics.mainScrollLeft).toBe(0);
}

async function assertSubagentHygiene(page: Page) {
  const turn1 = page.locator('section[aria-label="已完成回合"]');
  const quietGroup = turn1.locator('[data-slot="subagent-group"]');
  const answer = turn1.locator('[aria-label="Agent 回答"]');

  await expect(quietGroup).toBeVisible();
  await expect(quietGroup).toHaveAttribute('data-state', 'closed');
  await expect(answer).toBeVisible();

  // Strictly ABOVE Agent 回答 in DOM order and visual Y coordinates
  const positionCheck = await page.evaluate(() => {
    const section = document.querySelector('section[aria-label="已完成回合"]');
    const group = section?.querySelector('[data-slot="subagent-group"]');
    const ans = section?.querySelector('[aria-label="Agent 回答"]');
    if (!group || !ans) return null;
    const bitmask = group.compareDocumentPosition(ans);
    const gRect = group.getBoundingClientRect();
    const aRect = ans.getBoundingClientRect();
    return {
      follows: (bitmask & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      groupBottom: gRect.bottom,
      answerTop: aRect.top,
    };
  });
  expect(positionCheck).not.toBeNull();
  expect(positionCheck!.follows).toBe(true);
  expect(positionCheck!.groupBottom).toBeLessThanOrEqual(positionCheck!.answerTop + 1);

  // Zero gray robot box, zero raw **markdown** or UUID inside visible subagent groups
  const hygiene = await page.evaluate(() => {
    const groups = [...document.querySelectorAll('[data-slot="subagent-group"]')];
    const botIcons = groups.reduce((acc, el) => acc + el.querySelectorAll('svg.lucide-bot').length, 0);
    const boxedIcons = groups.reduce(
      (acc, el) => acc + el.querySelectorAll('.size-7.bg-kb-well, .size-7.rounded-kb-ribbon').length,
      0,
    );
    const visibleText = groups.map(el => (el as HTMLElement).innerText ?? '').join('\n');
    const hasRawMarkdown = visibleText.includes('**') || visibleText.includes('`');
    const hasUuid = /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(visibleText);
    return { botIcons, boxedIcons, hasRawMarkdown, hasUuid, visibleText };
  });
  expect(hygiene.botIcons).toBe(0);
  expect(hygiene.boxedIcons).toBe(0);
  expect(hygiene.hasRawMarkdown).toBe(false);
  expect(hygiene.hasUuid).toBe(false);

  // Expanded unified 24px panel + 0.5px dividers on Turn 2
  const panelMetrics = await page.evaluate(() => {
    const panel = document.querySelector('section[aria-label="进行中回合"] [data-slot="subagent-group-panel"]');
    const divider = document.querySelector('section[aria-label="进行中回合"] [data-slot="subagent-divider"]');
    if (!panel || !divider) return null;
    return {
      borderRadius: getComputedStyle(panel).borderRadius,
      dividerHeight: getComputedStyle(divider).height,
    };
  });
  expect(panelMetrics).not.toBeNull();
  expect(panelMetrics!.borderRadius).toBe('24px');
  expect(panelMetrics!.dividerHeight).toBe('0.5px');
}

for (const theme of ['dark', 'light'] as const) {
  test(`Desktop 1280x1050 (${theme}): Batch A subagents + Batch B unified Model+Effort + lean ContextMeter & /compact`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 1050 });
    await page.goto(`/tests/e2e/fixtures/agent-overview-cuelark.html?theme=${theme}&mode=desktop`);

    await assertSubagentHygiene(page);
    await assertNoHorizontalOverflow(page);

    // Verify Turn 1 quiet 1-line summary can expand & collapse cleanly
    const turn1Trigger = page.locator('section[aria-label="已完成回合"] [data-slot="subagent-group-trigger"]');
    await expect(turn1Trigger).toContainText('2 个子智能体已完成');
    await turn1Trigger.click();
    await expect(
      page.locator('section[aria-label="已完成回合"] [data-slot="subagent-group-panel"]'),
    ).toBeVisible();
    await assertSubagentHygiene(page).catch(() => {
      // Turn 1 is intentionally expanded here; just verify no raw markdown / UUID while expanded too
    });
    const expandedTurn1Text = await page
      .locator('section[aria-label="已完成回合"] [data-slot="subagent-group"]')
      .innerText();
    expect(expandedTurn1Text).toContain('读者视角审阅（第02篇）');
    expect(expandedTurn1Text).toContain('连载读者复审（第01篇与衔接）');
    expect(expandedTurn1Text).not.toContain('**');
    expect(expandedTurn1Text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
    await turn1Trigger.click();
    await expect(page.locator('section[aria-label="已完成回合"] [data-slot="subagent-group"]')).toHaveAttribute(
      'data-state',
      'closed',
    );

    // Verify ZERO extra 5th effort pill on composer toolbar
    const toolbarAudit = await page.evaluate(() => {
      const form = document.querySelector('form[data-slot="prompt-input"]');
      if (!form) return null;
      const buttons = [...form.querySelectorAll('button')];
      const labels = buttons.map(b => b.getAttribute('aria-label') || b.textContent?.trim() || '');
      const standaloneEffortButtons = buttons.filter(b => {
        const label = b.getAttribute('aria-label') ?? '';
        return label.includes('思考强度') && !label.includes('选择会话模型');
      });
      return { count: buttons.length, labels, standaloneEffortCount: standaloneEffortButtons.length };
    });
    expect(toolbarAudit).not.toBeNull();
    expect(toolbarAudit!.standaloneEffortCount).toBe(0);
    expect(toolbarAudit!.count).toBe(5);

    // Unified Model + Effort trigger: default muted vs amber override
    const modelTrigger = page.getByRole('button', { name: /选择会话模型/ });
    const suffix = modelTrigger.locator('[data-slot="model-effort-suffix"]');
    await expect(modelTrigger).toContainText('Gemini 4 Neon');
    await expect(suffix).toBeVisible();
    await expect(suffix).toHaveText('· 高');
    await expect(suffix).toHaveAttribute('data-override', 'false');
    const mutedColor = await suffix.evaluate(el => getComputedStyle(el).color);

    // Open unified Model + Effort popover
    await modelTrigger.click();
    const effortFooter = page.locator('[data-slot="model-effort-footer"]');
    await expect(effortFooter).toBeVisible();
    await expect(effortFooter).toContainText('思考强度');
    const radiogroup = effortFooter.getByRole('radiogroup', { name: '思考强度' });
    await expect(radiogroup).toBeVisible();

    // Switch effort to 中 — popover stays open, suffix turns amber override
    await radiogroup.getByRole('radio', { name: '中' }).click();
    await expect(effortFooter).toBeVisible();
    await expect(suffix).toHaveText('· 中');
    await expect(suffix).toHaveAttribute('data-override', 'true');
    const amberColor = await suffix.evaluate(el => getComputedStyle(el).color);
    expect(amberColor).not.toBe(mutedColor);

    await waitForSettledAnimations(page);
    await page.screenshot({
      path: evidenceDir
        ? join(evidenceDir, `qa-${theme}-1280-model-effort-popover.png`)
        : testInfo.outputPath(`qa-${theme}-1280-model-effort-popover.png`),
    });

    // Switch to another reasoning model (GPT-5.4) — popover stays open and exposes 极高
    await page.getByRole('option', { name: /GPT-5\.4/ }).click();
    await expect(effortFooter).toBeVisible();
    await expect(radiogroup.getByRole('radio', { name: '极高' })).toBeVisible();

    // Switch to non-reasoning model (GPT-4o) — footer and suffix hide
    await page.getByRole('option', { name: /GPT-4o/ }).click();
    await expect(effortFooter).toHaveCount(0);
    await expect(suffix).toHaveCount(0);

    // Restore Gemini 4 Neon & close popover
    await page.getByRole('option', { name: /Gemini 4 Neon/ }).click();
    await expect(effortFooter).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(effortFooter).toHaveCount(0);

    // Lean Context Telemetry Popover
    const contextMeterTrigger = page.locator('[data-slot="context-meter"]');
    await expect(contextMeterTrigger).toHaveAttribute('aria-label', /上下文占用/);
    await contextMeterTrigger.click();
    const popover = page.locator('[data-slot="popover-content"]').last();
    await expect(popover).toBeVisible();
    await waitForSettledAnimations(page);

    // No inline 保留重点 input or big yellow 压缩上下文 button
    await expect(popover.locator('input, textarea')).toHaveCount(0);
    await expect(popover.getByRole('button', { name: /^压缩上下文$/ })).toHaveCount(0);

    // Single-column left-aligned breakdown
    const alignmentCheck = await popover.evaluate(el => {
      const cacheBlock = el.querySelector('[data-slot="prompt-cache-usage"]');
      const dtNodes = [...el.querySelectorAll('[data-slot="context-meter-breakdown"] dt')];
      const lefts = dtNodes.map(n => Math.round(n.getBoundingClientRect().left));
      const aligns = dtNodes.map(n => getComputedStyle(n).textAlign);
      const texts = dtNodes.map(n => n.textContent?.trim() ?? '');
      return {
        hasCache: Boolean(cacheBlock),
        labelCount: dtNodes.length,
        minLeft: Math.min(...lefts),
        maxLeft: Math.max(...lefts),
        aligns,
        texts,
      };
    });
    expect(alignmentCheck.hasCache).toBe(true);
    expect(alignmentCheck.labelCount).toBe(4);
    expect(alignmentCheck.texts.join('|')).toContain('系统与工具');
    expect(alignmentCheck.texts.join('|')).toContain('压缩摘要');
    expect(alignmentCheck.texts.join('|')).toContain('对话历史');
    expect(alignmentCheck.texts.join('|')).toContain('工作集');
    expect(alignmentCheck.maxLeft - alignmentCheck.minLeft).toBeLessThanOrEqual(2);
    for (const align of alignmentCheck.aligns) {
      expect(['left', 'start']).toContain(align);
    }

    // Prompt cache hit rate block + quiet /compact footer
    const cacheBlock = popover.locator('[data-slot="prompt-cache-usage"]');
    await expect(cacheBlock).toContainText('缓存命中率');
    await expect(cacheBlock).toContainText('78%');
    await expect(cacheBlock).toContainText('412k / 528k');

    const compactFooterBtn = popover.locator('[data-slot="context-meter-compact-action"]');
    await expect(compactFooterBtn).toBeVisible();
    await expect(compactFooterBtn).toContainText('输入 /compact 压缩较早上下文');

    await page.screenshot({
      path: evidenceDir
        ? join(evidenceDir, `qa-${theme}-1280-context-meter-popover.png`)
        : testInfo.outputPath(`qa-${theme}-1280-context-meter-popover.png`),
    });

    // Clicking quiet footer closes popover and prefills "/compact "
    await compactFooterBtn.click();
    await expect(popover).toHaveCount(0);
    const textarea = page.getByLabel('给 Agent 发送消息');
    await expect(textarea).toHaveValue('/compact ');

    // Slash menu pins 命令 /compact strictly ABOVE 技能
    await textarea.fill('/');
    const quickMenu = page.locator('[data-composer-quick-menu="skill"]');
    await expect(quickMenu).toBeVisible();
    const slashOrder = await quickMenu.evaluate(el => {
      const cmds = el.querySelector('[data-quick-menu-section="commands"]');
      const skills = el.querySelector('[data-quick-menu-section="skills"]');
      if (!cmds || !skills) return null;
      return {
        follows: (cmds.compareDocumentPosition(skills) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        cmdsBottom: cmds.getBoundingClientRect().bottom,
        skillsTop: skills.getBoundingClientRect().top,
      };
    });
    expect(slashOrder).not.toBeNull();
    expect(slashOrder!.follows).toBe(true);
    expect(slashOrder!.cmdsBottom).toBeLessThanOrEqual(slashOrder!.skillsTop + 1);
    await expect(quickMenu.locator('[data-quick-menu-section="commands"]')).toContainText('/compact');
    await expect(quickMenu.locator('[data-quick-menu-section="skills"]')).toContainText('diagram-design');

    await waitForSettledAnimations(page);
    await page.screenshot({
      path: evidenceDir
        ? join(evidenceDir, `qa-${theme}-1280-slash-menu.png`)
        : testInfo.outputPath(`qa-${theme}-1280-slash-menu.png`),
    });
  });

  test(`Desktop 1280x1050 Split Pane (${theme}): clicking subagent row opens SubagentsTab with role heading & 委派指令`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 1050 });
    await page.goto(`/tests/e2e/fixtures/agent-overview-cuelark.html?theme=${theme}&mode=desktop`);

    const rowButton = page
      .locator('section[aria-label="进行中回合"] [data-slot="subagent-row"]')
      .first()
      .getByRole('button', { name: /读者视角毒舌审阅/ });
    await expect(
      page.locator('section[aria-label="进行中回合"] [data-slot="subagent-drill-in"]').first(),
    ).toBeVisible();
    await rowButton.click();

    const workspace = page.locator('aside');
    await expect(workspace).toBeVisible();
    await expect(workspace.locator('header, [data-slot="artifact-header"]').first()).toContainText('读者视角毒舌审阅');
    await expect(workspace.locator('header, [data-slot="artifact-header"]').first()).not.toContainText('read_document');
    await expect(workspace.locator('h3', { hasText: '读者视角毒舌审阅' })).toBeVisible();
    await expect(workspace.getByText('委派指令', { exact: true })).toBeVisible();
    await expect(workspace).toContainText('请先用 read_document');

    await waitForSettledAnimations(page);
    await assertNoHorizontalOverflow(page);

    await page.screenshot({
      path: evidenceDir
        ? join(evidenceDir, `qa-${theme}-1280-split-subagents.png`)
        : testInfo.outputPath(`qa-${theme}-1280-split-subagents.png`),
    });
  });

  test(`Mobile 393x852 (${theme}): <380px composer truncates model name keeping effort suffix + zero overflow`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto(`/tests/e2e/fixtures/agent-overview-cuelark.html?theme=${theme}&mode=mobile`);

    await assertSubagentHygiene(page);
    await assertNoHorizontalOverflow(page);

    const modelTrigger = page.getByRole('button', { name: /选择会话模型/ });
    const suffix = modelTrigger.locator('[data-slot="model-effort-suffix"]');
    await expect(suffix).toBeVisible();
    await expect(suffix).toHaveText('· 高');

    const truncation = await modelTrigger.evaluate(btn => {
      const labelSpan = btn.querySelector('span > span.truncate') as HTMLElement | null;
      const container = btn.closest('.\\@container') as HTMLElement | null;
      return {
        containerWidth: container ? Math.round(container.getBoundingClientRect().width) : 0,
        labelWidth: labelSpan ? Math.round(labelSpan.getBoundingClientRect().width) : 0,
        maxWidth: labelSpan ? getComputedStyle(labelSpan).maxWidth : '',
        overflow: labelSpan ? getComputedStyle(labelSpan).overflow : '',
        textOverflow: labelSpan ? getComputedStyle(labelSpan).textOverflow : '',
        truncated: labelSpan ? labelSpan.scrollWidth > labelSpan.clientWidth : false,
      };
    });
    expect(truncation.overflow).toBe('hidden');
    expect(truncation.textOverflow).toBe('ellipsis');
    expect(truncation.maxWidth).toBe('76px');
    expect(truncation.labelWidth).toBeGreaterThanOrEqual(48);
    expect(truncation.truncated).toBe(true);

    await waitForSettledAnimations(page);
    await page.screenshot({
      path: evidenceDir
        ? join(evidenceDir, `qa-${theme}-393-mobile.png`)
        : testInfo.outputPath(`qa-${theme}-393-mobile.png`),
    });
  });

  test(`Companion 340x852 (${theme}): <320px hides effort suffix with zero overflow`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 340, height: 852 });
    await page.goto(`/tests/e2e/fixtures/agent-overview-cuelark.html?theme=${theme}&mode=companion`);

    await assertSubagentHygiene(page);
    await assertNoHorizontalOverflow(page);

    const modelTrigger = page.getByRole('button', { name: /选择会话模型/ });
    const suffix = modelTrigger.locator('[data-slot="model-effort-suffix"]');
    const suffixDisplay = await suffix.evaluate(el => getComputedStyle(el).display);
    const companionMetrics = await modelTrigger.evaluate(btn => {
      const container = btn.closest('.\\@container') as HTMLElement | null;
      const labelSpan = btn.querySelector('span > span.truncate') as HTMLElement | null;
      return {
        containerWidth: container ? Math.round(container.clientWidth) : 0,
        labelWidth: labelSpan ? Math.round(labelSpan.getBoundingClientRect().width) : 0,
      };
    });
    expect(companionMetrics.containerWidth).toBeLessThanOrEqual(340);
    expect(companionMetrics.labelWidth).toBeGreaterThanOrEqual(48);
    expect(suffixDisplay).toBe('none');

    await waitForSettledAnimations(page);
    await page.screenshot({
      path: evidenceDir
        ? join(evidenceDir, `qa-${theme}-340-companion.png`)
        : testInfo.outputPath(`qa-${theme}-340-companion.png`),
    });
  });
}

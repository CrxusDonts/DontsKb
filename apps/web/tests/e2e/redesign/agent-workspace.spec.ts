import type { BackendComponents } from '@dontskb/api-client';
import { expect, type Page, test } from '@playwright/test';

const convId = '11200000-0000-4000-8000-000000000001';
const ownerId = '11200000-0000-4000-8000-000000000002';
const docId = '11200000-0000-4000-8000-000000000003';
const htmlAssetId = '11200000-0000-4000-8000-000000000010';
const csvAssetId = '11200000-0000-4000-8000-000000000011';
const uploadedAssetId = '11200000-0000-4000-8000-000000000012';
const pngAssetId = '11200000-0000-4000-8000-000000000013';
const taskId = '11200000-0000-4000-8000-000000000020';
const csvOutputName = '季度区域营收分析与跨部门复核后正式提交的汇总文件-summary.csv';
const htmlOutputId = '11200000-0000-4000-8000-000000000021';
const pngOutputId = '11200000-0000-4000-8000-000000000023';
const proposalId = '11200000-0000-4000-8000-000000000030';
const anotherConversationId = '11200000-0000-4000-8000-000000000040';

const htmlBytes = new TextEncoder().encode(
  '<!doctype html><html><head><link rel="stylesheet" href="https://static.example.test/report.css"></head><body><h1>Q3 Revenue</h1><p>Interactive summary</p></body></html>',
);
const csvBytes = new TextEncoder().encode('region,revenue,growth\nNorth,1200,12%\nSouth,980,8%\n');
const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD9sAAAAASUVORK5CYII=',
  'base64',
);

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function openOutputsViaOverview(page: Page) {
  await page.getByRole('button', { name: /^概览/ }).click();
  const overview = page.getByRole('dialog', { name: '概览' });
  await expect(overview).toBeVisible();
  await overview.getByRole('button', { name: /产物与文件/ }).click();
  await expect(overview).toBeHidden();
}

async function closeWorkspaceViaOverview(page: Page) {
  await page.getByRole('button', { name: /^概览/ }).click();
  const overview = page.getByRole('dialog', { name: '概览' });
  await expect(overview).toBeVisible();
  await overview.getByRole('button', { name: '收起工作区', exact: true }).click();
  await expect(overview).toBeHidden();
}

async function setupWorkspaceFixture(
  page: Page,
  baseURL: string,
  {
    loseFirstMessage,
    staleArticle,
    materials = [],
  }: {
    loseFirstMessage?: boolean;
    staleArticle?: boolean;
    materials?: BackendComponents['schemas']['AgentTask']['materials'];
  } = {},
) {
  const origin = new URL(baseURL).origin;
  const htmlSha = await sha256Hex(htmlBytes);
  const csvSha = await sha256Hex(csvBytes);
  const pngSha = await sha256Hex(pngBytes);
  const submissions: Record<string, unknown>[] = [];
  let targetReads = 0;
  let revision = 7;
  const uploadedBlobs = new Map<string, { fileName: string; contentType: string; size: number; sha256: string }>();

  await page.addInitScript(
    ({ origin, ownerId }) => {
      if (location.origin !== origin) return;
      localStorage.setItem(
        `dontskb:backend:session:v1:${encodeURIComponent(origin)}`,
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          token: 'scripted-workspace-fixture',
          expiresAt: '2099-01-01T00:00:00Z',
          sessionId: 'scripted-session',
          user: { id: ownerId, username: 'fixture' },
        }),
      );
    },
    { origin, ownerId },
  );

  const now = '2026-11-20T00:00:00Z';
  const outputs = [
    {
      id: htmlOutputId,
      relativePath: 'outputs/report.html',
      workspacePath: '/home/user/workspace/outputs/report.html',
      fileName: 'report.html',
      role: 'output',
      contentType: 'text/html',
      size: htmlBytes.byteLength,
      sha256: htmlSha,
      assetId: htmlAssetId,
      sourceKind: 'explicit',
      version: 2,
      parentOutputId: 'out-html-0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'out-csv-1',
      relativePath: `outputs/${csvOutputName}`,
      workspacePath: `/home/user/workspace/outputs/${csvOutputName}`,
      fileName: csvOutputName,
      role: 'output',
      contentType: 'text/csv',
      size: csvBytes.byteLength,
      sha256: csvSha,
      assetId: csvAssetId,
      sourceKind: 'auto_scan',
      version: 1,
      parentOutputId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: pngOutputId,
      relativePath: 'outputs/_preview.png',
      workspacePath: '/home/user/workspace/outputs/_preview.png',
      fileName: '_preview.png',
      role: 'output',
      contentType: 'image/png',
      size: pngBytes.byteLength,
      sha256: pngSha,
      assetId: pngAssetId,
      sourceKind: 'auto_scan',
      version: 3,
      parentOutputId: '11200000-0000-4000-8000-000000000022',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const inputAssets = [
    {
      assetId: csvAssetId,
      fileName: 'summary.csv',
      contentType: 'text/csv',
      size: csvBytes.byteLength,
      sha256: csvSha,
      sandboxPath: 'inputs/files/summary.csv',
    },
  ];
  const proposal = {
    id: proposalId,
    taskId,
    kind: 'document_edit',
    targetId: docId,
    baseRevision: 1,
    goalRevision: 1,
    summary: '更新 Q3 复盘文章',
    digest: 'e'.repeat(64),
    status: 'pending',
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const taskPayload = {
    id: taskId,
    conversationId: convId,
    goal: '分析 summary.csv 并生成 HTML 报告与文章更新建议',
    goalRevision: 1,
    status: 'waiting_confirmation',
    modelId: 'fixture',
    plan: '',
    answer: '已生成交互式 HTML 报告和汇总表，并准备好文章更新提案。',
    toolCalls: 2,
    modelRequests: 1,
    activeMillis: 4500,
    authorization: 1,
    materials,
    proposals: [proposal],
    deliveries: [],
    sandbox: {
      status: 'idle',
      outcome: null,
      resumable: true,
      deadline: null,
      executionStatus: 'succeeded',
      allowInternet: false,
      idleUntil: '2099-01-01T00:05:00Z',
    },
    inputAssets,
    workspaceOutputs: outputs,
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  };

  await page.route('**/upload-target/**', route => route.fulfill({ status: 200, body: '' }));

  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });

    if (/\/conversations\/[^/]+\/schedules$/.test(path)) return json([]);
    if (path === '/api/v1/auth/me') return json({ id: ownerId, username: 'fixture' });
    if (path === '/api/v1/settings/preferences')
      return json({ theme: 'light', documentFont: 'sans', documentWidth: 'standard' });
    if (path === '/api/v1/document-tree') return json([{ id: docId, title: 'Q3 复盘', parentId: null, position: 0 }]);
    if (path === `/api/v1/documents/${docId}`) {
      targetReads++;
      return json({
        id: docId,
        ownerId,
        title: 'Q3 复盘',
        revision,
        createdAt: now,
        updatedAt: now,
        content: {
          schemaVersion: 4,
          editor: {
            type: 'doc',
            content: [{ type: 'paragraph', attrs: { blockId: 'quarterly-report' } }],
          },
        },
      });
    }
    if (path === '/api/v1/agent/context-documents') return json([{ id: docId, title: 'Q3 复盘', snippet: '季度复盘' }]);
    if (path === '/api/v1/search')
      return json({
        items: [
          {
            type: 'document',
            documentId: docId,
            title: 'Q3 复盘',
            sourceBlockId: 'quarterly-report',
            snippet: '季度复盘',
            score: 8,
            matchedBy: 'body',
            updatedAt: now,
          },
        ],
        nextCursor: null,
      });
    if (path === '/api/v1/navigation') return json({ favorites: [], recent: [] });
    if (path === '/api/v1/captures') return json({ items: [], nextCursor: null });
    if (path === '/api/v1/captures/tags') return json({ items: [] });
    if (path === '/api/v1/captures/stats') return json({ total: 0, pinned: 0, archived: 0, trashed: 0 });
    if (path.endsWith('/model-providers'))
      return json({
        revision: 1,
        items: [
          {
            id: 'provider-a',
            name: '测试服务商',
            apiStyle: 'responses',
            baseUrl: 'https://example.test/v1',
            hasApiKey: true,
            revision: 1,
            useProxy: false,
            archived: false,
          },
        ],
      });
    if (path === '/api/v1/agent/model-profiles')
      return json({
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'fixture',
        items: [
          {
            id: 'fixture',
            name: '测试模型',
            revision: 1,
            configurationVersionId: '1',
            providerId: 'provider-a',
            modelName: 'fixture',
            enabled: true,
            archived: false,
            reasoningSummary: false,
            options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
            supportedEfforts: [],
          },
        ],
        nextCursor: null,
      });
    if ([convId, anotherConversationId].some(id => path === `/api/v1/agent/conversations/${id}/model`))
      return json({
        revision: 1,
        selection: {
          source: 'personal',
          profileId: 'fixture',
          expectedRevision: 1,
          expectedModelVersion: '1',
          catalogRevision: 1,
        },
      });
    if (path === '/api/v1/agent/conversations')
      return json([
        { id: convId, title: 'Q3 销售分析', sequence: 0, attention: [], createdAt: now, updatedAt: now },
        { id: anotherConversationId, title: '其他会话', sequence: 0, attention: [], createdAt: now, updatedAt: now },
      ]);
    if (path === `/api/v1/agent/conversations/${anotherConversationId}/snapshot`)
      return json({
        conversation: {
          id: anotherConversationId,
          title: '其他会话',
          sequence: 0,
          attention: [],
          createdAt: now,
          updatedAt: now,
        },
        messages: [],
        tasks: [],
        references: [],
        sequence: 0,
      });
    if (path === `/api/v1/agent/conversations/${convId}/snapshot`)
      return json({
        conversation: {
          id: convId,
          title: 'Q3 销售分析',
          sequence: 0,
          attention: [],
          createdAt: now,
          updatedAt: now,
        },
        messages: [],
        tasks: [taskPayload],
        references: [],
        sequence: 0,
      });
    if ([convId, anotherConversationId].some(id => path === `/api/v1/agent/conversations/${id}/events`))
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    if (path === `/api/v1/agent/tasks/${taskId}/workspace`)
      return json({
        taskId,
        goalRevision: 1,
        sandbox: taskPayload.sandbox,
        inputAssets,
        // The detail read was started before the conversation stream observed v2.
        outputs: outputs.map(output =>
          output.id === htmlOutputId
            ? { ...output, version: 1, assetId: 'historical-html-asset', sha256: '1'.repeat(64) }
            : output,
        ),
        files: outputs.map(o => ({
          relativePath: o.relativePath,
          workspacePath: o.workspacePath,
          fileName: o.fileName,
          size: o.size,
          contentType: o.contentType,
          role: o.role,
          assetId: o.assetId,
        })),
        commands: [
          {
            callId: 'call-1',
            command: 'python analyze.py',
            state: 'succeeded',
            exitCode: 0,
            stdout: 'Generated report.html and summary.csv',
            stderr: '',
            truncated: false,
            durationMs: 620,
            startedAt: now,
            finishedAt: now,
          },
        ],
      });
    if (path === `/api/v1/agent/proposals/${proposalId}` && req.method() === 'GET')
      return json({
        proposal,
        beforeTitle: 'Q3 复盘',
        beforeMarkdown: '原有 Q3 总结内容。',
        afterTitle: 'Q3 复盘',
        afterMarkdown: '原有 Q3 总结内容。\n\n新增：华北营收 1200，增长 12%。',
        beforeContent: null,
        afterContent: null,
        warnings: [],
        changedBlockIds: ['b1'],
      });
    if (path === `/api/v1/assets/${htmlAssetId}/content`)
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.from(htmlBytes) });
    if (path === `/api/v1/assets/${csvAssetId}/content`)
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.from(csvBytes) });
    if (path === `/api/v1/assets/${pngAssetId}/content`)
      return route.fulfill({ status: 200, contentType: 'image/png', body: pngBytes });
    if (path === '/api/v1/assets/uploads' && req.method() === 'POST') {
      const body = req.postDataJSON() as { fileName: string; contentType: string; size: number; sha256: string };
      uploadedBlobs.set(uploadedAssetId, body);
      return json({
        status: 'pending',
        method: 'PUT',
        url: `${origin}/upload-target/${uploadedAssetId}`,
        headers: {},
        asset: {
          id: uploadedAssetId,
          fileName: body.fileName,
          contentType: body.contentType,
          size: body.size,
          sha256: body.sha256,
          createdAt: now,
        },
      });
    }
    if (path === `/api/v1/assets/uploads/${uploadedAssetId}/complete` && req.method() === 'POST') {
      const meta = uploadedBlobs.get(uploadedAssetId)!;
      return json({
        id: uploadedAssetId,
        fileName: meta.fileName,
        contentType: meta.contentType,
        size: meta.size,
        sha256: meta.sha256,
        createdAt: now,
      });
    }
    if (path === `/api/v1/agent/conversations/${convId}/messages` && req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      submissions.push(body);
      if (loseFirstMessage && submissions.length === 1) return route.abort();
      if (staleArticle && submissions.length === 1) {
        revision++;
        return route.fulfill({
          status: 409,
          json: { code: 'document_revision_conflict', desc: '文章已更新', data: null },
        });
      }
      return json({
        resolution: 'task_created',
        userMessage: {
          id: 'msg-u-1',
          conversationId: convId,
          role: 'user',
          kind: 'user_input',
          content: String(body.content ?? ''),
          action: body.action ?? 'auto',
          linkedTaskId: taskPayload.id,
          operationId: body.operationId,
          targetTaskId: null,
          targetGoalRevision: null,
          references: [],
          usage: null,
          createdAt: now,
        },
        assistantMessage: null,
        task: taskPayload,
        sequence: 1,
      });
    }
    return route.abort();
  });

  return { submissions, htmlSha, pngSha, taskPayload, targetReads: () => targetReads };
}

test('split workspace pane: HTML sandbox isolation, CSV table, terminal logs, proposal review, file upload, and responsive sheet', async ({
  page,
  baseURL,
}) => {
  let resourceLoads = 0;
  await page.route('https://static.example.test/report.css', route => {
    resourceLoads++;
    return route.fulfill({
      contentType: 'text/css',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: 'h1 { color: rgb(12, 34, 56) }',
    });
  });
  const { submissions } = await setupWorkspaceFixture(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/agent?c=${convId}`);

  await openOutputsViaOverview(page);
  const pane = page.getByRole('region', { name: '产物预览' });
  await expect(pane).toBeVisible();
  const header = pane.locator('header').first();
  await expect(header.getByText('v2', { exact: true })).toBeVisible();
  await expect(pane.getByRole('tab', { name: 'report.html v2' })).toBeVisible();
  await expect(pane.getByText('沙箱热保持')).toHaveCount(0);
  await expect(pane.getByText('离线')).toHaveCount(0);

  // HTML preview renders in strictly isolated sandbox="allow-scripts" iframe (no allow-same-origin)
  const iframe = pane.locator('iframe');
  await expect(iframe).toBeVisible();
  await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');

  const heading = pane.frameLocator('iframe').frameLocator('iframe').getByRole('heading', { name: 'Q3 Revenue' });
  const resources = page.getByRole('switch', { name: '加载外部资源' });
  await pane.getByRole('button', { name: '预览设置' }).click();
  await expect(resources).toBeChecked();
  await expect(heading).toHaveCSS('color', 'rgb(12, 34, 56)');
  if (process.env.REDESIGN_SHOTS_DIR)
    await page.screenshot({ path: process.env.REDESIGN_SHOTS_DIR + '/web-wide-artifact.png', animations: 'disabled' });
  expect(resourceLoads).toBe(1);
  await resources.click();
  await expect(resources).not.toBeChecked();
  await expect(heading).toBeVisible();
  await expect(heading).not.toHaveCSS('color', 'rgb(12, 34, 56)');
  expect(resourceLoads).toBe(1);
  await page.keyboard.press('Escape');

  // Keep the filename and version readable in the single-row header.
  const title = header.getByText('report.html', { exact: true });
  const version = header.getByText('v2', { exact: true });
  const preview = header.getByRole('radio', { name: '预览' });
  const [nameBox, versionBox, modeBox] = await Promise.all([
    title.boundingBox(),
    version.boundingBox(),
    preview.boundingBox(),
  ]);
  expect(nameBox!.width).toBeGreaterThan(40);
  expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(versionBox!.x);
  expect(versionBox!.x + versionBox!.width <= modeBox!.x || versionBox!.y + versionBox!.height <= modeBox!.y).toBe(
    true,
  );

  // Switch to Source view
  await pane.getByRole('radio', { name: '源码' }).click();
  await expect(pane.getByLabel('代码预览 report.html')).toContainText('Q3 Revenue');

  // Switch output chip in slim 36px strip to CSV table preview
  await pane.getByRole('tab', { name: /summary\.csv/ }).click();
  await expect(pane.getByRole('table', { name: /表格预览 .*summary\.csv/ })).toBeVisible();
  await expect(pane.getByRole('cell', { name: 'North' })).toBeVisible();

  // Switch to Files tab (inputs are folded into Files, no top-level 输入 tab)
  await pane.getByRole('tab', { name: /^文件/ }).click();
  const filesPane = page.getByRole('region', { name: '文件与终端' });
  await expect(filesPane).toBeVisible();
  await expect(filesPane.getByRole('button', { name: '选择文件' })).toContainText('inputs/files/summary.csv');
  await expect(filesPane.getByRole('table', { name: '表格预览 summary.csv' })).toBeVisible();

  // Switch to dedicated Terminal tab
  await filesPane.getByRole('tab', { name: /^终端/ }).click();
  await expect(filesPane.getByText('沙箱热保持')).toBeVisible();
  await expect(filesPane.getByText('离线')).toBeVisible();
  await expect(filesPane.getByText('$ python analyze.py')).toBeVisible();
  await expect(filesPane.getByText('exit 0')).toBeVisible();

  await filesPane.getByRole('tab', { name: /^产物/ }).click();
  await pane.getByRole('tab', { name: /summary\.csv/ }).click();
  const compareBtn = page
    .getByRole('region', { name: '文章修改提案' })
    .getByRole('button', { name: /查看并确认|查看差异/ });
  await compareBtn.click();
  const reviewPane = page.getByRole('region', { name: '变更审阅' });
  const review = reviewPane.getByRole('region', { name: '审阅文章', exact: true });
  await expect(review).toBeVisible();
  await review.getByRole('tab', { name: '查看差异' }).click();
  await expect(review.getByLabel('提案文字差异')).toContainText('华北营收 1200');
  if (process.env.REDESIGN_SHOTS_DIR)
    await page.screenshot({ path: process.env.REDESIGN_SHOTS_DIR + '/web-wide-review.png', animations: 'disabled' });

  // IME Escape does not close review; real Escape closes review and restores focus
  await page.keyboard.press('Escape');
  await expect(review).toHaveCount(0);
  await expect(compareBtn).toBeFocused();
  await expect(pane.getByRole('tab', { name: /summary\.csv/ })).toHaveAttribute('aria-selected', 'true');
  await expect(pane.getByRole('table', { name: /表格预览 .*summary\.csv/ })).toBeVisible();
  await closeWorkspaceViaOverview(page);
  await compareBtn.click();
  await expect(review).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pane).toHaveCount(0);
  await expect(compareBtn).toBeFocused();

  // Upload a local file via Composer and verify inputAssetIds submission
  await page.getByLabel('选择本地文件').setInputFiles({
    name: 'q4.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('a,b\n1,2\n'),
  });
  await expect(page.locator('[data-uploaded-file-chip]')).toContainText('q4.csv');
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('继续对比 Q4 数据');
  await input.press('Enter');
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({
    content: '继续对比 Q4 数据',
    action: 'new_task',
    executionInputs: { inputAssetIds: [uploadedAssetId] },
  });

  // Check dark mode + narrow 375px Sheet with zero horizontal overflow
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.setViewportSize({ width: 375, height: 812 });
  // Shrinking to mobile keeps conversation unobstructed; tapping semantic topbar pill opens Sheet
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openOutputsViaOverview(page);
  await expect(page.getByRole('dialog').getByRole('region', { name: '产物预览' })).toBeVisible();
  const mobile = page.getByRole('dialog').getByRole('region', { name: '产物预览' });
  const back = mobile.getByRole('button', { name: '返回对话' });
  const browse = mobile.getByRole('button', { name: '浏览文件与视图' });
  await expect(back).toBeInViewport();
  await browse.click();
  await page.getByRole('menuitem', { name: /report\.html/ }).click();
  await expect(
    mobile.frameLocator('iframe').frameLocator('iframe').getByRole('heading', { name: 'Q3 Revenue' }),
  ).toBeVisible();
  await expect.poll(async () => (await back.boundingBox())!.x).toBeLessThan(12);
  if (process.env.REDESIGN_SHOTS_DIR)
    await page.screenshot({
      path: process.env.REDESIGN_SHOTS_DIR + '/web-narrow-artifact.png',
      animations: 'disabled',
    });
  if (process.env.REDESIGN_SHOTS_DIR) {
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await page.screenshot({
      path: process.env.REDESIGN_SHOTS_DIR + '/web-narrow-artifact-light.png',
      animations: 'disabled',
    });
  }
  const before = await back.boundingBox();
  await browse.click();
  await page.getByRole('menuitem', { name: /summary\.csv/ }).click();
  await expect(mobile.getByRole('table', { name: /表格预览 .*summary\.csv/ })).toBeVisible();
  expect(await back.boundingBox()).toEqual(before);
  await expect(mobile.locator('header').getByText(/季度区域营收分析/)).toBeInViewport();
  await expect(mobile.getByRole('button', { name: '更多产物操作' })).toBeInViewport();
  await mobile.getByRole('button', { name: '更多产物操作' }).click();
  await expect(page.getByRole('menuitem', { name: '下载文件' })).toBeVisible();
  await page.keyboard.press('Escape');
  await browse.click();
  await page.getByRole('menuitem', { name: /^终端/ }).click();
  await expect(page.getByRole('dialog').getByText('$ python analyze.py')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '返回对话' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('article creation preserves the draft and freezes the exact output reference through retry', async ({
  page,
  baseURL,
}) => {
  const { submissions, htmlSha } = await setupWorkspaceFixture(page, baseURL!, { loseFirstMessage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/agent?c=${convId}`);
  await openOutputsViaOverview(page);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  const attached = page.getByLabel('已附加上下文');
  const prepareNewArticle = async () => {
    await page.getByRole('button', { name: '写入文章' }).click();
    await page.getByRole('menuitem', { name: /生成新文章/ }).click();
  };
  await input.fill('保留我的要求，按季度整理。');
  await prepareNewArticle();
  await expect(input).toHaveValue('保留我的要求，按季度整理。', { timeout: 2_000 });
  await expect(input).toBeFocused();
  await expect(attached).toContainText('report.html · v2');
  await expect(attached).toContainText('新建文章');
  expect(submissions).toHaveLength(0);
  await attached.getByRole('button', { name: '移除源文件 report.html' }).click();
  await expect(attached).toHaveCount(0);
  await expect(input).toHaveValue('保留我的要求，按季度整理。');
  await prepareNewArticle();
  await expect(attached).toContainText('新建文章');

  await page.goto(`/agent?c=${anotherConversationId}`);
  await expect(page.getByRole('heading', { name: '其他会话' })).toBeVisible();
  await expect(input).toHaveValue('');
  await expect(attached).toHaveCount(0);
  await page.goto(`/agent?c=${convId}`);
  await expect(attached).toContainText('report.html · v2');
  await expect(input).toHaveValue('保留我的要求，按季度整理。');
  await input.press('Enter');
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({
    content: '保留我的要求，按季度整理。',
    action: 'new_task',
    contextRefs: [
      {
        refType: 'output',
        sourceTaskId: taskId,
        outputId: htmlOutputId,
        version: 2,
        sha256: htmlSha,
        relativePath: 'outputs/report.html',
      },
    ],
    documentDraft: { kind: 'create' },
  });
  expect(submissions[0]).not.toHaveProperty('targetRef');
  await openOutputsViaOverview(page);
  await page.getByRole('tab', { name: /_preview\.png/ }).click();
  await input.fill('新输入独立保留');
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect.poll(() => submissions.length).toBe(2);
  expect(submissions[1]).toEqual(submissions[0]);
  await expect(input).toHaveValue('新输入独立保留');
});

test('insertion chooses a current article revision and keeps the original input when canceled', async ({
  page,
  baseURL,
}) => {
  const { submissions, pngSha, targetReads } = await setupWorkspaceFixture(page, baseURL!, { staleArticle: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/agent?c=${convId}`);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  const picker = page.getByRole('dialog', { name: '选择要插入的文章' });
  const attached = page.getByLabel('已附加上下文');
  const openTargetPicker = async () => {
    const files = page.getByRole('button', { name: /任务文件.*3/ });
    if ((await files.getAttribute('aria-expanded')) !== 'true') await files.click();
    await page.getByRole('button', { name: /_preview\.png.*v3/ }).click();
    await page.getByRole('button', { name: '更多产物操作' }).click();
    await page.getByRole('menuitem', { name: /插入到已有文章/ }).click();
  };

  await input.fill('请保留这段已有输入。');
  await openTargetPicker();
  await expect(picker).toBeVisible({ timeout: 2_000 });
  await expect(picker.getByRole('combobox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('请保留这段已有输入。');
  await expect(attached).toHaveCount(0);
  expect(targetReads()).toBe(0);
  expect(submissions).toHaveLength(0);

  await input.fill('请整理重点。');
  await openTargetPicker();
  await picker.getByRole('combobox').fill('Q3');
  await picker.getByRole('option', { name: 'Q3 复盘' }).click();
  await expect(attached).toContainText('_preview.png · v3');
  await expect(attached).toContainText('插入《Q3 复盘》');
  await expect(input).toHaveValue('请整理重点。');
  await expect(input).toBeFocused();
  expect(targetReads()).toBe(1);
  expect(submissions).toHaveLength(0);
  await attached.getByRole('button', { name: '移除文章目标' }).click();
  await expect(attached).toContainText('_preview.png · v3');
  await expect(attached).not.toContainText('插入《Q3 复盘》');
  await attached.getByRole('button', { name: '移除源文件 _preview.png' }).click();
  await expect(attached).toHaveCount(0);

  await input.fill('');
  await openTargetPicker();
  await picker.getByRole('combobox').fill('Q3');
  await picker.getByRole('option', { name: 'Q3 复盘' }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({
    content: '请将所附产物插入选定文章，并生成修改提案供我确认。',
    action: 'new_task',
    contextRefs: [
      {
        refType: 'output',
        sourceTaskId: taskId,
        outputId: pngOutputId,
        version: 3,
        sha256: pngSha,
        relativePath: 'outputs/_preview.png',
      },
    ],
    documentDraft: { kind: 'insert', documentId: docId, baseRevision: 7 },
  });
  expect(submissions[0]).not.toHaveProperty('targetRef');

  await expect(page.getByText(/目标文章已更新/)).toBeVisible();
  await page.getByRole('button', { name: '编辑重发' }).click();
  await expect(attached).toContainText('_preview.png · v3');
  await attached.getByRole('button', { name: '重新选择目标文章' }).click();
  await picker.getByRole('combobox').fill('Q3');
  await picker.getByRole('option', { name: 'Q3 复盘' }).click();
  await expect(attached).toContainText('第 8 版');
  await input.press('Enter');
  await expect.poll(() => submissions.length).toBe(2);
  expect(submissions[1]).toMatchObject({
    content: submissions[0]?.content,
    contextRefs: submissions[0]?.contextRefs,
    documentDraft: { kind: 'insert', documentId: docId, baseRevision: 8 },
  });
  expect(submissions[1]?.operationId).not.toBe(submissions[0]?.operationId);
});

for (const route of ['/agent', '/captures'] as const) {
  test(`opens a search hit at the matching document block from ${route}`, async ({ page, baseURL }) => {
    await setupWorkspaceFixture(page, baseURL!);
    await page.goto(route);
    await page.getByRole('button', { name: '搜索或执行命令' }).click();
    const search = page.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    await search.fill('季度');
    await page.getByRole('option', { name: /Q3 复盘/ }).click();
    await expect(page).toHaveURL(new RegExp(`/documents/${docId}\\?block=quarterly-report$`));
    await expect(page.locator('[data-blockid="quarterly-report"]').first()).toBeVisible();
    expect(await page.evaluate(() => history.state.blockNavigationToken)).toBeTruthy();
  });
}

test('nested workspace file names remain readable and select their preview', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await setupWorkspaceFixture(page, baseURL!);
  await page.goto(`/agent?c=${convId}`);
  await openOutputsViaOverview(page);
  await page.getByRole('tab', { name: /^文件/ }).click();
  const tree = page.getByRole('tree', { name: '文件' });
  const folder = tree.getByRole('button', { name: 'files', exact: true });
  const leaf = tree.getByRole('button', { name: 'summary.csv', exact: true });
  await expect(leaf).toBeVisible();
  if (process.env.REDESIGN_SHOTS_DIR)
    await tree.screenshot({ path: process.env.REDESIGN_SHOTS_DIR + '/web-file-tree.png', animations: 'disabled' });
  const nested = tree.getByRole('group').first();
  await expect(nested).toHaveCSS('list-style-type', 'none');
  await expect(nested).toHaveCSS('padding-inline-start', '0px');
  const label = leaf.getByText('summary.csv', { exact: true });
  expect(await label.evaluate(el => el.clientWidth >= el.scrollWidth)).toBe(true);
  await folder.press('ArrowLeft');
  await expect(leaf).toBeHidden();
  await folder.press('ArrowRight');
  await folder.press('ArrowRight');
  await expect(leaf).toBeFocused();
  await leaf.press('Enter');
  await expect(leaf.locator('..')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('table', { name: '表格预览 summary.csv' })).toBeVisible();
});

test('the phone file tree opens the chosen path when two files share a name', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { taskPayload } = await setupWorkspaceFixture(page, baseURL!);
  const archived = new TextEncoder().encode('region,revenue\nArchive,45\n');
  const assetId = '11200000-0000-4000-8000-000000000014';
  taskPayload.inputAssets.push({
    ...taskPayload.inputAssets[0]!,
    assetId,
    sha256: await sha256Hex(archived),
    size: archived.byteLength,
    sandboxPath: 'inputs/archive/summary.csv',
  });
  await page.route(`**/assets/${assetId}/content`, route =>
    route.fulfill({ contentType: 'text/csv', body: Buffer.from(archived) }),
  );
  await page.goto(`/agent?c=${convId}`);
  await openOutputsViaOverview(page);
  await page.getByRole('button', { name: '浏览文件与视图' }).click();
  await page.getByRole('menuitem', { name: /^文件/ }).click();
  const picker = page.getByRole('button', { name: '选择文件' });
  const tree = page.getByRole('tree', { name: '文件' });
  await picker.click();
  await expect(tree.getByRole('button', { name: 'summary.csv', exact: true })).toHaveCount(2);
  await tree.getByTitle('inputs/archive/summary.csv', { exact: true }).click();
  await expect(tree).toBeHidden();
  await expect(picker).toBeFocused();
  await expect(picker).toContainText('inputs/archive/summary.csv');
  await expect(page.getByRole('cell', { name: 'Archive' })).toBeVisible();
  await picker.click();
  await expect(tree.getByTitle('inputs/archive/summary.csv').locator('..')).toHaveAttribute('aria-selected', 'true');
  if (process.env.REDESIGN_SHOTS_DIR)
    await page.screenshot({
      path: process.env.REDESIGN_SHOTS_DIR + '/web-mobile-file-tree.png',
      animations: 'disabled',
    });
  await tree.getByTitle('inputs/files/summary.csv', { exact: true }).click();
  await expect(page.getByRole('cell', { name: 'North' })).toBeVisible();
});

test('switches workspace material while a continuation from the previous material is pending', async ({
  page,
  baseURL,
}) => {
  const materials = ['甲', '乙'].map((name, i) => ({
    id: `material-${i}`,
    title: `参考材料${name}`,
    documentId: null,
    captureId: null,
    externalSource: null,
    revision: 1,
    characters: 6,
    readCharacters: 6,
    byteSize: 12,
    sha256: 'a'.repeat(64),
  }));
  await setupWorkspaceFixture(page, baseURL!, { materials });
  let releasePage!: () => void;
  const heldPage = new Promise<void>(resolve => {
    releasePage = resolve;
  });
  await page.route('**/api/v1/agent/tasks/*/materials/*?*', async route => {
    const url = new URL(route.request().url());
    const material = materials.find(item => url.pathname.endsWith(item.id))!;
    const offset = Number(url.searchParams.get('offset'));
    if (offset > 0) await heldPage;
    const first = material === materials[0];
    await route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          material,
          offset,
          text: first ? (offset ? '迟到的甲续页' : '甲正文') : '乙正文',
          ...(first && !offset ? { nextOffset: 3 } : {}),
        },
      },
    });
  });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/agent?c=${convId}`);
    await openOutputsViaOverview(page);
    await page.getByRole('region', { name: '产物预览' }).getByRole('tab', { name: /^文件/ }).click();
    const files = page.getByRole('region', { name: '文件与终端' });
    const pick = files.getByRole('button', { name: '选择文件' });
    await pick.click();
    await page.getByRole('button', { name: '参考材料甲' }).click();
    await expect(files.getByText('甲正文')).toBeVisible();
    const requestedMore = page.waitForRequest(request => request.url().includes('/materials/material-0?offset=3'));
    await files.getByRole('button', { name: '加载更多内容' }).click();
    await requestedMore;
    await expect(files.getByRole('button', { name: '正在加载…' })).toBeDisabled();
    await pick.click();
    await page.getByRole('button', { name: '参考材料乙' }).click();
    await expect(files.getByText('乙正文')).toBeVisible();
    releasePage();
    await expect(files.getByText(/迟到的甲续页/)).toHaveCount(0);
  } finally {
    releasePage();
  }
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`closing the workspace releases actions while the conversation expands with ${reducedMotion}`, async ({
    page,
    baseURL,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupWorkspaceFixture(page, baseURL!);
    await page.goto(`/agent?c=${convId}`);
    await openOutputsViaOverview(page);
    const pane = page.getByRole('region', { name: '产物预览' });
    const toggle = pane.getByRole('button', { name: '关闭产物预览', exact: true });
    await expect(pane.getByRole('tab', { name: /report\.html/ })).toBeVisible();
    await expect(pane.locator('iframe')).toBeVisible();
    const frames = await toggle.evaluate(async trigger => {
      const conversation = document.querySelector('[aria-label="Agent 完整页"]')!.firstElementChild!;
      const widths = [conversation.getBoundingClientRect().width];
      const start = performance.now();
      (trigger as HTMLElement).click();
      do {
        await new Promise(requestAnimationFrame);
        widths.push(conversation.getBoundingClientRect().width);
      } while (performance.now() - start < 450);
      return widths;
    });
    expect(frames.at(-1)! - frames[0]!).toBeGreaterThan(300);
    expect(frames.some(value => value > frames[0]! + 1 && value < frames.at(-1)! - 1)).toBe(
      reducedMotion === 'no-preference',
    );
    await expect(pane).toHaveCount(0);
    await openOutputsViaOverview(page);
    await expect(pane.getByRole('tab', { name: /report\.html/ })).toBeVisible();
  });
}

async function setupAppliedArticle(
  page: Page,
  baseURL: string,
  { hasReceipt = true, historicalFile = false }: { hasReceipt?: boolean; historicalFile?: boolean } = {},
) {
  const { taskPayload, submissions } = await setupWorkspaceFixture(page, baseURL);
  const selectedAssetId = '11200000-0000-4000-8000-000000000033';
  const selectedBytes = Buffer.from('<h1>第三区季度营收 · 交互图 v3</h1>');
  const selectedSha = await sha256Hex(selectedBytes);
  await page.route(`**/assets/${selectedAssetId}/content`, route =>
    route.fulfill({ contentType: 'text/html', body: selectedBytes }),
  );
  const title = 'Q3 复盘';
  const outputs = Array.from({ length: 10 }, (_, index) => {
    const png = index % 2 === 0;
    const template = taskPayload.workspaceOutputs[png ? 2 : 0]!;
    const fileName = `fig${Math.floor(index / 2) + 1}.${png ? 'png' : 'html'}`;
    return {
      ...template,
      id: `figure-${index}`,
      fileName,
      relativePath: 'outputs/' + fileName,
      workspacePath: '/home/user/workspace/outputs/' + fileName,
      version: index === 5 ? 3 : 1,
      ...(index === 5 ? { assetId: selectedAssetId, sha256: selectedSha, size: selectedBytes.length } : {}),
    };
  });
  const proposal = {
    ...taskPayload.proposals[0]!,
    status: 'applied',
    summary: '更新 Q3 复盘',
    ...(hasReceipt ? {} : { kind: 'document_create', targetId: 'article-create-operation' }),
    ...(hasReceipt
      ? {
          receipt: {
            action: 'document_edit',
            targetId: docId,
            operationId: 'synthetic-edit',
            revision: 7,
            changedBlockIds: ['quarterly-report'],
            resultHash: 'e'.repeat(64),
          },
        }
      : {}),
  };
  const completed = {
    ...taskPayload,
    goal: '比较五个地区的季度营收，把图表整理进复盘文章。',
    status: 'completed',
    answer: '五个地区的营收趋势已整理进《Q3 复盘》，每张图附有交互版本。',
    proposals: [proposal],
    workspaceOutputs: outputs,
    deliveries: outputs.map(output => ({
      deliveryId: 'delivery-' + output.id,
      kind: 'output',
      label: output.fileName,
      required: false,
      status: 'draft',
      reason: null,
      nextAction: null,
      receiptOperationId: null,
      ref: {
        refType: 'output',
        sourceTaskId: taskId,
        outputId: output.id,
        version: output.version,
        sha256: output.sha256,
        relativePath: output.relativePath,
      },
    })),
  };
  if (historicalFile) {
    const current = completed.deliveries[5]!;
    completed.deliveries.push({
      ...current,
      deliveryId: 'previous-figure',
      ref: { ...current.ref, version: 2, sha256: 'a'.repeat(64) },
    });
  }
  await page.route(`**/conversations/${convId}/snapshot`, route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: {
            id: convId,
            title: 'Q3 销售分析',
            sequence: 0,
            attention: [],
            createdAt: taskPayload.createdAt,
            updatedAt: taskPayload.updatedAt,
          },
          messages: [],
          tasks: [completed],
          references: [],
          sequence: 0,
        },
      },
    }),
  );
  await page.route(`**/tasks/${taskId}/workspace`, route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          taskId,
          goalRevision: 1,
          sandbox: completed.sandbox,
          inputAssets: [],
          outputs,
          files: [],
          commands: [],
        },
      },
    }),
  );
  await page.route(`**/proposals/${proposalId}`, route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          proposal,
          beforeTitle: title,
          afterTitle: title,
          beforeMarkdown: '原有复盘内容。',
          afterMarkdown: '已整理各地区的季度营收趋势。',
          warnings: [],
          changedBlockIds: ['quarterly-report'],
        },
      },
    }),
  );
  await page.route('https://static.example.test/report.css', route =>
    route.fulfill({ contentType: 'text/css', body: 'body { color: black }' }),
  );
  return { selected: outputs[5]!, submissions };
}

for (const width of [1280, 375]) {
  test(`applied article and ten task files at ${width}px`, async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { selected, submissions } = await setupAppliedArticle(page, baseURL!);
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.goto(`/agent?c=${convId}`);
    const log = page.getByRole('log', { name: 'Agent 对话' });
    const receipt = log.locator(`[data-proposal-id="${proposalId}"]`);
    const article = receipt.getByRole('link');
    const files = log.getByRole('button', { name: /任务文件.*10/ });
    const pane = page.getByRole('region', { name: '产物预览' });
    await expect(log.getByLabel('Agent 回答')).toContainText('五个地区');
    await expect(pane).toHaveCount(0);
    await expect(article).toHaveAttribute('href', `/documents/${docId}`);
    await expect(article).toContainText('已保存修改');
    await expect(files).toHaveAttribute('aria-expanded', 'false');
    await expect(log.locator('[data-slot="artifact-entry-card"]')).toHaveCount(0);
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await log.evaluate(el => {
      el.scrollTop = 0;
    });
    await expect(article).toBeInViewport();
    await expect(files).toBeInViewport();
    const receiptBounds = (await receipt.boundingBox())!;
    const fileBounds = (await log.getByRole('region', { name: '任务产物' }).boundingBox())!;
    expect(fileBounds.y).toBeGreaterThanOrEqual(receiptBounds.y + receiptBounds.height);
    expect(fileBounds.width).toBeCloseTo(receiptBounds.width, 0);
    expect(fileBounds.x).toBeCloseTo(receiptBounds.x, 0);
    const fileKinds = files.getByText(/5 PNG.*5 HTML/);
    await expect(fileKinds).toHaveText('5 PNG · 5 HTML');
    await expect(files).not.toContainText('草稿');
    expect(await fileKinds.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const dir = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';
    await page.screenshot({ path: `${dir}/applied-after-${width}.png`, animations: 'disabled' });
    await files.press('Enter');
    const cards = log.locator('[data-slot="artifact-entry-card"]');
    await expect(cards).toHaveCount(10);
    const figure = cards.filter({ hasText: 'fig3.html' });
    await expect(figure).toContainText('v3');
    await expect(cards.first()).not.toContainText('v1');
    await figure.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/file-list-${width}.png`, animations: 'disabled' });
    await figure.click();
    await expect(pane.locator('header').first()).toContainText('fig3.html');
    await expect(pane.locator('header').first()).toContainText('v3');
    await expect(
      pane.frameLocator('iframe').frameLocator('iframe').getByRole('heading', { name: '第三区季度营收 · 交互图 v3' }),
    ).toBeVisible();
    await page.screenshot({ path: `${dir}/selected-figure-${width}.png`, animations: 'disabled' });
    if (width === 375) await pane.getByRole('button', { name: '返回对话' }).click();
    else await pane.getByRole('button', { name: '关闭产物预览', exact: true }).click();
    await expect(pane).toHaveCount(0);
    await files.click();
    await expect(cards).toHaveCount(0);
    await article.click();
    await expect(page).toHaveURL(new RegExp('/documents/' + docId + '$'));
    await expect(page.locator('[data-blockid="quarterly-report"]').first()).toBeVisible();
    await page.goBack();
    await expect(files).toHaveAttribute('aria-expanded', 'false');
    await files.click();
    await log.getByRole('button', { name: '文件操作 fig3.html', exact: true }).click();
    await page.getByRole('menuitem', { name: '修改这版', exact: true }).click();
    await expect(page.getByLabel('已附加上下文')).toContainText('fig3.html');
    const composer = page.getByRole('textbox', { name: '给 Agent 发送消息' });
    await composer.fill('只调整第三区图表的图例');
    await composer.press('Enter');
    await expect.poll(() => submissions.length).toBe(1);
    expect(submissions[0]).toMatchObject({
      targetRef: {
        refType: 'output',
        sourceTaskId: taskId,
        outputId: selected.id,
        version: selected.version,
        sha256: selected.sha256,
        relativePath: selected.relativePath,
      },
    });
  });
}

test('applied state without a server article receipt never links the operation id or the title', async ({
  page,
  baseURL,
}) => {
  await setupAppliedArticle(page, baseURL!, { hasReceipt: false });
  await page.goto(`/agent?c=${convId}`);
  const log = page.getByRole('log', { name: 'Agent 对话' });
  await expect(log.getByRole('button', { name: /任务文件.*10/ })).toBeVisible();
  await expect(log.locator('a[href^="/documents/"]')).toHaveCount(0);
});

test('unavailable earlier file version never opens the newer bytes for the same output id', async ({
  page,
  baseURL,
}) => {
  await setupAppliedArticle(page, baseURL!, { historicalFile: true });
  await page.goto(`/agent?c=${convId}`);
  const log = page.getByRole('log', { name: 'Agent 对话' });
  await log.getByRole('button', { name: '任务文件（11）' }).click();
  const figures = log.locator('[data-slot="artifact-entry-card"]').filter({ hasText: 'fig3.html' });
  await figures.filter({ hasText: 'v2' }).click();
  const pane = page.getByRole('region', { name: '产物预览' });
  await expect(pane.getByRole('status')).toContainText('此文件版本当前不可用');
  await expect(pane.getByRole('status')).toContainText('v2');
  await expect(pane.locator('iframe')).toHaveCount(0);
  await figures.filter({ hasText: 'v3' }).click();
  await expect(
    pane.frameLocator('iframe').frameLocator('iframe').getByRole('heading', { name: '第三区季度营收 · 交互图 v3' }),
  ).toBeVisible();
});

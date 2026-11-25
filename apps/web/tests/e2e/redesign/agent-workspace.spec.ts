import { expect, type Page, test } from '@playwright/test';

const convId = '11200000-0000-4000-8000-000000000001';
const ownerId = '11200000-0000-4000-8000-000000000002';
const docId = '11200000-0000-4000-8000-000000000003';
const htmlAssetId = '11200000-0000-4000-8000-000000000010';
const csvAssetId = '11200000-0000-4000-8000-000000000011';
const uploadedAssetId = '11200000-0000-4000-8000-000000000012';
const taskId = '11200000-0000-4000-8000-000000000020';
const proposalId = '11200000-0000-4000-8000-000000000030';

const htmlBytes = new TextEncoder().encode(
  '<!doctype html><html><head><link rel="stylesheet" href="https://static.example.test/report.css"></head><body><h1>Q3 Revenue</h1><p>Interactive summary</p></body></html>',
);
const csvBytes = new TextEncoder().encode('region,revenue,growth\nNorth,1200,12%\nSouth,980,8%\n');

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function setupWorkspaceFixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const htmlSha = await sha256Hex(htmlBytes);
  const csvSha = await sha256Hex(csvBytes);
  const submissions: Record<string, unknown>[] = [];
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
      id: 'out-html-1',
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
      relativePath: 'outputs/summary.csv',
      workspacePath: '/home/user/workspace/outputs/summary.csv',
      fileName: 'summary.csv',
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
    materials: [],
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

    if (path === '/api/v1/auth/me') return json({ id: ownerId, username: 'fixture' });
    if (path === '/api/v1/settings/preferences')
      return json({ theme: 'light', documentFont: 'sans', documentWidth: 'standard' });
    if (path === '/api/v1/document-tree') return json([{ id: docId, title: 'Q3 复盘', parentId: null, position: 0 }]);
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
    if (path === `/api/v1/agent/conversations/${convId}/model`)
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
      return json([{ id: convId, title: 'Q3 销售分析', sequence: 0, attention: [], createdAt: now, updatedAt: now }]);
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
    if (path === `/api/v1/agent/conversations/${convId}/events`)
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    if (path === `/api/v1/agent/tasks/${taskId}/workspace`)
      return json({
        taskId,
        goalRevision: 1,
        sandbox: taskPayload.sandbox,
        inputAssets,
        outputs,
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

  return { submissions };
}

test('split workspace pane: HTML sandbox isolation, CSV table, terminal logs, proposal review, file upload, and responsive sheet', async ({
  page,
  baseURL,
}) => {
  let resourceLoads = 0;
  await page.route('https://static.example.test/report.css', route => {
    resourceLoads++;
    return route.fulfill({ contentType: 'text/css', headers: { 'Access-Control-Allow-Origin': '*' }, body: 'h1 { color: rgb(12, 34, 56) }' });
  });
  const { submissions } = await setupWorkspaceFixture(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/agent?c=${convId}`);

  // Artifact canvas auto-opens on desktop because the task has deliverables
  const pane = page.getByRole('region', { name: '产物预览' });
  await expect(pane).toBeVisible();
  await expect(pane.locator('[data-slot="badge"]', { hasText: '第 2 版' })).toBeVisible();
  await expect(pane.getByRole('tab', { name: 'report.html v2' })).toBeVisible();
  await expect(pane.getByText('沙箱热保持')).toHaveCount(0);
  await expect(pane.getByText('离线')).toHaveCount(0);

  // HTML preview renders in strictly isolated sandbox="allow-scripts" iframe (no allow-same-origin)
  const iframe = pane.locator('iframe');
  await expect(iframe).toBeVisible();
  await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');

  const heading = pane.frameLocator('iframe').frameLocator('iframe').getByRole('heading', { name: 'Q3 Revenue' });
  const resources = pane.getByRole('switch', { name: '加载外部资源' });
  await expect(resources).toBeChecked();
  await expect(heading).toHaveCSS('color', 'rgb(12, 34, 56)');
  expect(resourceLoads).toBe(1);
  await resources.click();
  await expect(resources).not.toBeChecked();
  await expect(heading).toBeVisible();
  await expect(heading).not.toHaveCSS('color', 'rgb(12, 34, 56)');
  expect(resourceLoads).toBe(1);

  // Keep the filename and version readable where the full toolbar needs two lines.
  const header = pane.locator('header').first();
  const title = header.getByText('report.html', { exact: true });
  const version = header.getByText('第 2 版', { exact: true });
  const preview = header.getByRole('radio', { name: '预览' });
  const [nameBox, versionBox, modeBox] = await Promise.all([title.boundingBox(), version.boundingBox(), preview.boundingBox()]);
  expect(nameBox!.width).toBeGreaterThan(40);
  expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(versionBox!.x);
  expect(versionBox!.x + versionBox!.width <= modeBox!.x || versionBox!.y + versionBox!.height <= modeBox!.y).toBe(true);

  // Switch to Source view
  await pane.getByRole('radio', { name: '源码' }).click();
  await expect(pane.getByLabel('代码预览 report.html')).toContainText('Q3 Revenue');

  // Switch output chip in slim 36px strip to CSV table preview
  await pane.getByRole('tab', { name: /summary\.csv/ }).click();
  await expect(pane.getByRole('table', { name: '表格预览 summary.csv' })).toBeVisible();
  await expect(pane.getByRole('cell', { name: 'North' })).toBeVisible();

  // Switch to Files tab (inputs are folded into Files, no top-level 输入 tab)
  await pane.getByRole('tab', { name: /^文件/ }).click();
  const filesPane = page.getByRole('region', { name: '文件与终端' });
  await expect(filesPane).toBeVisible();
  await expect(filesPane.getByRole('combobox', { name: '选择文件' })).toContainText('inputs/files/summary.csv');
  await expect(filesPane.getByRole('table', { name: '表格预览 summary.csv' })).toBeVisible();

  // Switch to dedicated Terminal tab
  await filesPane.getByRole('tab', { name: /^终端/ }).click();
  await expect(filesPane.getByText('沙箱热保持')).toBeVisible();
  await expect(filesPane.getByText('离线')).toBeVisible();
  await expect(filesPane.getByText('$ python analyze.py')).toBeVisible();
  await expect(filesPane.getByText('exit 0')).toBeVisible();

  // Clicking proposal review in conversation portals ReviewPanel into right canvas
  const compareBtn = page
    .getByRole('region', { name: '文章修改提案' })
    .getByRole('button', { name: /查看并确认|查看差异/ });
  await compareBtn.click();
  const reviewPane = page.getByRole('region', { name: '变更审阅' });
  const review = reviewPane.getByRole('region', { name: '审阅文章', exact: true });
  await expect(review).toBeVisible();
  await review.getByRole('tab', { name: '查看差异' }).click();
  await expect(review.getByLabel('提案文字差异')).toContainText('华北营收 1200');

  // IME Escape does not close review; real Escape closes review and restores focus
  await page.keyboard.press('Escape');
  await expect(review).toHaveCount(0);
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
    action: 'auto',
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
  await page.getByRole('button', { name: '打开产物预览' }).click();
  await expect(page.getByRole('dialog').getByRole('region', { name: '产物预览' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

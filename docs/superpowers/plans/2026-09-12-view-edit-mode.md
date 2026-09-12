# 浏览态 / 编辑态切换 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 DontsKb 增加页面级“浏览态 / 编辑态”切换：打开已有页面默认浏览态，新建页面经一次性导航意图进入编辑态，顶栏提供可键盘操作的模式切换。

**Architecture:** 模式状态由 `LoadedDocumentPage` 拥有（按 documentId remount，天然按页重置）；路由用 `?mode=edit` 搜索参数承载“新建后进入编辑”的一次性意图，捕获进 state 后立即从 URL 剥离，刷新与历史导航不会重新应用。模式只切换同一编辑器实例的 `editable`（复用现有 `setEditable(editable, false)` 效果），编辑会话、草稿、自动保存全部不动。

**Tech Stack:** React 19 + TanStack Router/Query + Tiptap 3.31.3；Vitest + Testing Library（单元）、Playwright（e2e，环境受限）。

**关键事实（实现者必读）：**
- `LoadedDocumentPage` 在 `document-page.tsx:528` 以 `key={documentId}` 挂载，按文档 remount → 模式状态无需手工重置。
- `DocumentEditor` 已有 `editor.setEditable(editable, false)` 效果（`document-editor.tsx:492-505`），同实例切换、不破坏 undo；`onUpdate` 仅在 `isEditable` 时回调 `onChange`（:409-415）；文件 input / TableToolbar / SelectionToolbar / BlockControls / SlashMenu 均已按 `editable` 条件挂载。
- `insertUploadedAsset`（`asset-upload-extension.ts:120-122`）在不可编辑时也会 dispatch 事务，但 `onUpdate` 不回调 → 浏览态下上传完成会丢图。因此上传未完成时必须锁定模式切换（产品已有“上传未完成阻断导出/删除”的先例）。
- 仓库启用 StrictMode（`main.tsx`），模块级一次性 store 不可靠 → 意图必须走路由参数 + 渲染期捕获。
- `FormatToolbar` 以 `enabled={editable}` 常驻发布绑定（`document-editor.tsx:672-678`），`FormatToolbarView` 目前在 `enabled === false` 时把 editor 置 null（`format-toolbar.tsx:55`）；所有格式按钮已有 `disabled={disabled || !editor?.isEditable}` 兜底，保留 editor 引用不会引入可误触命令。
- 标题 h1 与 `.document-title-input` 排版一致（`workspace.css:389-395` 与 h1 的 tailwind 类），浏览态换 h1 无布局跳动。
- 单元测试 `document-page.test.tsx` 直接渲染 `DocumentPage`（无 RouterProvider），故 `DocumentPage` 的 `initialViewMode` 缺省回退 `'edit'` 保持既有测试语义；产品默认“浏览”由 `DocumentRoute` 强制传入。
- e2e 需要隔离运行环境，本计划只做机械更新并在交付时如实报告是否实际运行。

---

### Task 1: 工具栏浏览态兼容（保留编辑器引用 + 浏览态可交给助手）

**Files:**
- Test: `apps/web/tests/unit/features/editor/format-toolbar.test.tsx`
- Modify: `apps/web/src/features/editor/format-toolbar.tsx:54-56,159-180`

- [ ] **Step 1: 写失败测试**

在 `format-toolbar.test.tsx` 末尾追加（沿用文件既有 import：`Editor`、`createEditorExtensions`、`render/screen/fireEvent`、`FormatToolbarView`、`vi`）：

```tsx
it('keeps attach-to-agent available in browse mode while format commands stay disabled', () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.setEditable(false, false);
  editor.commands.setTextSelection({ from: 1, to: 6 });
  const listener = vi.fn();
  window.addEventListener('dontskb:agent-context', listener);
  render(
    <FormatToolbarView
      binding={{
        editor,
        enabled: false,
        documentId: 'doc-1',
        isComposing: () => false,
        requestAsset: () => undefined,
      }}
    />,
  );
  expect(screen.getByRole('button', { name: '下划线' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '交给助手' }));
  expect(listener).toHaveBeenCalledTimes(1);
  expect((listener.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    kind: 'selection',
    documentId: 'doc-1',
    text: 'hello world',
    blockIds: [],
  });
  window.removeEventListener('dontskb:agent-context', listener);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/editor/format-toolbar.test.tsx -t "browse mode"`
Expected: FAIL —— `交给助手` 按钮不存在（`enabled === false` 时 editor 为 null，按钮不渲染）。

- [ ] **Step 3: 实现**

`format-toolbar.tsx` 中：

```tsx
export function FormatToolbarView({ binding }: { binding: ToolbarBinding | null }) {
  const editor = binding?.enabled === false ? null : (binding?.editor ?? null);
```

改为：

```tsx
export function FormatToolbarView({ binding }: { binding: ToolbarBinding | null }) {
  // Keep the editor bound in browse mode: format buttons stay disabled through
  // their own isEditable gates, and 交给助手 must remain available.
  const editor = binding?.editor ?? null;
```

同文件“交给助手”按钮（约 :159-180）的条件与守卫：

```tsx
          {documentId && editor && editor.isEditable && !editor.state.selection.empty ? (
```

改为：

```tsx
          {documentId && editor && !editor.state.selection.empty ? (
```

其 onClick 内守卫：

```tsx
                if (!editor?.isEditable || isComposing?.()) return;
```

改为：

```tsx
                if (!editor || isComposing?.()) return;
```

- [ ] **Step 4: 运行确认通过**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/editor/format-toolbar.test.tsx`
Expected: 全部 PASS（含既有用例——格式按钮在 `enabled:false` 下仍禁用，行为不变）。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/features/editor/format-toolbar.tsx apps/web/tests/unit/features/editor/format-toolbar.test.tsx
git commit -m "feat(web): 浏览态保留工具栏编辑器引用并开放交给助手"
```

---

### Task 2: 路由一次性编辑意图与新建页导航

**Files:**
- Test: `apps/web/tests/unit/app/app.test.tsx`
- Modify: `apps/web/src/features/documents/use-create-page.ts:47-51`
- Modify: `apps/web/src/app/app.tsx`（validateSearch、DocumentRoute、DocumentWorkspace）

- [ ] **Step 1: 写失败测试（默认浏览 + 意图一次性 + 新建进入编辑）**

在 `app.test.tsx` 中追加三个用例（沿用文件既有的 `seedNavigationDocuments`、`mutableNavigationApi`、`createAppRouter`、`createMemoryHistory`、`userEvent`、`waitFor`）：

```tsx
it('opens existing documents in browse mode and enters edit only via the toggle', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-a'] }),
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('heading', { name: 'History A' })).toBeVisible();
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(screen.queryByRole('textbox', { name: '页面标题' })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('History A');
  expect(document.activeElement).toBe(document.body);
});

it('applies the create-page edit intent once and strips it from the URL', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const appRouter = createAppRouter({
    history: createMemoryHistory({ initialEntries: ['/documents/history-a?mode=edit'] }),
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
  );
  await waitFor(() => expect(appRouter.state.location.search).not.toContain('mode'));

  await userEvent.click(await screen.findByRole('button', { name: 'History B' }));
  await waitFor(() => expect(appRouter.state.location.pathname).toBe('/documents/history-b'));
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'false');
  expect(screen.queryByRole('textbox', { name: '页面标题' })).not.toBeInTheDocument();
});

it('navigates a newly created page into edit mode through the one-time intent', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  seedNavigationDocuments(queryClient);
  const documents = mutableNavigationApi();
  const appRouter = createAppRouter({
    history: createMemoryHistory(),
    documentApi: documents.api,
    sessionAuth: { hasSession: async () => true },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={appRouter} />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: '新建页面' }));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
  );
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('未命名页面');
  await waitFor(() => expect(appRouter.state.location.search).not.toContain('mode'));
});
```

- [ ] **Step 2: 运行确认失败**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/app/app.test.tsx -t "browse mode or edit intent"`
Expected: FAIL（无模式切换按钮；新建页 URL 无 `?mode=edit`）。

- [ ] **Step 3: 实现路由与新建导航**

3a. `use-create-page.ts` 中 `navigate: async documentId => { await navigate({ to: '/documents/$documentId', params: { documentId } }); }` 改为：

```tsx
          navigate: async documentId => {
            await navigate({
              to: '/documents/$documentId',
              params: { documentId },
              search: { mode: 'edit' },
            });
          },
```

3b. `app.tsx` import 行 `import { useCallback, useEffect, useRef } from 'react';` 改为 `import { useCallback, useEffect, useRef, useState } from 'react';`

3c. `documentRoute.validateSearch`（:206-211）末尾追加一行：

```tsx
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.block === 'string' && search.block.length > 0 ? { block: search.block } : {}),
    ...(typeof search.q === 'string' && search.q.length > 0 ? { q: search.q } : {}),
    ...(search.mode === 'edit' ? { mode: 'edit' as const } : {}),
  }),
```

3d. `DocumentRoute`：`const { block, q } = documentRoute.useSearch();` 改为 `const { block, q, mode } = documentRoute.useSearch();`；在 `useDocumentHistoryDepartureGuard({...})` 之后、`return` 之前插入：

```tsx
  // A `?mode=edit` search param is the one-time edit intent raised by page
  // creation. Capture it into state immediately (render-phase adjustment is
  // StrictMode-safe), then strip the param so refresh and history traversal
  // never re-apply the intent to an already existing page.
  const [previousDocumentId, setPreviousDocumentId] = useState(documentId);
  const [editIntentDocumentId, setEditIntentDocumentId] = useState<string | null>(
    mode === 'edit' ? documentId : null,
  );
  if (previousDocumentId !== documentId) {
    setPreviousDocumentId(documentId);
    setEditIntentDocumentId(mode === 'edit' ? documentId : null);
  }
  useEffect(() => {
    if (mode !== 'edit') return;
    void navigate({
      to: '/documents/$documentId',
      params: { documentId },
      search: {
        ...(block === undefined ? {} : { block }),
        ...(q === undefined ? {} : { q }),
      },
      replace: true,
      state: state => state,
      resetScroll: false,
    });
  }, [mode, documentId, block, q, navigate]);
```

3e. `DocumentRoute` 的 JSX 中 `<DocumentWorkspace documentId={documentId}` 之后加一行：

```tsx
      initialViewMode={editIntentDocumentId === documentId ? 'edit' : 'browse'}
```

3f. `DocumentWorkspaceProps` 接口加 `initialViewMode?: ('browse' | 'edit') | undefined;`，`DocumentWorkspace` 函数解构加 `initialViewMode,`，并透传给 `DocumentPage`：

```tsx
    <DocumentPage
      documentId={documentId}
      initialViewMode={initialViewMode}
```

- [ ] **Step 4: 运行确认通过**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/app/app.test.tsx`
Expected: 新用例 PASS。既有用例此时可能有失败（默认浏览态），在 Task 4 修正——本步只需新用例通过。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/app/app.tsx apps/web/src/features/documents/use-create-page.ts apps/web/tests/unit/app/app.test.tsx
git commit -m "feat(web): 新建页面经一次性编辑意图导航并默认浏览态"
```

---

### Task 3: 页面模式状态与切换 UI（document-page + shell + CSS）

**Files:**
- Test: `apps/web/tests/unit/features/documents/document-page.test.tsx`
- Modify: `apps/web/src/features/documents/document-page.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`
- Modify: `apps/web/src/styles/workspace.css`

- [ ] **Step 1: 写失败测试**

1a. `renderPage` helper（:437-491）增加选项：参数解构加 `initialViewMode,`，参数类型加 `initialViewMode?: 'browse' | 'edit';`，`<DocumentPage` 上透传 `initialViewMode={initialViewMode}`。

1b. 文件末尾追加用例：

```tsx
it('opens in browse mode and enters edit only through the explicit toggle', async () => {
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new RecordingDraftRepository(), initialViewMode: 'browse' });
  await screen.findByRole('heading', { name: 'Today' });
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(screen.queryByRole('textbox', { name: '页面标题' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '交给助手' })).not.toBeInTheDocument();
  expect(screen.getByRole('group', { name: '页面模式' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Today');
  expect(document.activeElement).toBe(document.body);
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toBe(editor);
  expect(screen.getByRole('group', { name: '页面模式' })).toBeVisible();
});

it('keeps content and local draft when toggling between edit and browse', async () => {
  const api = new TestDocumentApi();
  const drafts = new RecordingDraftRepository();
  renderPage({ api, drafts, initialViewMode: 'browse' });
  await screen.findByRole('heading', { name: 'Today' });
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  fireEvent.input(editor, { target: { textContent: 'Server content!' } });
  await waitFor(() => expect(api.updates.length + draftsCalls(drafts)).toBeGreaterThan(0));

  await userEvent.click(screen.getByRole('button', { name: '浏览' }));
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(editor.textContent).toContain('Server content!');
  expect(screen.getByRole('group', { name: '页面模式' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: '编辑' }));
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  expect(editor.textContent).toContain('Server content!');
});
```

注：`draftsCalls` 不可用——`RecordingDraftRepository` 未暴露调用计数。改用可观察行为：输入后先等 `api.updates.length > 0`（saveDelayMs=0 自动保存到服务器），删除上面 `draftsCalls` 表达式，直接：

```tsx
  await waitFor(() => expect(api.updates.length).toBeGreaterThan(0));
```

（最终测试代码以此为准，不要引入 `draftsCalls`。）

```tsx
it('blocks switching to browse while an upload is running and unlocks after it lands', async () => {
  const pendingUpload = deferred<AssetMetadata>();
  const assetApi: AssetApi = { upload: () => pendingUpload.promise };
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new RecordingDraftRepository(), assetApi });
  await screen.findByRole('textbox', { name: '正文编辑器' });
  const picker = document.querySelector<HTMLInputElement>('input[data-asset-kind="image"]');
  expect(picker).not.toBeNull();
  await userEvent.upload(picker!, new File(['png'], 'pending.png', { type: 'image/png' }));
  expect(await screen.findByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
  const browseToggle = screen.getByRole('button', { name: '浏览' });
  expect(browseToggle).toHaveAttribute('aria-disabled', 'true');
  expect(browseToggle).toHaveAttribute('title', '有文件正在上传，完成或移除后才能切换模式。');

  await act(async () =>
    pendingUpload.resolve({ id: 'asset-1', filename: 'pending.png', mimeType: 'image/png', size: 3 }),
  );
  await waitFor(() => expect(browseToggle).not.toHaveAttribute('aria-disabled'));
  await userEvent.click(browseToggle);
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(editor.querySelector('img')).not.toBeNull();
});

it('blocks switching to browse while editor composition is active', async () => {
  const api = new TestDocumentApi();
  renderPage({ api, drafts: new RecordingDraftRepository() });
  const editor = await screen.findByRole('textbox', { name: '正文编辑器' });
  editor.focus();
  fireEvent.compositionStart(editor);
  const browseToggle = screen.getByRole('button', { name: '浏览' });
  expect(browseToggle).toHaveAttribute('aria-disabled', 'true');
  fireEvent.compositionEnd(editor);
  await waitFor(() => expect(browseToggle).not.toHaveAttribute('aria-disabled'));
});

it('does not render the mode switch while loading or on error', async () => {
  const api = new TestDocumentApi();
  const pending = deferred<DocumentSnapshot>();
  vi.spyOn(api, 'getDocument').mockReturnValue(pending.promise);
  renderPage({ api, drafts: new RecordingDraftRepository(), initialViewMode: 'browse' });
  expect(await screen.findByText('正在加载文档…')).toBeVisible();
  expect(screen.queryByRole('group', { name: '页面模式' })).not.toBeInTheDocument();

  const failing = new TestDocumentApi();
  failing.getError = new DocumentNotFoundError();
  renderPage({ api: failing, drafts: new RecordingDraftRepository(), initialViewMode: 'browse' });
  expect(await screen.findByText('无法加载此文档。')).toBeVisible();
  expect(screen.queryByRole('group', { name: '页面模式' })).not.toBeInTheDocument();
});
```

注意：`AssetMetadata` 已在文件头 import（`import type { AssetApi, AssetMetadata } from ...`）；确认 `deferred`/`act`/`userEvent`/`fireEvent`/`DocumentNotFoundError` 均已在文件头 import（此前阅读确认存在）。

- [ ] **Step 2: 运行确认失败**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/documents/document-page.test.tsx -t "browse"`
Expected: FAIL（无“页面模式”分组、无“编辑”按钮）。

- [ ] **Step 3: 实现 document-page.tsx**

3a. `DocumentPageProps` 接口加：

```tsx
  initialViewMode?: ('browse' | 'edit') | undefined;
```

3b. `LoadedDocumentPageProps` 加（必填，由 Entry 提供默认值）：

```tsx
  initialViewMode: 'browse' | 'edit';
```

3c. `DocumentPageEntry` 参数解构加 `initialViewMode = 'edit',`，并在其渲染 `<LoadedDocumentPage key={documentId} ...>` 时透传 `initialViewMode={initialViewMode}`。

3d. `LoadedDocumentPage` 解构参数加 `initialViewMode,`；在 `useDocumentEditingSession(...)` 解构之后加入：

```tsx
  const [viewMode, setViewMode] = useState<'browse' | 'edit'>(initialViewMode);
  const [editorComposing, setEditorComposing] = useState(false);
  const viewModeLockedReason =
    hasPendingUploads
      ? '有文件正在上传，完成或移除后才能切换模式。'
      : editorComposing
        ? '正在输入文字，请结束输入后再切换模式。'
        : undefined;
  const handleCompositionChange = (composing: boolean) => {
    setEditorComposing(composing);
    updateCompositionState(composing);
  };
  const changeViewMode = (mode: 'browse' | 'edit') => {
    setViewMode(mode);
  };
```

3e. `DocumentEditor` JSX 两处：

```tsx
          editable={
            viewMode === 'edit' &&
            !editingDisabled &&
            !preparingCreation &&
            !createPageBusy &&
            agentApplying !== document.id
          }
```

```tsx
          onCompositionChange={handleCompositionChange}
```

3f. `WorkspaceContent` JSX 增加：

```tsx
        viewMode={viewMode}
        onViewModeChange={changeViewMode}
        viewModeChangeDisabledReason={viewModeLockedReason}
```

- [ ] **Step 4: 实现 workspace-shell.tsx**

4a. `WorkspaceShellProps` 在 `documentEditingDisabled` 之后加：

```tsx
  viewMode?: ('browse' | 'edit') | undefined;
  onViewModeChange?: ((mode: 'browse' | 'edit') => void) | undefined;
  viewModeChangeDisabledReason?: string | undefined;
```

4b. `WorkspaceShell({...})` 解构在 `documentEditingDisabled = false,` 后加 `viewMode, onViewModeChange, viewModeChangeDisabledReason,`。

4c. 组件内（`agentTrigger` ref 附近）加状态与派生值：

```tsx
  const [titleComposing, setTitleComposing] = useState(false);
  useEffect(() => setTitleComposing(false), [currentDocumentId]);
  const viewModeSwitchLockedReason =
    viewModeChangeDisabledReason ?? (titleComposing ? '正在输入标题，请结束输入后再切换模式。' : undefined);
```

4d. 顶栏：在页面操作 `<div className="flex shrink-0">...</div>` 与保存状态 `<div ... className={`save-status ...`}>` 之间插入：

```tsx
              {viewMode === undefined || onViewModeChange === undefined || documentLoading ? null : (
                <div className="view-mode-switch" role="group" aria-label="页面模式">
                  {(['browse', 'edit'] as const).map(candidate => {
                    const active = viewMode === candidate;
                    const blocked = active || viewModeSwitchLockedReason !== undefined;
                    const label = candidate === 'browse' ? '浏览' : '编辑';
                    return (
                      <button
                        key={candidate}
                        type="button"
                        className={active ? 'view-mode-option is-active' : 'view-mode-option'}
                        aria-pressed={active}
                        aria-disabled={blocked || undefined}
                        title={
                          active
                            ? undefined
                            : viewModeSwitchLockedReason !== undefined
                              ? viewModeSwitchLockedReason
                              : `切换到${label}模式`
                        }
                        onClick={() => {
                          if (!blocked) onViewModeChange(candidate);
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
```

4e. 标题块条件改为（浏览态渲染 h1，且浏览态下 textarea 的 IME 会锁定切换）：

```tsx
            {onDocumentTitleChange === undefined || (!documentLoading && viewMode === 'browse') ? (
              <h1 className="mt-0 mb-6 text-[clamp(2rem,4vw,2.75rem)] leading-[1.1] tracking-[-0.04em]">
                {documentTitle}
              </h1>
            ) : (
              <textarea
                className="document-title-input"
                aria-label="页面标题"
                rows={1}
                value={documentTitle}
                disabled={documentLoading || documentEditingDisabled}
                onCompositionStart={() => setTitleComposing(true)}
                onCompositionEnd={() => setTitleComposing(false)}
                onKeyDown={event => {
                  if (event.key === 'Enter') event.preventDefault();
                }}
                onChange={event => onDocumentTitleChange?.(event.currentTarget.value.replace(/[\r\n]+/g, ' '))}
              />
            )}
```

- [ ] **Step 5: 实现 workspace.css**

在 `.save-status-trigger` 相关规则块后（`:workspace.css` 约 :415 之后、`.document-title-input` 之前的同层 `@layer` 内）追加：

```css
  .view-mode-switch {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--border-subtle);
    border-radius: 999px;
  }

  .view-mode-option {
    border: 0;
    border-radius: 999px;
    padding: 0.125rem 0.625rem;
    background: transparent;
    color: var(--text-secondary);
    font-size: 0.75rem;
    line-height: 1.25rem;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--motion-fast) ease,
      color var(--motion-fast) ease;
  }

  .view-mode-option:hover {
    background: var(--surface-hover);
  }

  .view-mode-option[aria-disabled='true'] {
    cursor: default;
  }

  .view-mode-option[aria-disabled='true']:hover {
    background: transparent;
  }

  .view-mode-option.is-active {
    background: var(--surface-selected);
    color: var(--text-primary);
  }
```

（CSS 类名/变量与 `.save-status` 系列一致；实现时如发现窄屏断点把顶栏换行处理有冲突，按实测微调 `max-[719px]` 行为，但切换必须保持可见。）

- [ ] **Step 6: 运行确认通过**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/documents/document-page.test.tsx`
Expected: 新用例 PASS；既有用例不受影响（`initialViewMode` 缺省 'edit'）。

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/features/documents/document-page.tsx apps/web/src/features/workspace/workspace-shell.tsx apps/web/src/styles/workspace.css apps/web/tests/unit/features/documents/document-page.test.tsx
git commit -m "feat(web): 页面模式状态与顶栏浏览编辑切换"
```

---

### Task 4: 修正受影响的既有单元测试并跑受影响验证

**Files:**
- Modify: `apps/web/tests/unit/app/app.test.tsx`（约 :457、:463、:502、:522、:576 附近 + `startPendingImage` 的调用方）

- [ ] **Step 1: 添加编辑模式入口 helper**

`app.test.tsx` 中 `startPendingImage` 之前加：

```tsx
async function enterEditMode() {
  await userEvent.click(await screen.findByRole('button', { name: '编辑' }));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true'),
  );
}
```

- [ ] **Step 2: 逐个修正既有用例**

规则：
- 只用标题 textbox **验证加载完成** 的断言（如 checkpoint gate 测试 `await screen.findByRole('textbox', { name: '页面标题' })`），改为 `await screen.findByRole('heading', { name: 'History B' })` 等对应标题。
- 实际**输入标题/正文**的步骤（'checkpoints saved changes before browser Back and Forward...'、'mounts the interactive document editor...'、'startPendingImage' 的三个调用方、'prompts once for an explicit page switch...' 等），在加载断言后插入 `await enterEditMode();`。
- 上传类测试（logout、back/forward upload、explicit page switch）在 `startPendingImage()` 之前加 `await enterEditMode();`。

- [ ] **Step 3: 运行 web 全部单元测试**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit`
Expected: 全部 PASS（记录数量，不在报告中虚报）。

- [ ] **Step 4: 类型检查与 lint（仅受影响范围）**

Run: `corepack pnpm check:changed && corepack pnpm lint`
Expected: 无类型错误、无 lint 告警。

- [ ] **Step 5: 提交**

```bash
git add apps/web/tests/unit/app/app.test.tsx
git commit -m "test(web): 既有路由用例先进入编辑态再输入"
```

---

### Task 5: e2e helper 与受影响 spec 更新

**Files:**
- Create: `apps/web/tests/e2e/support/edit-mode.ts`
- Modify: 打开已有文档后需要输入的 spec（预计含 editor-flow、writing-controls、block-interactions、clipboard-flow、direct-assets、assets-flow、version-history、navigation-history、table-editing-layout、format-toolbar-layout、editor-controls-layout、editor-selection-layout、editor-block-states、recovery-flow、trash-import、knowledge-organization、workspace-export、mermaid-layout、code-reading-layout、rich-media-fixture 等——以实际逐个检查为准，凡是“打开已有页 → 输入”的步骤都要先进入编辑态；纯浏览断言的 spec 不动）

- [ ] **Step 1: 创建 helper**

```ts
import { expect, type Page } from '@playwright/test';

/** Existing pages open in browse mode; editing requires the explicit toggle. */
export async function enterEditMode(page: Page) {
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
}
```

- [ ] **Step 2: 机械更新 spec**

对每个“打开已有文档后输入”的 spec：import helper，在导航到文档并等待编辑器出现之后、第一次输入/按键之前插入 `await enterEditMode(page);`。新建页面流程（点击“新建页面”后输入）不需要插入——新页经一次性意图直接落在编辑态。逐个 spec 打开核对，不做批量猜测。

- [ ] **Step 3: 尝试运行（环境受限时如实记录）**

Run: `corepack pnpm test:e2e:chromium`（需要隔离服务与测试账号）
Expected: 若本机无法启动隔离环境，则记录跳过原因，不伪造结果。

- [ ] **Step 4: 提交**

```bash
git add apps/web/tests/e2e
git commit -m "test(web): e2e 用例先进入编辑态再操作已有页面"
```

---

### Task 6: 文档同步、代码 review 与交付报告

**Files:**
- Modify: `docs/user-guide.md`（浏览/编辑模式一节）
- Modify: 如 `docs/README.md` 有索引需要同步则一并更新

- [ ] **Step 1: 更新 user-guide**

在合适章节（编辑器/页面操作附近）加入：
- 打开已有页面（树导航、搜索、直链、刷新、前进/后退）默认浏览态：可选中复制、缩放图片、查看图表、使用目录/搜索/反链定位、选中后交给助手。
- 顶栏“已保存”旁有“浏览 / 编辑”切换，当前模式高亮；键盘可操作（Tab + Enter）。
- 新建页面直接进入编辑态；该意图只生效一次，刷新或历史导航回到该页面仍是浏览态。
- 上传未完成或正在输入（编辑器/标题 IME）时切换暂不可用并显示原因。
- 浏览/编辑切换不影响保存状态显示与自动保存。

- [ ] **Step 2: 浏览器实测（能启动则做）**

Run: `corepack pnpm dev:infra && corepack pnpm dev`（需 Docker）
浏览器核对清单（逐项记录证据）：
1. 打开已有页面默认浏览态；正文不可编辑、标题为只读大标题。
2. 文章中部切换到编辑：阅读位置与选区不跳；工具栏无布局跳动。
3. 浏览态下图片/代码块/图表/附件无编辑入口；选中文字后“交给助手”可见可用。
4. 编辑↔浏览往返：内容、草稿、保存状态不变。
5. 新建页面直接编辑态，URL 无 `mode` 参数；刷新后浏览态。
6. 上传中切换被阻止且显示原因；完成后可切换且图片保留。
7. 窄屏（≤719px）切换按钮可见可点；键盘 Tab+Enter 可切换。

无法启动环境时如实报告“未做浏览器实测”及原因。

- [ ] **Step 3: 代码 review**

使用 superpowers:requesting-code-review 技能对整个分支 diff 做 review，重点：单一模式来源、编辑入口是否全部受 `editable`/模式约束、保存/草稿/上传/历史不受影响、无编辑器重建回归。发现问题即修。

- [ ] **Step 4: 最终验证**

Run: `corepack pnpm format:check`（如漂移则 `corepack pnpm format` 后重跑受影响测试）
Run: `git diff --check`
Expected: 无漂移、无空白错误。

- [ ] **Step 5: 交付报告**

报告内容：范围与关键设计（模式归属、一次性意图、锁定规则）、实际执行的验证与结果、未验证项与环境限制、分支 `.worktrees/view-edit-mode` 上的提交列表。

---

## Self-Review 结论

- **Spec 覆盖**：默认浏览（Task 2/3）、一次性意图（Task 2）、切换 UI 位置/可键盘/无无效态（Task 3）、浏览态写入入口约束（Task 1 + 既有 `editable` 机制，浏览器实测复核）、上传/输入法锁定（Task 3）、保存/草稿/历史/助手不受影响（Task 1/3 断言 + review）、滚动选区（Task 6 实测）、e2e 与文档（Task 5/6）。
- **占位符扫描**：无 TBD/TODO；所有代码步骤给出完整代码；Task 4/5 的“逐个核对”是对既有文件的机械修改，规则已明确。
- **类型一致性**：`initialViewMode`（DocumentPage 可选 / LoadedDocumentPage 必填）、`viewMode`/`onViewModeChange`/`viewModeChangeDisabledReason`、`changeViewMode`、`handleCompositionChange` 各任务间命名一致。

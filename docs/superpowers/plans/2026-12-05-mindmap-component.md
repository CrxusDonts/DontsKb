# 通用思维导图组件（`dontskb-mindmap`）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 DontsKb 打造一套跨编辑器（Web & Flutter `editor-host`）、公开博客与 Web/Flutter Agent 的通用交互思维导图块 `dontskb-mindmap`，支持 Markdown 大纲双向存储、画布直接键盘/拖拽/触控编辑、节点备注、纯矢量 SVG 导出（仅 Web）以及一键展开为下方正文标题骨架。

**Architecture:** 复用版本 10 `codeBlock`（`language: "dontskb-mindmap"`），不升正文 schema 版本、不动数据库迁移与 OpenAPI 契约。底层源码采用受控 Markdown 大纲，由 `@dontskb/editor/rich-blocks` 与 Flutter `rich_block_schema.dart` 共享同一解析规范与测试夹具；Web / `editor-host` / 公开博客按需懒加载 `mind-elixir@6.0.3` 并通过独立按需样式 `@dontskb/editor/browser/mindmap.css`（`--kb-mm-*` 中性令牌）注入工作区 Native 或公开博客蓝灰两套色板；Flutter 原生 Agent 使用纯 Dart `CustomPaint` + `InteractiveViewer` 渲染。

**Tech Stack:** TypeScript 5.9, React 19, Tiptap 3 / ProseMirror, Vite 8, `mind-elixir@6.0.3` (MIT), Flutter / Dart, Java 25 (Prompt resource + JUnit).

**Spec:** [2026-12-05-mindmap-component-design.md](../specs/2026-12-05-mindmap-component-design.md)

## Global Constraints

- 不修改数据库迁移、OpenAPI 契约与 Tiptap schema 版本（保持版本 10）。
- `apps/web/src` 禁止新增任何 `.css` 文件，共享 CSS 总行数须维持 `< 1500`，严禁向会被公开博客共享导入的 `packages/editor/src/browser/rich-blocks.css` 写入工作区 Native 样式。
- `mind-elixir` 仅通过动态导入（Web / 公开博客）或独立可选 bundle `mindmap.js`（`editor-host`）按需加载，不含思维导图的页面零额外首屏负载。
- 公开博客严格沿用独立蓝灰阅读色板，不套用工作区 Native 暖琥珀主题；工作区严禁在暖琥珀/Glow 上使用白字。
- 画布撤销/重做统一路由到外层 ProseMirror 历史栈（`allowUndo: false`），杜绝双栈倒放。
- 保留工作区中任何无关未提交文件（如 `agent-langfuse-observability` 草案）。

## Review Focus

1. **普通未识别非空行防静默丢字**：非流式模式下，源码含无 `#`/`-`/`>` 前缀的普通正文行时，TS 与 Dart 均返回带 1-based 行号的解析错误，保留源码不覆盖。
2. **画布编辑 → 文档撤销/重做闭环**：在导图画布添加/编辑节点后按 `Cmd/Ctrl + Z` 能一步撤回且不触发历史倒放、不丢失原 `codeBlock` 的 `blockId` 与外框尺寸属性。
3. **IME 中文输入与 ProseMirror 键盘隔离**：画布节点编辑框与底部备注输入中敲 `Tab`/`Enter`/`Backspace`/拼音候选时，绝不冒泡触发外层编辑器删块或斜杠菜单。
4. **普通滚轮与移动端单指不劫持页面滚动**：文章流中的导图画布允许页面顺畅垂直滚动，仅 `Ctrl/Cmd + 滚轮` 或工具条缩放；移动端在全屏编辑弹窗内开放单指平移与拖拽。
5. **流式半截输出与超限保护**：Agent 流式逐字输出残缺行（如 `#`、`- `、`> `、未闭合 frontmatter）时不崩溃；超过 250 节点 / 10 层 / 64 KiB 源码拒绝渲染并回退源码提示。

---

### Task 1: `@dontskb/editor` 思维导图数据契约、Markdown 解析/序列化、大纲转换与纯矢量 SVG 导出

**Files:**
- Modify: `packages/editor/src/rich-blocks.ts`
- Modify: `packages/editor/src/browser/syntax-languages.ts`
- Modify: `packages/editor/src/tiptap/slash-items.ts`
- Modify: `packages/editor/src/tiptap/editor-menu-commands.ts`
- Create: `packages/editor/src/browser/mindmap-svg-export.ts`
- Modify: `packages/editor/tests/fixtures/rich-blocks-v1.json`
- Create: `packages/editor/tests/unit/mindmap.test.ts`
- Modify: `packages/editor/tests/unit/rich-block-renderer.test.ts` (if language list asserted)

**Interfaces:**
- Produces from `@dontskb/editor/rich-blocks`:
  - `'dontskb-mindmap'` in `DONTSKB_RICH_BLOCK_LANGUAGES`
  - `MindMapLayout = 'right' | 'left' | 'both'`
  - `MindMapNode = { id: string; text: string; note?: string; children: MindMapNode[] }`
  - `MindMapBlockData = { layout: MindMapLayout; root: MindMapNode; nodeCount: number }`
  - `parseMindMapMarkdown(source: string, options?: { streaming?: boolean }): { ok: true; data: MindMapBlockData } | { ok: false; error: string; pending?: boolean }`
  - `serializeMindMapMarkdown(data: MindMapBlockData): string`
  - `mindMapToOutlineBlocks(data: MindMapBlockData): EditorBlock[]`
  - `mindMapBranchSide(layout: MindMapLayout, index: number, total: number): 'left' | 'right'`
  - `parseRichBlock(language: string | null | undefined, source: string, options?: { streaming?: boolean }): ParsedRichBlock`
- Produces from `@dontskb/editor/browser/mindmap-svg-export`:
  - `renderMindMapToSvg(data: MindMapBlockData, theme: MindMapThemeTokens): string`

- [ ] **Step 1:** 在 `packages/editor/tests/unit/mindmap.test.ts` 编写失败单测，覆盖标题/列表/备注往返、可选 frontmatter、`layout: both` 确定性左右分配、普通非空行带行号报错、流式残缺行容错、250 节点与 10 层上限、`mindMapToOutlineBlocks`（不插 H1、H2/H3/嵌套无序列表/备注段落）、纯矢量 SVG 输出（无 `<foreignObject>`、纯文本转义防 XSS）。
- [ ] **Step 2:** 运行 `corepack pnpm --filter @dontskb/editor test` 确认新测试失败。
- [ ] **Step 3:** 实现 `rich-blocks.ts`、`syntax-languages.ts`、`slash-items.ts`、`editor-menu-commands.ts`、`mindmap-svg-export.ts` 并补充 `rich-blocks-v1.json` 共享样例。
- [ ] **Step 4:** 运行 `corepack pnpm --filter @dontskb/editor test && corepack pnpm --filter @dontskb/editor check` 确认全绿。

---

### Task 2: `@dontskb/editor` 按需懒加载 `mind-elixir@6.0.3` 适配器与独立中性样式

**Files:**
- Modify: `packages/editor/package.json`（安装 `mind-elixir@6.0.3`，新增 `./browser/mindmap.css` 导出）
- Create: `packages/editor/src/browser/mindmap.css`
- Create: `packages/editor/src/browser/mindmap-adapter.ts`
- Create: `packages/editor/tests/unit/mindmap-adapter.test.ts`

**Interfaces:**
- Consumes: `MindMapBlockData`, `MindMapLayout`, `MindMapNode`, `mindMapBranchSide`, `serializeMindMapMarkdown`
- Produces from `@dontskb/editor/browser/mindmap-adapter`:
  - `MindMapThemeTokens` interface（10 个中性颜色与字体字段）
  - `resolveWorkspaceMindMapTheme(element: Element): MindMapThemeTokens`
  - `applyMindMapThemeVariables(element: HTMLElement, tokens: MindMapThemeTokens): void`
  - `toMindElixirData(data: MindMapBlockData)` & `fromMindElixirData(raw: unknown, layout: MindMapLayout): MindMapBlockData`
  - `mountMindMapCanvas(container: HTMLElement, options: MountMindMapOptions): Promise<MindMapCanvasController>`

- [ ] **Step 1:** 安装 `mind-elixir@6.0.3` 到 `packages/editor` 并核实其实际导出类型、CSS 入口、`allowUndo`、`direction`、`bus` 与 `destroy()` 签名。
- [ ] **Step 2:** 编写 `mindmap-adapter.test.ts` 测试 `MindMapBlockData ↔ MindElixirData` 双向转换（含 `note`、`layout: both` 左右方向与空节点兜底）及主题令牌变量映射。
- [ ] **Step 3:** 实现 `mindmap.css`（仅用 `--kb-mm-*` 中性变量，对齐 Stitch 视觉稿的淡点阵画布、温润细灰曲线、选中琥珀浅底墨字与圆角）与 `mindmap-adapter.ts`（懒加载 `mind-elixir`、`allowUndo: false`、普通滚轮透传、移动端单指滚动保护、刷新保持缩放/平移、统一撤销回调与节点操作 API）。
- [ ] **Step 4:** 运行 `corepack pnpm --filter @dontskb/editor test && corepack pnpm --filter @dontskb/editor check`。

---

### Task 3: `apps/web` 思维导图交互组件、编辑器接入、只读正文与 Web Agent 流式支持

**Files:**
- Create: `apps/web/src/features/rich-blocks/mindmap-block.tsx`
- Modify: `apps/web/src/features/rich-blocks/rich-block-view.tsx`
- Modify: `apps/web/src/features/rich-blocks/index.ts`
- Modify: `apps/web/src/features/editor/node-views/code-block-node-view.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/markdown-code-block.tsx`
- Modify: `apps/web/src/features/documents/read-only-document-content.tsx` (如需要额外适配)
- Create: `apps/web/tests/unit/features/rich-blocks/mindmap-block.test.tsx`
- Modify: `apps/web/tests/unit/features/editor/rich-code-block.test.tsx`
- Modify: `apps/web/tests/unit/features/editor/syntax-languages.test.ts`

**Interfaces:**
- Consumes: `@dontskb/editor/rich-blocks`, `@dontskb/editor/browser/mindmap-adapter`, `@dontskb/editor/browser/mindmap-svg-export`
- Produces: `MindMapBlock` React 组件（可编辑/只读、底部备注与移动端触控操作条、右下角缩放/居中/全屏悬浮胶囊、全屏 Dialog 编辑与查看）。

- [ ] **Step 1:** 实现 `MindMapBlock` 与 `RichBlockView` 分发（流式态已解析出节点直接渐进展示，尚无节点/未闭合 frontmatter 展示加载态）。
- [ ] **Step 2:** 在 `CodeBlockNodeView` 接入 `dontskb-mindmap` 编辑回写（`closeHistory` 独立事务、保留 `blockId` 与 `attrs`）、统一文档撤销/重做路由、布局切换、「展开为正文大纲」单次原子事务、纯矢量 SVG 导出、`stopEvent` 事件/IME 隔离与底部 `N 行大纲 · M 个节点` 摘要。
- [ ] **Step 3:** 在 `MarkdownCodeBlock` 为 `dontskb-mindmap` 增加图标与流式卡片支持。
- [ ] **Step 4:** 补充单元测试并运行 `corepack pnpm --filter @dontskb/web test`、`corepack pnpm --filter @dontskb/web check` 及 `corepack pnpm test:tooling`（确认 `style-boundaries.test.ts` 与 `feature-boundaries.json` 100% 通过）。

---

### Task 4: `apps/editor-host`（Flutter macOS & Android 内嵌编辑器）按需 `mindmap.js` 集成

**Files:**
- Create: `apps/editor-host/src/mindmap-entry.ts`
- Modify: `apps/editor-host/vite.optional.config.ts`
- Modify: `apps/editor-host/package.json`
- Modify: `apps/editor-host/src/code-block.ts`
- Modify: `apps/editor-host/tests/code-block.spec.ts`

- [ ] **Step 1:** 创建 `mindmap-entry.ts`（内联 `mind-elixir/style.css` 与 `@dontskb/editor/browser/mindmap.css` 并按需挂载 `window.dontskbMindMapMount`），在 `vite.optional.config.ts` 与 `package.json` 注册 `DONTSKB_EDITOR_FEATURE=mindmap` 输出 `../flutter_client/assets/editor/mindmap.js`。
- [ ] **Step 2:** 在 `apps/editor-host/src/code-block.ts` 接入 `dontskb-mindmap` 懒加载交互画布、底部备注与触控节点操作条、全屏弹窗、布局切换、「展开为正文大纲」、统一文档撤销路由与 `stopEvent` 隔离（不提供导出 SVG）。
- [ ] **Step 3:** 补充 Playwright 测试并运行 `corepack pnpm --filter @dontskb/editor-host build && corepack pnpm --filter @dontskb/editor-host check && corepack pnpm --filter @dontskb/editor-host test`。

---

### Task 5: `backend/blog/frontend` 公开博客独立蓝灰主题按需只读渲染

**Files:**
- Modify: `backend/blog/frontend/src/lib/reader.ts`
- Modify: `backend/blog/frontend/tests/rich-blocks.test.ts`

- [ ] **Step 1:** 在 `reader.ts` 为 `dontskb-mindmap` 定义独立蓝灰双态 `BLOG_MINDMAP_THEME`（对齐 `mermaid.ts`），动态 `import('@dontskb/editor/browser/mindmap-adapter')` 挂载只读思维导图（缩放、平移、折叠、点击节点看只读备注、全屏放大查看、跟随博客主题切换、折叠源码兜底）。
- [ ] **Step 2:** 补充博客前端单测并运行 `corepack pnpm --filter @dontskb/blog test && corepack pnpm --filter @dontskb/blog check && corepack pnpm --filter @dontskb/blog build`。

---

### Task 6: `backend/agent` 提示词规范更新与契约测试

**Files:**
- Modify: `backend/agent/src/main/resources/agent-prompts/reference/rich-blocks.md`
- Modify: `backend/agent/src/test/java/com/donts/backend/agent/CandidateReadTest.java`

- [ ] **Step 1:** 在 `rich-blocks.md` 补充 `dontskb-mindmap` 极简说明（何时使用 + `#`/`##`/`-`/缩进 `>` 语法规则）。
- [ ] **Step 2:** 更新 `CandidateReadTest` 断言并运行 `cd backend && ./mvnw -pl agent test -Dtest=CandidateReadTest,PromptResourceContractTest`。

---

### Task 7: `apps/flutter_client` Flutter 原生 Agent 对话思维导图渲染

**Files:**
- Modify: `apps/flutter_client/lib/features/agent/rich_blocks/rich_block_schema.dart`
- Create: `apps/flutter_client/lib/features/agent/rich_blocks/rich_mindmap_block.dart`
- Modify: `apps/flutter_client/lib/features/agent/rich_blocks/rich_block_view.dart`
- Modify: `apps/flutter_client/lib/features/agent/rich_blocks/agent_rich_code_block.dart`
- Modify: `apps/flutter_client/lib/features/agent/rich_blocks/rich_blocks.dart`
- Modify: `apps/flutter_client/test/features/agent/rich_blocks_test.dart`

- [ ] **Step 1:** 在 `rich_block_schema.dart` 新增 `'dontskb-mindmap'`、`RichMindMapLayout`、`RichMindMapNode`、`RichMindMapData`、`RichBlockParsedMindMap` 与与 TS 100% 一致的 `parseMindMapMarkdown`（支持 `streaming`、严格普通行报错、250 节点 / 10 层 / 64 KiB 限制、`layout: both` 一致左右分配）。
- [ ] **Step 2:** 实现纯原生 Dart `RichMindMapBlock`（递归子树高度布局、`CustomPaint` 贝塞尔连线、`InteractiveViewer` 平移缩放、节点折叠/展开、点击带备注节点展示底部备注条、全屏 Dialog 放大、流式渐进渲染、遵守 Native 令牌与零 `BackdropFilter` 护栏）。
- [ ] **Step 3:** 接入 `RichBlockView` 与 `AgentRichCodeBlock`，补充 Widget 与解析单测并运行 `cd apps/flutter_client && flutter test test/features/agent/rich_blocks_test.dart`。

---

### Task 8: 真实浏览器 E2E、文档同步与最终验证发版

**Files:**
- Create / Modify: `apps/web/tests/e2e/editor-mindmap.spec.ts` (或扩展 `editor-slash-contract.spec.ts`)
- Modify: `docs/content-contracts.md`
- Modify: `docs/user-guide.md`

- [ ] **Step 1:** 运行真实浏览器 Playwright E2E 验证斜杠插入、画布编辑回写、IME 组合态隔离、文档撤销/重做闭环、展开为正文大纲与一次撤销、纯矢量 SVG 导出。
- [ ] **Step 2:** 同步更新 `docs/content-contracts.md` 与 `docs/user-guide.md`，运行 `git diff --check`。
- [ ] **Step 3:** 按仓库发版流程核对构建、提交、推送与发布验证。

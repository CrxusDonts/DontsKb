# HTML 内容实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax.

**Goal:** 私有保存 AI 生成的 HTML，在正文直接插入或独立保存为普通页面，保留交互、源码与历史。

**Architecture:** 版本 8 的 htmlEmbed 引用不可变 assets；现有保存事务维护搜索、引用与历史。Web 输入草稿、隔离预览与 NodeView 接入现有编辑器，公开契约同步 SDK/CLI/助手。

**Tech Stack:** 严格 TypeScript、Tiptap 3、React、Be UI、Tailwind v4、Nest、PostgreSQL、Vitest/Playwright。

**交付授权更新：** 用户已明确要求验证完成后提交、合并到 `main` 并推送；取代实现阶段的 Git 停止边界。实际验收见 [验收记录](2026-10-05-html-content-verification.md)。

**Spec:** [设计](../specs/2026-10-05-html-content-design.md)、[UI/UX 审阅](../specs/2026-10-05-html-ui-ux-review.md)。

## Global Constraints

- Worktree `/Users/donts/.codex/worktrees/html-content/DontsKb`，分支 `codex/html-content`，基点 `f7042391ee452aaa58642650f3162c3b3e971919`。
- 默认加载外部资源；HTML 最大 5 MiB、UTF-8，原始字节不可变。
- 节点字段：blockId、assetId、filename、mimeType=text/html、size、title(1–200)、caption(nullable ≤2000)、height(280–960)、externalResources(boolean)。
- 内容版本 8，1–7 的 schema 不改；普通 html 代码围栏不执行。
- sandbox 仅 allow-scripts，无 same-origin、导航、表单或下载；无凭据，原始附件是私有安全下载。
- 草稿先持久化，确认 active 资产后插入；跨身份/会话晚到结果不能写入新目标。
- 保留暖白/墨色/灰绿与现有控件；手机按钮 ≥44×44px、输入 16px。
- 数据库测试只用显式 TEST_DATABASE_URL；不读写日常库、不覆盖环境文件。
- 不提交、推送、合并、部署；验证按影响面，不新增 CSS/文案断言矩阵。

## Review Focus

- base/meta/嵌套 frame、应用 origin 和私网 URL 不能绕过运行策略。
- 读取/上传失败、关闭或身份变化时保留草稿，并拒绝错误插入目标。
- 大文件、非法 UTF-8、伪装普通文本、错误 MIME 元数据不能进入 HTML 块。
- 替换、复制、撤销和历史保持正确资产，不联动其他块或删除旧文件。
- Markdown/ZIP 重导入映射正确资产，缺文件不静默丢失。

## Task 1: 正文与交换契约

**Files:** packages/editor/src/tiptap/html-embed.ts、content-schema-version.ts、content-definitions.ts、tiptap/block-id.ts、tiptap/create-content-extensions.ts、markdown/markdown-codec.ts、markdown/markdown-node-handlers.ts、index.ts；editor 单元测试。

**Interfaces:** HtmlEmbed、HtmlEmbedAttributes、parseHtmlEmbedAttributes(value)、ContentExtensionOptions.htmlEmbed；v8 capabilities 和 dontskb-html directive。

- [ ] 写失败测试：v8 接受/v7 拒绝，严格字段与边界；搜索/资源引用；复制新 ID；有上下文 Markdown 往返和缺文件告警。
- [ ] 运行 editor 定向测试，确认缺少 HTML 契约导致失败。
- [ ] 实现节点、v8 门控、资源投影、导出和导入映射；源码不进正文 JSON。
- [ ] 运行 editor test/check，修复实际回归，记录结果。

## Task 2: 私有资产与服务器引用

**Files:** apps/api/src/modules/assets/domain/asset.ts、asset-storage-key.ts、application/asset-service.ts、interfaces/http/asset.controller.ts、asset.dto.ts、infrastructure/s3-asset-storage.ts；modules/knowledge/infrastructure/drizzle-document-write-adapter.ts；相关测试。

**Interfaces:** 原资产上传支持 text/html；HTML 专属大小/编码/扩展名校验；/api/v1/assets/:id/content 使用鉴权、attachment/nosniff，HTML access 不返回可执行对象 URL；节点元数据匹配工作区 active 资产。

- [ ] 写失败测试：multipart/直传 HTML、原字节、5 MiB/UTF-8，文本伪装仍拒绝；私有读取响应与错误归属。
- [ ] 运行 assets 定向测试，确认尚不支持 HTML。
- [ ] 实现专属校验、安全读取与资产引用元数据匹配，复用确认事务。
- [ ] 运行 assets 单元/HTTP 和 API check；专用库验证引用/历史保护。

## Task 3: 运行文档构建器

**Files:** apps/web/src/features/html/html-runtime.ts；tests/unit/features/html/html-runtime.test.ts。

**Interfaces:** buildHtmlRuntime(source, {externalResources, excludedOrigins, instanceId}) 返回 {srcdoc, externalOrigins}；消息类型 dontskb-html-status，只有 instanceId/status，无源码、凭据或私有 URL。

- [ ] 写失败测试：去除 base/meta refresh/原 CSP/嵌套帧；静态 HTTPS 来源及 CDN 配套；应用 origin、私网、HTTP 排除；内联 JS 保留。
- [ ] 定向运行，确认构建器缺失。
- [ ] 惰性 HTML/CSS 解析，任何原脚本之前注入 CSP；无宽泛 https 通配，connect-src 禁止；ready/error/violation 状态有界。
- [ ] 运行定向测试/check；实际脚本隔离由 Task 6 浏览器证明。

## Task 4: 输入草稿与正文界面

**Files:** features/html/html-draft-store.ts、html-dialog.tsx、html-preview.tsx、html-node-view.tsx、html.css；features/editor/document-editor.tsx、slash-items.ts、editor-menu-commands.ts、format-toolbar.tsx；Web 定向测试。

**Interfaces:** HtmlDialog 确认上传后返回完整 HtmlEmbedAttributes；HtmlServicesProvider 接收文档/工作区、AssetApi、pending 通知；createHtmlNodeViewExtension() 注入 Task 1 扩展。

- [ ] 写失败测试：空内容、文件校验、IndexedDB 草稿恢复、旧预览提示、上传失败保留、身份/锚点失效拒绝插入。
- [ ] 运行定向组件测试，确认目前缺少能力。
- [ ] 实现本地持久草稿和确认后插入，不先创建空 HTML 块；复用上传 API，保存阶段明确。
- [ ] 接入 /html、工具栏、拖文件；映射捕获选区，插入/替换单次撤销，只读隐藏修改控件。
- [ ] 实现预览/源码、展开、暂停、重试、下载、替换、复制和高度设置；隐藏/离屏释放实例，重新运行提示临时状态重置。
- [ ] 运行组件测试、Web check/build，修复本轮回归。

## Task 5: 独立保存与消费者

**Files:** workspace-shell.tsx、use-create-page.ts 及文档 API 客户端；imports/application/workspace-import-parser.ts、workspace-import-plan.ts；apps/cli/src/resources.ts；SDK/CLI/Agent 实际消费者及文档。

**Interfaces:** 普通页面创建时写初始 HTML 正文，沿用 operation ID 和事务；ZIP directive 使用 Task 1 映射；CLI assets upload 能识别 HTML，通用 changes 插入/替换。

- [ ] 写失败测试：新建失败/未知结果保留、ZIP 重导入、CLI MIME 识别。
- [ ] 新建入口提供保存 HTML，不新建作品库/数据库表；保留页面离开保护。
- [ ] 扩展导入 MIME，SDK/CLI/Agent 使用共同契约，助手写入仍需提案审批。
- [ ] 运行受影响消费者测试；API 契约更新生成 OpenAPI 和 CLI schema，不手改生成文件。

## Task 6: 验收与文档

**Files:** tests/e2e/html-content-fixture.spec.ts 与隔离夹具、必要 integration；docs/content-contracts.md、assets-api.md、media-operations.md、cli.md、testing-and-environments.md；验收记录。

- [ ] 真实浏览器验证交互、父 DOM/存储隔离、外部策略/无凭据/导航约束、关闭/身份清理。
- [ ] 验证插入选区与撤销、失败重试、替换、只读历史；375/768/1440、双主题、键盘、横屏、放大文字。
- [ ] 显式专用库验证引用、历史、回执、恢复、导入；缺环境就报告具体缺项。
- [ ] 同步文档，受影响包 test/check/build、静态检查、生成差异及 git diff --check。
- [ ] 整体代码审阅，修复实际缺陷，报告 worktree/分支与证据；不推送部署。

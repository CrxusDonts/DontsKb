# 编辑页媒体块换肤（03-05）

对应 [Task 5](../superpowers/plans/2026-11-08-redesign-03-editor.md#task-5媒体与嵌入块换肤)。本工作树只改媒体组件及其测试，合并后由主线处理下面的旧规则。

## 组件约定

- 媒体外框与预览使用 10px 圆角、`--kb-line` 描边和实色 `--kb-surface`；选中轮廓为 `2px solid var(--kb-primary)`，外偏移 2px。尺寸手柄为 10px 强调色圆点、2px 白描边，保留独立的大触控命中区、预览与单次提交/撤销。
- 块排版浮条采用 kit Button、Lucide、`kb-glass`、12px 圆角和 `--kb-shadow-overlay`。图片设置改为 kit Popover、Input、Segmented，支持宽度预设、对齐、块高度、替代文字和替换文件；Popover 在 `.workspace-main` 与视口内避让。
- 附件为单行卡片，按类型显示 FileText/FileArchive，文件名 13px，体积 12px 次级文字，右侧下载。上传占位与取消沿既有控制器，只覆盖外观。
- 图片查看器使用 kit Dialog，深色画布、右上关闭和 ZoomIn/ZoomOut/RotateCcw；保留焦点返回、Escape、滚轮/手势缩放与原始大小。Portal 挂载后才测量画布与建立滚动锁。
- Draw.io 预览为实色，编辑按钮 secondary、小号；空态有图标、文字与创建按钮。现有原生“放弃修改”确认仍在顶层，`diagram.css` 显式允许该确认接收指针事件，避免 kit 模态的 body 指针限制拦截确认。父对话框将 Escape 的取消事件交给已有的顶层确认，避免一次 Escape 同时关闭确认与编辑器。
- HTML 使用 kit Dialog（最大 1100px，手机全屏）、Tabs、Input、Textarea、Checkbox 与 DropdownMenu。源码/预览通过 TabsContent 关联标签，保留挂载；桌面左右、手机上下排列。草稿队列、提交/取消、上传恢复和账号隔离沿用原实现。
- `html-runtime.ts`、runtime host、隔离脚本、sandbox 与授权资源生命周期不变；`html-preview.tsx` 只更换外框、状态层样式和重试按钮。

## 合并后移除或拆分的旧选择器

以下旧文件不在本任务并行边界内，因此没有修改。新规则在媒体组件 Tailwind 类和 `assets/image-controls.css` 的 utilities 层覆盖；删除时保留仍负责尺寸、容器查询、触控与布局的声明。

`apps/web/src/features/editor/editor.css`：

- `.asset-image img`：旧圆角由媒体组件接管；保留图片尺寸声明。
- `.asset-image figcaption`：旧颜色由 kb token 接管；保留说明排版。
- `.asset-upload-placeholder`：旧颜色、描边、圆角。
- `.asset-upload-failed`：旧错误描边。
- `.asset-upload-copy span`：旧次级颜色、字号。
- `.asset-upload-actions button`：旧按钮颜色、描边、圆角。
- `.asset-upload-actions button:hover`、`.asset-upload-actions button:focus-visible`：旧悬停颜色。
- `.mermaid-preview`：旧背景；保留预览尺寸/排版。
- `.mermaid-message`：旧消息颜色；错误态改用 `--kb-danger`。

`apps/web/src/features/editor/blocks-fidelity.css`：

- `.document-editor-content .code-block.mermaid-block`：旧背景、文字、边框、圆角。
- `.document-editor-content .mermaid-block .code-block-toolbar`：旧背景、颜色、描边、圆角；布局仍归主线。
- `.document-editor-content .mermaid-block .code-block-toolbar button`：旧文字/背景颜色。
- `.document-editor-content .mermaid-block .code-block-toolbar button:hover`：旧悬停颜色。
- `.document-editor-content .mermaid-block .code-block-toolbar button[aria-pressed="true"]`：旧激活颜色。
- `.document-editor-content .mermaid-block .mermaid-preview`：旧背景；保留缩放布局。
- `.mermaid-source-footer`、`.mermaid-source-footer button`：旧颜色、背景、描边。
- `.asset-image-metadata`：旧字号与颜色。
- `.fidelity-attachment`、`.fidelity-attachment .asset-attachment-copy strong`：组件已移除此旧类。
- `.asset-attachment-icon`：外观已由组件 Tailwind 接管。
- `.html-block-toolbar`：旧背景、字体。
- `.html-block-toolbar [aria-label="HTML 查看方式"]`：旧背景、圆角。
- `.html-block-toolbar [aria-label="HTML 查看方式"] button`：旧文字颜色。
- `.html-block-toolbar [aria-label="HTML 查看方式"] button[aria-pressed="true"]`：旧激活颜色、阴影。

`apps/web/src/styles/html.css`（同样未在 Task 5 Files 内）：

- `.html-dialog`：旧宽度、居中方式、表面、描边、文字、阴影，由 kit Dialog 与媒体 utilities 接管。
- `.html-dialog textarea`、`.html-dialog input`：旧背景、颜色、描边、圆角；保留代码区尺寸/字体。
- 手机 `.html-dialog`：旧全屏规则由 kit 和媒体 utilities 接管。

## 验证与环境边界

- 行为测试没有删除；原 details/combobox/region 选择器迁移为 Popover dialog、Segmented radio、Tabs tabpanel，Mermaid 尺寸断言扣除新增的 1px 预览边框。
- 新增独立 HTML fixture 覆盖真实双层 sandbox iframe 的运行、草稿、保存、Escape/焦点返回与三组尺寸/主题；fixture 使用自己的 IndexedDB，不写共享后端。
- 登录截图使用 `03-05` 加时间戳的专用测试页面，保留供复核；没有改账号偏好。端口 5177 的浏览器直传受到现有对象存储 CORS 限制，截图种子通过正式 SDK 的可注入 raw transport 在 Node 完成对象 PUT，再由 Java 完成校验；没有更改服务端、存储或 CORS。截图不能证明 5177 浏览器直传可用。
- 物理中文输入法、原生壳与设备触控未验收；自动化只证明所执行的浏览器场景。

## 本次交付证据

命令在本工作树执行；Vitest/Playwright 工作目录为 `apps/web`。

| 验证 | 结果 |
| --- | --- |
| `corepack pnpm exec vitest run` | 166 个文件、1161 项通过，0 失败 |
| `corepack pnpm exec vitest run tests/unit/features/diagrams/diagram-dialog.test.tsx tests/unit/features/assets/image-controls.test.tsx tests/unit/features/assets/asset-node-view.test.tsx tests/unit/features/html/html-dialog.test.tsx` | 最新针对性回归 39 项通过，0 失败 |
| `E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5177 corepack pnpm exec playwright test image-settings-boundary.spec.ts media-selection.spec.ts rich-media-fixture.spec.ts mermaid-layout.spec.ts signed-images-layout.spec.ts diagrams-fixture.spec.ts html-media-fixture.spec.ts --output=test-results/media-fixtures-final` | Chromium 27 项通过，0 失败 |
| `corepack pnpm --filter @dontskb/web check` | 通过，0 类型错误 |
| `corepack pnpm exec biome check`（仅本次 TS/TSX/CSS 文件） | 24 个文件通过 |
| `git diff --check` | 通过 |

独立只读审查发现 1 个 Important：Draw.io 的原生放弃确认与父 kit Dialog 同时处理 Escape。新增浏览器用例先观察失败，再通过转发原生 cancel 修正；原有确认/重试用例和新增用例均通过。Critical/Minor 无。审查未扩展为物理输入法、Safari 原生手势、真实上传环境或运行时完整安全审计；这些边界保持在交付说明中。

截图位于被忽略的 `apps/web/test-results/redesign/`，包括下列每组的 `1280-light`、`1280-dark`、`375-light` 三个变体：

- `media-{变体}.png`：正文上部与图片选中态。
- `media-bottom-{变体}.png`：Draw.io、Mermaid、HTML 下部。
- `image-settings-{变体}.png`：尺寸、对齐和替代文字。
- `html-dialog-{变体}.png`：源码与预览对话框。
- `viewer-{变体}.png`：图片查看器。

同时保存 `reference-shell-editor.png`、`reference-design-system.png` 供对比。媒体颜色、圆角、浮条与设计 token 对齐；视觉稿没有详细媒体块/对话框场景，本次按 Task 5 补齐。实际 HTML/图片内容保留自身颜色，暗色不会替内容改色；截图账号未开启 Agent，正文宽度与未打开右栏的真实状态对应，和外壳稿打开 Agent 的示例不同。

计划适配：`html-page-dialog.tsx` 只调用共用 HtmlDialog、没有自己的外框，因此无需修改；旧 CSS 因并行边界保留并覆盖。新建 HTML fixture、对应 E2E 和本说明均在任务明确允许范围内，没有边界外改动，也没有删除行为测试。

提交类型适配：计划指定的 `style(web)` 被现有 commit-msg hook 拒绝，仓库提交规范只允许 feat/fix/refactor 等类型；使用 `refactor(web): 重绘媒体与嵌入块`，保留指定 Co-Authored-By，不绕过 hook、不修改提交规则。

## Claude 验收记录（2026-11-09）

- 改动范围在并行边界内；改过的源文件无 `@phosphor-icons/react`。
- 重跑：`check` 通过；单测 166 个文件、1161 个用例通过；全量 fixture E2E 208 通过、23 失败、12 跳过。失败全部在主线 03-01～03-03 的区域（`code-reading-layout`、`editor-controls-layout`、`empty-editor-hint-layout`、`navigation-fidelity`、`outline-layout`、`page-creation-layout`、`selection-toolbar-layout`、`workspace-motion`），媒体块相关 spec 全部通过。主线 03-06 负责修复，合并后再全量复验。
- 登录截图核对：图片、附件、Draw.io、Mermaid、HTML 块外框统一，暗色可读。待合并后复查：Draw.io、Mermaid、HTML 块头标题左侧约 76px 的空白，疑似 `blocks-fidelity.css` 旧规则，删除上文清单中的旧选择器后确认。
- 测试数据：本任务与验收留下的“03-05 媒体块验收”“媒体块验收”文档已移入回收站。
- 环境限制：对象存储 CORS 只允许原有端口，5177 上浏览器直传图片失败；与代码无关。

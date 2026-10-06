# 组件体系迁移实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将通用控件、浮层和反馈迁移到统一的 BeUI 适配体系，保留全站现有业务与输入行为，然后进入收集箱重做。

**Architecture:** 官方 BeUI 源码保存在明确的适配目录，项目公共 UI 暴露稳定接口。定位和编辑语义复用 Floating UI、原生 dialog、Tiptap 及已有树/助手引擎。各业务持有草稿、请求和确认状态，公共 UI 不负责保存或任务执行。

**Tech Stack:** React 19、严格 TypeScript、Tailwind v4、Motion、Phosphor、Floating UI、Vitest、Playwright。

**Spec:** [组件体系统一设计](../specs/2026-10-06-component-system-design.md)。用户于 2026-10-06 批准先迁移组件，再重做收集箱；本计划按该顺序在当前会话执行。

## Global Constraints

- 保留现有主题、reset 与原生表单事件；不启用 Preflight，不覆盖 `.env`，不接触日常/生产数据。
- 组件 40px、紧凑 32px、触摸命中至少 44px；移动输入至少 16px。沿用 Phosphor 和当前动效 Token。
- Select 的键盘、Portal、dialog 内嵌、边缘与滚动定位必须保留；错误就地显示，撤销回执不进入普通通知替换逻辑。
- 不因为组件迁移重写检索、编辑、Agent、内容格式、认证或保存生命周期。
- 使用当前 checkout 的 `codex/components-capture-pipeline` 分支，保留已存在的设计修改。用户随后授权完成后统一提交（含输出与文档超链接修改）；不推送、部署或删除旧数据。
- 扩展采用轻量公共控件复用；如进入共享包，必须避免对 Web 内部源码的跨 app 导入。

## Review Focus

- 空字符串作为合法 Select 值，未知当前值及同名页面不丢失。
- 嵌套选择器 Escape 不关闭父 dialog；关闭后返回有效触发器，卸载清理监听和定位。
- 编辑器工具操作不抢正文选区；中文组合输入期间方向键、Enter 不触发外部切换。
- Checkbox/Switch 保留表单 name/value 与 disabled，mixed 状态和点击标签有效。
- 登录自动填充、密钥保留/清除、textarea 草稿及普通通知/撤销的不同生命周期保持。

### Task 1: 标准选择与字段

**Files:** `apps/web/src/ui/{select,combobox,checkbox,switch,field,textarea,input}.tsx`、`ui/beui/`、`tests/unit/ui/`。

**Interfaces:** Select 继续接收 `value: string`、`onValueChange(value: string): void` 和 option children；支持 disabled、id、aria、renderIcon、default/ghost。Input/Textarea 保留 DOM props/ref；Field 关联 label/description/error。Checkbox/Switch 使用原生输入语义、受控 checked 与 mixed。

- [x] 写并运行失败测试：Select 空值、键盘跳过禁用项、typeahead、Escape/焦点；Field 的错误关联；Checkbox mixed 与原生提交/disabled。
- [x] 纳入官方 BeUI 来源，适配主题与稳定尺寸，复用 Floating UI 定位，不安装装饰依赖。
- [x] 运行 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/ui`；运行 Web check；期望全部通过。

### Task 2: 浮层与反馈公共契约

**Files:** `ui/{dialog,popover,menu,tooltip,inline-notice,status,toast-notice,confirm-action}.tsx`（按现有 TS 入口保留 adapter）、现有 notifications 与 UI 测试。

**Interfaces:** Dialog 支持 controlled open / onOpenChange、title/description、关闭策略与恢复焦点；命令式 `confirmAction` 的 Promise<boolean>、AbortSignal 和单次结束保持。Menu/Popover 共用定位与最内层 Escape，Toast 保留调用者生命周期。

- [x] 写并运行失败测试：嵌套关闭、取消/abort、触发器卸载、菜单跳过禁用项；通知不改变焦点及撤销不被普通通知替换。
- [x] 适配对应 BeUI 呈现，保留原生 top-layer 和现有业务回调，删除替代后的重复外观。
- [x] 运行受影响 UI 测试和 Web check；期望全部通过。

### Task 3: 全站使用点归属与迁移

**Files:** `apps/web/src/features/{settings,auth,captures,search,agent,workspace,documents,imports,exports,trash,editor,assets,media,diagrams,html}/` 的控件与浮层使用点；`styles/` 及专用 CSS。

**Interfaces:** 消费 Task 1/2 的公共组件；15 处选择器按 spec 表格归入 Select / Combobox / PagePicker。保持既有路由、业务回调和草稿。

- [x] 以真实公共组件运行设置、收集、搜索、编辑菜单和助手的现有行为测试；为实际改变的选择检索、字段关联与关闭行为补回归。
- [x] 迁移 Checkbox、Textarea、字段、标准动作和浮层；原生文件输入、contenteditable、树事件和媒体画布保留明确归属。
- [x] 对被替代区域删除旧 CSS；完成原生控件使用点复查，不把树行或菜单项错误改成普通按钮。
- [x] 运行全量 Web 单元测试、Web check、check:deprecations、受影响 lint/format 与构建；期望全部通过。

### Task 4: 桌面与扩展一致性、浏览器验收

**Files:** `apps/browser-extension/src/popup/`、必要的公共 UI 工作区包与主题入口；`apps/web/tests/e2e/` 控件/浮层专项夹具；开发文档与 BeUI 来源记录。

**Interfaces:** 扩展消费轻量公共控件与同一主题；桌面继续使用 Web UI，不引入另一套组件。

- [x] 保持扩展现有收集队列、重试、授权与打开卡片测试；根据共享入口变化运行扩展 check/build/tests。
- [x] 用真实浏览器检查明暗、320/375/768/1024/1440px、reduced-motion、200% 文字、嵌套浮层、编辑焦点与键盘；不接日常库。
- [x] 更新组件来源、开发/使用说明及原生例外登记；运行 `git diff --check`。
- [x] 记录第一阶段验收，再进入收集箱状态流水线实现。

## 后续收集箱阶段

依赖上述公共组件先完成。已批准的行为为三栏整理工作台、未整理/已整理/已归档、链接与生成作为结果、直接归档/恢复、多选批量、合并预览确认、AI 提案确认。实现前依据当前 captures/Agent 存储与 HTTP 契约写独立的收集箱实施计划，遵守增量迁移与专用测试库要求。

## 执行记录

进度保存在本计划对应的本地执行目录。每个阶段记录实际命令、通过/失败结果和偏离方案的理由。计划的提交步骤改为保留本地差异，因为当前没有提交/推送/部署授权。

组件迁移验证于 2026-10-06 完成，当前实现说明见 `docs/components.md`。随后继续收集箱阶段；最终提交与整体复核尚待收集箱完成。

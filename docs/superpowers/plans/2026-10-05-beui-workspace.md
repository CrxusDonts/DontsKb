# Be UI 工作区重设计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 用 Be UI 与 Tailwind 全面实现已确认的安静写作工作区，覆盖所有 Web 路由、编辑控件和共用 macOS 界面。

**Architecture:** 保留业务 hooks、路由、编辑器实例与领域契约。公共 UI 适配 Be UI 源码和 Motion，统一原生控件语义、主题、状态与短促动效。独立 feature 的呈现迁移可分工，主代理负责共享组件、工作区、编辑器和集成验收。

**Tech Stack:** React 19、Tailwind CSS 4、Motion、Phosphor、TanStack Router/Query、Tiptap、Radix Select、Headless Tree。

**Spec:** [完整设计](../specs/2026-10-05-beui-workspace-design.md)

## Global Constraints

- 暖白 `#FBFAF7`、墨色 `#242622`、主要操作 `#35624D`；深色基准见设计表；颜色仅定义在 tokens.css。
- 正文 16px / 1.75，标题 30–32px；手机标题 26px；中文系统字体栈，无在线字体请求。
- 行项目 6px、按钮 8px、卡片 12px、弹窗 16px 圆角；触屏至少 44px 命中区。
- 动效 150–220ms；减少动态效果不播放位移/弹簧，状态仍可辨识。
- 不导入 Preflight；保留既有 blockId、版本、草稿保存、离开检查、认证、私有资源与助手确认契约。
- 公共 Button/Input 维持现有调用接口；新增组件必须声明可访问名称与原生交互语义。
- 保持原有页面树/移动规则、页面深链、浏览/编辑模式、搜索服务端范围；不增加后端能力。
- 只按职责编辑本轮文件；不覆盖无关修改，不提交、推送或部署。

## Review Focus

- 编辑中切换面板、模式或宽度：正文不重挂载，选区、输入法组合与未保存内容保持连续。
- 375px 与 200% 文本：头部、卡片、设置分类、弹窗操作可达且整页无横向溢出。
- Modal/菜单关闭：Escape、遮罩与取消回到实际触发按钮；嵌套 Select 不提前关闭父弹窗。
- 无预览/长 URL/网络失败：收集仍成功，原始资料可见、可重试，不显示虚假成功。
- 助手旧内容阅读/审批：不强制滚到底、不自动写正文，阶段与权威应用回执清楚。

## Task 1: 主题与 Be UI 公共交互

**Files:** `apps/web/package.json`、`pnpm-lock.yaml`、`apps/web/src/styles/tokens.css`、`tailwind.css`、`apps/web/src/ui/*`、`apps/web/src/app/providers.tsx`；测试 `apps/web/tests/unit/ui/`。

**Interfaces:** 保持 `Button(ComponentProps<'button'> & {variant?, size?})`、`Input(ComponentProps<'input'>)`、`BrandSelect` 与 `confirmAction`。Button 增加可选 busy；提供 `SegmentedControl({label,value,items,onChange,disabled?})` 统一组内状态与键盘操作。Be UI 适配文件位于 `ui/beui/`，来源/MIT 声明单独保存。

- [x] 核实 live registry 与使用组件源码/依赖，纳入必要代码与 Motion，不安装装饰组件集合。
- [x] 先写 Button busy 阻止重复提交且仍保留可访问标签的测试、SegmentedControl 方向键/禁用项目测试，运行并确认缺失行为失败。
- [x] 映射双主题语义、字号/间距/动效；适配 Be UI 按钮和 Tabs 的按压与选中指示，保留原生 ref、type、事件和 disabled。
- [x] 整理 Input/Select、确认框、加载骨架、通用浮层视觉；现有焦点与原生 dialog 契约保持。
- [x] 运行 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/ui` 与 Web check；对应结果应通过。

## Task 2: 工作区、导航与完整写作画布

**Files:** `apps/web/src/features/workspace/*`、`features/navigation/*`、`features/editor/*.tsx` / `*.css`、`features/assets/*`、`features/diagrams/*`、`styles/workspace.css`；必要首页呈现位于 `app/app.tsx`。

**Interfaces:** 消费 Task 1 的 Button 与 SegmentedControl。保持 WorkspaceShellProps、ToolbarBinding、PageTreeProps、既有 panel reducer 与 DocumentPage 保存/离开接口。仅呈现重构。

- [x] 阅读既有 workspace-shell/page-tree 组件测试和 editor-mode-focus、workspace-polish-layout 原生事件夹具；以现有行为契约作为保护。
- [x] 按预览重排侧栏、搜索、新建、星标、树、底部账号与回收站；公共模式切换可使用 SegmentedControl，更新真实消费者断言。
- [x] 移除迁移区域的旧样式，重做顶栏、标题/属性、详情/目录、菜单与持续保存异常状态；不重挂载编辑器。
- [x] 统一格式/选区/斜杠/块菜单、表格、代码、分栏、媒体和图表控件的排版及视觉；保留节点布局专用 CSS。
- [x] 运行 workspace/navigation/editor/asset 相关组件测试与 Web check，结果应通过。
- [x] 在内存夹具中运行 sidebar、outline、workspace-drawer-focus、editor-mode-focus、选区（format/columns/table 内存夹具）、format-toolbar、workspace-mode、workspace-polish-layout、media/columns/table/code 相关浏览器用例；不接日常数据库。

## Task 3: 收集箱、卡片、详情与整理

**Files:** 只编辑 `apps/web/src/features/captures/` 中的呈现组件/CSS 和其测试；不更改 store/api/cache 业务语义。

**Interfaces:** 消费 Task 1 的公共控件；保留 CaptureInboxProps/CaptureCard/CaptureComposer/CaptureDetail 的 callbacks、过滤、草稿恢复、上传和整理接口。

- [x] 先运行 captures 组件测试，记录基线；新增实际交互行为时先写相应失败测试。
- [x] 按设计迁移为两列资料卡片/窄屏单列；来源、类型、标题、摘要、时间与链接分层；长 URL、缺图、pending 状态可用。
- [x] 重做添加收集、筛选、详情、关联/整理预览、撤销反馈与弹窗，并随组件删除被替代 CSS。
- [x] 运行 captures 单元/组件测试，Web check；主代理集成后运行 capture-composer 真实浏览器夹具。

## Task 4: 助手消息、上下文、执行与提案

**Files:** 只编辑 `apps/web/src/features/agent/` 的呈现组件和 `agent-panel.css`、相应组件测试；不修改 provider/stream/use-agent-conversation 的业务状态。

**Interfaces:** 消费 Task 1 公共控件；保留 AgentPanelProps 与 assistant-ui runtime、执行/停止/审批 hooks、引用、上下文和权限。

- [x] 阅读 AgentPanel/Review/History 的现有组件测试、长文和提案浏览器夹具；新增状态交互时先写失败测试。
- [x] 重做消息排版、输入和上下文条、模型选择、阶段反馈、历史/执行详情、提案及差异；用 Be UI 交互基础组合，移除装饰和重复容器。
- [x] 小屏保留全屏面板、粗指针入口；正文仍可用，上滚保持与新内容提示契约保留。
- [x] 运行 agent 相关组件测试，Web check；集成后跑 agent-long-document、agent-preview/task/review 相关夹具。

## Task 5: 设置、认证、搜索与业务弹窗

**Files:** `features/settings/`、`features/auth/`、`features/search/`、`features/documents/` 的历史呈现、`features/imports/`、`features/exports/`、`features/trash/`；不改 API、鉴权、草稿及导入导出业务。

**Interfaces:** 消费 Task 1 公共组件；保留 existing form labels、onSubmit、departure/AbortSignal 与 dialog 生命周期。设置分组仍为通用、AI 与助手、数据管理、连接与授权。

- [x] 运行对应组件测试作基线；只为新增的真实交互行为增加失败测试。
- [x] 重做所有剩余路由、错误/空状态与表单；登录增加密码可见切换时测试其不清空输入、不影响提交。
- [x] 搜索保留异步查询与筛选范围，改成清晰命令面板层级；业务弹窗统一稳定操作区、就近错误和取消路径。
- [x] 删除替代后的通用旧样式，保留必需复杂节点样式；运行对应组件测试和 Web check。

## Task 6: 集成、浏览器视觉、审查与文档

**Files:** 必要的测试夹具/断言、`docs/user-guide.md`、`docs/development.md`，本方案和记录。

- [x] 审阅所有分工 diff，确认无共享文件冲突；完成当前范围，不留下混用旧版外观的入口。
- [x] 运行 Web 全部单元测试、`corepack pnpm --filter @dontskb/web check`、`corepack pnpm lint`、`corepack pnpm check:deprecations`、Web build 和 desktop 模式前端 build；修复本次引起的失败。
- [x] 用 Vite 独立测试夹具与合成 HTTP 结果，在 Chromium/WebKit 运行相关布局、焦点、编辑、收集与助手验收；新增双主题/375/768/1024/1440px/放大文本/reduced-motion 视觉验证，检查截图。
- [x] 对完整改动做独立代码审查，处理会造成实际功能退化、数据丢失或不可达操作的问题；记录物理中文输入法、全栈/原生 macOS 证据缺项。
- [x] 同步实际变化的文档，`git diff --check`，核对范围与当前验证结果；以可运行界面交付，不把预览当成产品验收。

## 执行记录

已由用户确认书面设计并要求“干吧”；依据 AGENTS.md 对已授权工作不重复索取批准，直接执行本计划。当前仅本人设计文件未跟踪，复用当前 checkout 新建 `codex/beui-workspace` 分支；不清理、不重置已有资源。检查结果与判断保存在本计划的 `.superpowers/sdd/` 工作目录。


### 实现与验收结果（2026-10-05）

- 六项实现均完成：公共主题与 Be UI 适配、工作区/编辑器/媒体、收集、助手、设置/认证/搜索/业务弹窗、集成文档。Be UI 实际适配来源为 button-base 与 tabs，MIT 声明完整保留；其他控件复用现有原生/Radix 契约和 Tailwind 呈现。
- Web 全量单元测试：106 文件、791 项通过。最后工作区/编辑器/公共控件的针对性复验：31 文件、201 项通过。Web 类型检查、lint、format、338 个源文件弃用检查及 git diff --check 通过。
- Web build 与 desktop 模式前端 build 均通过。构建仍有大于 500 kB 的代码块提示，未在这次 UI 改造中另行重构打包策略。
- 工作区、编辑器、认证身份边界、搜索、表格、分栏、代码及媒体共 188 项 Chromium/WebKit 场景分批验收：首轮保留通过的 108 项；修正影响范围内的 80 项以冷启动夹具完整重跑，80 项全部通过。收集 Chromium 38 项、助手 Chromium/WebKit 28 项另行通过。
- 最后的浏览器修正包括：移动标题与正文标题层级、菜单进入动画保持命中区尺寸、抽屉断言等待位置稳定、短横屏导航整体滚动、目录/详情断言同步新导航、编辑图片使用原图入口，以及格式菜单 w-max 消除 WebKit 固定定位时的宽度循环。未过滤浏览器错误或放松内容/撤销/焦点断言。
- 实际组件视觉矩阵：375/768/1024/1440px × 明暗主题，写作/收集/设置/登录共 32 张截图；检查页面横向溢出、设置分类可达、200% 文本、减少动态效果、手机输入字号及密码切换。粗指针搜索三种范围按钮实际测量均为 44px。截图材料和 API 结果均为合成内容。
- 独立代码审查及收尾复审没有未解决的 P1/P2；使用指南与开发指南已同步。
- 验证日志位于本轮忽略目录 `.superpowers/sdd/2026-10-05-beui-workspace/`：`web-all-unit-final.log`、`workspace-final-unit.log`、`accepted-browser.log`、`final-browser.log`、`final-captures-browser.log`、`assistant-browser-final.log`、`final-visual.log` 和构建/静态检查日志。首轮/诊断失败日志保留，验收采用修正后的重跑结果。
- 实际界面截图位于 `/Users/donts/.codex/visualizations/2026/10/05/01a10b4c-4759-7ec0-be26-1f11f11b4a7f/implemented-ui/`，可查看 `writing-1440-light.png` 和 `captures-375-dark.png`。

### 验证边界

全部浏览器测试使用本地内存夹具或合成 HTTP 服务，无日常/生产数据库写入。需要专用账号/API/数据库的全栈 editor-selection 用例未执行；改用真实浏览器内的格式、分栏和表格选区操作验证原生事件。物理中文输入法组合输入、原生 macOS 应用与钥匙串交互仍需设备验收；desktop 前端构建通过不等同于原生应用验收。浏览器扩展 popup 未纳入 Web/共用桌面 React UI 的重写范围。

实现保留在 `codex/beui-workspace`，未提交、推送、合并或部署。

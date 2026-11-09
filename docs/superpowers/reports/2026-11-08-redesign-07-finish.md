# 重写子项目 7：收尾与整体验收报告

日期：2026-11-09

- 前端：分支 `redesign`，合入 DontsKb `main`。
- 后端：分支 `redesign-agent-auto`，合入 DontsKb-server `main`。
- 计划：[子项目 7 计划](../plans/2026-11-08-redesign-07-finish.md)
- 结论：**通过**，前后端合入各自 main。推送与部署另行确认。

## 子项目 7 交付

| 提交 | 内容 |
| --- | --- |
| `aee250e4` | 剩余页面换肤：登录页、发布对话框、引用与反向链接面板、主题切换、toast |
| `bb35eb0d` | 删除 `apps/web/src/ui` 与 `packages/ui` 中 kit 以外的旧组件、全部 beui 代码与 `@phosphor-icons/react`；浏览器扩展改用 kit |
| `9010d70a` | 删除 15 个旧样式文件；Web CSS 从 3458 行降到 1406 行；正文样式合并为 `editor-content.css` |
| `bebc3100` | 修复前几个子项目的遗留问题：手机块控件改为浮层、收集箱重复标题、窄面板提案按钮收进菜单、执行详情与停止并入步骤行、长参数展开；修复偶发 E2E |
| `258d0d91` | 更新设计系统说明、使用指南、开发与测试文档；9 份旧设计文档标为历史文档；记录多端构建 |
| `746a4b36` | 修复门禁：格式、`keyCode` 弃用（统一到 `ui/ime.ts`）、Agent 用例在默认环境下跳过、全量 E2E 复用同一登录会话以避开登录限流、登录后立即清空密码框 |
| `feb1aaac` | 验收时修复：Agent 浏览器验收脚本适配紧凑提案菜单，并收窄“停止”按钮的定位范围 |

后端在 `redesign-agent-auto` 分支上有 3 个提交：

- `5450cf7`：`kind=auto`，由 Agent 自行判断任务类型。
- `a3d8cbc`：Responses 接口，无状态，`store=false`。
- `287d947`：真实推理模型兼容：
  - 合并流式工具调用的分片；
  - 判断类型的输出上限提高到 2048 token，完成复核提高到 8192 token；
  - Responses 的 usage 与多行 SSE 适配；
  - 补充编辑协议示例；
  - 按任务类型复核。

## 本人复核（最终提交）

| 检查 | 结果 |
| --- | --- |
| `corepack pnpm check`、`lint`、`format:check`、`check:deprecations`、`check:docs`、`git diff --check` | 全部通过 |
| Web `vitest run` | 1353 通过 |
| 全量 fixture E2E（`VITE_AGENT_PREVIEW=true`，登录真实后端） | 294 通过、0 失败、1 跳过（WebKit 专用） |
| 默认环境 `tests/e2e/redesign/` | 45 通过、0 失败、14 跳过（Agent 用例，需要开启预览） |
| 测试产物中的密码扫描 | 0 命中 |
| server `./mvnw -pl agent -am test` | 通过 |
| server `./mvnw -Pintegration verify` | 通过 |
| server `scripts/test_agent.py`（含浏览器阶段），`chat` 与 `responses` 各一次 | 都通过 |
| **真实模型 `agent_e2e.py`**（OpenRouter `tencent/hy4`，Responses，连续 2 次） | 都是 14/14 |

Codex 另外报告了以下结果，我没有重跑：

- 根命令 `corepack pnpm test`：1855 通过；
- 浏览器扩展、桌面（shell 与 cargo）、Android（cargo 与 debug APK）构建全部通过；
- 后端 `-Pagent-integration` 通过；
- 真实模型在 Chat 与 Responses 下连续 4 轮都是 14/14。

### 真实模型验收明细（本人运行）

每轮跑 4 个任务，全部 `requestedKind=auto`，判断结果都是 `fallback=false`。

| 任务 | 判断结果 | 结果 | 模型请求 | 用时 |
| --- | --- | --- | --- | --- |
| 解释幸存者偏差（无附件） | answer | 完成，回答正确 | 2 | 12–14 秒 |
| 总结页面里的例子（带 1 个页面） | research | 完成，引用指向冻结材料 | 6 | 44–77 秒 |
| 把一句话存进收集箱 | collect | 先生成提案，确认后完成 | 4 | 21–69 秒 |
| 把第二段改得更口语化（带 1 个页面） | edit | 先生成提案，确认后写入第 2 版并完成 | 5 | 22–26 秒 |

两轮共建了 2 个种子页面和 2 条收集卡片，验收后都已移入回收站。

## 整体回顾

7 个子项目的报告：

- [01 设计系统](2026-11-08-redesign-01-design-system.md)
- [02 外壳与导航](2026-11-08-redesign-02-shell.md)
- [03 编辑页](2026-11-08-redesign-03-editor.md)
- [04 收集箱](2026-11-08-redesign-04-inbox.md)
- [05 Agent](2026-11-08-redesign-05-agent.md)
- [06 设置与博客管理](2026-11-08-redesign-06-settings.md)

`main..redesign` 共 70 个提交，改动 634 个文件。

## 截图

- 首页：[浅色](redesign-07-finish-evidence/shell-home-light.png) · [暗色](redesign-07-finish-evidence/shell-home-dark.png)
- 编辑页：[浅色](redesign-07-finish-evidence/editor-light.png) · [暗色](redesign-07-finish-evidence/editor-dark.png) · [手机](redesign-07-finish-evidence/editor-mobile.png)
- 收集箱：[浅色](redesign-07-finish-evidence/inbox-light.png) · [暗色](redesign-07-finish-evidence/inbox-dark.png)
- Agent：[完整页](redesign-07-finish-evidence/agent-page-1280-light.png) · [面板提案](redesign-07-finish-evidence/agent-panel-proposal-1280-light.png) · [消息暗色](redesign-07-finish-evidence/agent-messages-1280-dark.png)
- 其他页面：[设置](redesign-07-finish-evidence/settings-general.png) · [登录](redesign-07-finish-evidence/login-1280-light.png) · [发布对话框](redesign-07-finish-evidence/publish-dialog-1280-light.png)

## 已知问题（不阻塞合入）

1. **“回到最新”浮钮会盖住内容**：在 Agent 面板里，它会遮住长参数表的一行。可以把浮钮放到输入框上沿，或在它出现时给内容留出底部空白。
2. **“调整要求”重复追加**：连续点两次“调整要求”，草稿里会出现两行“请调整：”。应该改为已经有这个前缀时不再追加。
3. **手机块控件浮层位置**：浮层出现在右上角，离当前块较远。应该改为贴近点按的块。
4. **生产 Web 仍然关闭 Agent**：`apps/web/src/app/capabilities.ts` 中 `backendCapabilities.agent` 仍为 `false`。生产后端也要配置模型、开启 `BACKEND_AGENT_ENABLED` 才能用。是否在生产开启需要用户决定。
5. **推理模型的速度**：`tencent/hy4` 是推理模型，研究类任务要 30–80 秒，每次请求都包含思考过程的 token。

## 限制

- 浏览器验证只用了 Chromium。没有做 WebKit、物理中文输入法、屏幕阅读器、Android 与桌面真机的验收。
- Android 只生成了本地 debug APK，没有安装到设备。
- 真实模型只验证了 OpenRouter 的 `tencent/hy4`，没有验证外部服务操作（MCP action）。

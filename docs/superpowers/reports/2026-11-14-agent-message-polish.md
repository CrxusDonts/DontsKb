# Agent 对话样式验证（2026-11-14）

## 范围与结果

本轮仅调整 Web 对话展示：等待动效、折叠的工具调用、正文排版，以及移除消息区域重复的停止按钮。保留当前工作树原有的代码作品、会话历史与其他修改；不提交、不推送、不部署。公开 API 和服务端无本轮改动；已有生成契约差异不属于本轮。生产 `backendCapabilities.agent=false`、`legacyAgentEnabled=false` 保持。

第一版的嵌套大卡片、重复“已调用”和“调用记录不代表执行成功；已保存的结果以正式回执为准”说明已按用户反馈删除。再次反馈后移除“处理记录”栏目名：等待时为“思考中”，工具执行时为具体动作；停止或完成后显示实际“用时 9 分 29 秒”这类折叠入口，不表示任务成功。

`TaskProgress` 复用当前字号与颜色 tokens，默认收起，展开后用轻量缩进和细线组织步骤。连续相同动作合并次数，保留非连续动作顺序与查看全部步骤入口；工具标识按需查看。思考、计划与执行详情仍可访问。`TaskMessage` 的长段落转换只作用于渲染 AST，复制仍为原始 Markdown；`TaskRow` 不再渲染第二个停止按钮，composer 原操作保留。

## 红 → 绿证据

证据目录为仓库本地 `.local/agent-message-polish/`，不作为生产数据或真实模型验收。

| 目标 | 失败证据 | 修复后 |
| --- | --- | --- |
| 等待状态与单一停止入口 | `red-targeted.log`：TaskProgress 尚不存在；消息行仍含停止按钮 | TaskProgress 与 task-row 单测通过 |
| 长中文正文分段、原文复制 | `paragraph-red.log`：大段仍为一个段落 | task-message 长文测试通过 |
| 英文连贯长正文分段 | `english-red.log`：段落数仍为 1 | readable-paragraphs 测试通过 |
| 去除说明与重复标签 | `quiet-red.log`：用户拒绝的说明仍在 | `quiet-green.log` 通过 |
| 移除“处理记录”标题 | `wording-red.log`：摘要找不到“用时 7 分 18 秒” | `wording-green.log`：5 文件 / 49 测试通过 |

## 实际验证

所有命令从客户端仓库根执行；没有数据库测试，也没有读取模型密钥。

```sh
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/messages
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/agent.spec.ts --grep 'URL selection|05-04 messages|running steps stay|SSE deltas|09-04 thinking'
```

- 受影响单测：49 项通过。
- Web 全量：205 文件、1439 项通过，`web-final.log`。JSDOM 的已有 navigation 未实现提示仍存在。
- TypeScript：通过，`check-final.log`。
- 构建：通过，`build-final.log`；仍有已有的超过 500 kB chunk 提示。
- 浏览器 fixture 用例：5 项通过，`e2e-final.log`。首次运行暴露会话用量浮层与隐藏步骤中的相同计数导致定位器不唯一，定位限定到浮层后重跑。
- 仅触碰的 9 个代码/测试文件运行 `corepack pnpm exec biome check`：通过（`biome-final.log`）；`corepack pnpm check:docs`：285 个 Markdown 文件、0 断链（`docs-final.log`）；`git diff --check`：通过。

真实浏览器另检查已登录的现有 Java 会话，没有发起、停止或恢复用户任务，composer 中原有 `test` 草稿保留。`actual-collapsed.png` / `actual-expanded.png` 为实际页面。独立 5189 临时页面使用真实 TaskRow 和样式、合成任务数据检查等待/完成/受阻、375px 浅深色、长文与固定输入区位置；`fixture-mobile-light.png`、`fixture-mobile-dark.png`、`fixture-mobile-running.png` 和 `fixture-desktop-running.png` 为界面证据。该临时页面的输入区仅为位置示意，不是完整会话 composer。临时页面与服务已关闭。

浏览器计算样式确认旋转动效为 `spin / 1.4s`；模拟 prefers-reduced-motion 后为 `none`（`reduced-motion.json`）。375px 内容没有横向溢出，合成长正文分为三段。视口测试参数已清除。

## 未验证与产品边界

- 当前公开事件没有逐调用参数、返回结果和成功/失败状态，本轮不伪造这些数据；正式写入仍以原审批及回执流程为准，这段技术解释不放在用户对话中。
- 未运行真实模型、真实外部 MCP 或 E2B；合成 UI/Playwright fixture 不代替真实 Agent 执行验收。
- 历史回答中模型输出的工具循环叙述、语言和内容质量没有被改写，只调整展示分段。模型重复尝试及渲染失败根因不属于本轮 UI 修复。
- 未验收物理中文输入法、真机软键盘、原生壳或屏幕阅读器。
- 用户要求对照 Codex；尝试只读查看自身窗口受到工具限制，不能声称逐像素核对了当前 Codex 窗口。参考了 [OpenAI 官方 App Server 事件说明](https://learn.chatgpt.com/docs/app-server) 的动作/消息事件分离；该协议文档不能证明具体视觉样式或中文用词。

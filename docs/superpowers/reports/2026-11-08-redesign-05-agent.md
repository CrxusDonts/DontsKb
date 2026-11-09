# 重写子项目 5：Agent 验收报告

- 日期：2026-11-09
- 分支：前端 `redesign`；后端 DontsKb-server 的 `redesign-agent-auto`（未合入 main）
- 计划：[子项目 5 计划](../plans/2026-11-08-redesign-05-agent.md)
- 结论：**通过**（遗留项见文末）

## 交付内容

| 仓库 · 提交 | 内容 |
| --- | --- |
| server `5450cf7` | 任务类型 `kind=auto`：首次执行时用一次模型请求判断类型（计入预算），判断结果持久化，并推送 `kind_resolved` 事件，之后沿用该类型原有的工具、提案确认与完成校验。迁移 `V32`；在原先按类型分支的位置加检查，遇到 `auto` 直接报错，不再按回答处理 |
| `6bd732d7` | 重新生成 api-client；完整页（`/agent?c=`）与 340px 全局面板共用对话组件 `AgentConversation`；⌘J 全局可用 |
| `01281d0b` | 输入框：附件芯片（页面、选区、收集卡片，合计 5 个）、只读模型胶囊、停止按钮、发送方式（排队发送或引导当前任务）、草稿恢复 |
| `eeb2b76f` | 消息：用户气泡、正文排版的回答、脚注与来源卡片、可折叠的执行步骤、“回到最新”、空状态建议 |
| `6b87ec8d` | 提案卡片三种（文章修改、服务操作、收集卡片）及 7 种状态；任务横幅四种（排队、受阻、超限、已停止） |
| `63c300da` | 删除旧 `agent-center`、`personal-agent.css` 与 `@dontskb/ui` 的 10 个 agent-* 组件；Agent E2E、截图与文档 |
| `363fae05` | 验收时修复：提案有效期改为中文格式；服务操作卡片去掉与风险标签重复的“风险：high”原始行 |

实现由 Codex CLI 完成（`gpt-6.1-sol`，reasoning high），最终验收由我负责。

## 验收检查（本人重跑）

| 检查 | 结果 |
| --- | --- |
| server `./mvnw -pl agent -am test` | 通过 |
| `@dontskb/web check` | 通过 |
| `@dontskb/web exec vitest run` | 192 个文件、1336 个用例通过；修复后 Agent 目录 105 个用例通过 |
| 全量 fixture E2E（5174，`VITE_AGENT_PREVIEW=true`，登录真实后端） | 281 通过、1 失败、1 跳过（WebKit 专用）。失败项 `mobile-foldable.spec.ts:3` 单独重跑 3/3 通过，属于偶发 |
| 范围 | 没改 Agent 设置面板和编辑器；新建任务一律提交 `kind: 'auto'`；改动文件中没有 `@phosphor-icons/react` |

Codex 另外报告后端集成测试与 `scripts/test_agent.py` 完整脚本通过（含浏览器阶段 11 组），这些我没有重跑。

本地 8080 已换成 `redesign-agent-auto` 的 JAR，开发库执行了 V32 迁移。迁移前的备份放在 DontsKb-server 的 `.local/backups/`：数据库 dump 和原 JAR。

## 视觉对比

对照 [agent-components.html](../../redesign/mockups/agent-components.html) 与 [agent-settings.html](../../redesign/mockups/agent-settings.html)，以下几点与视觉稿一致：

- 完整页：侧栏为“新对话”和按时间分组的会话，主区是 680px 的对话流，标题右侧有用量 ⓘ。
- 用户消息是右侧强调色气泡；回答没有气泡，带脚注编号和来源卡片。
- 面板宽 340px，有 ⤢ 和 ✕。文章修改卡片带差异预览、“基于第 N 版”和四个按钮。
- 服务操作卡片带风险标签和参数表。

截图：

- 完整页：[浅色](redesign-05-agent-evidence/agent-page-1280-light.png) · [暗色](redesign-05-agent-evidence/agent-page-1280-dark.png) · [手机](redesign-05-agent-evidence/agent-page-375-light.png)
- 对话：[消息与来源](redesign-05-agent-evidence/agent-messages-1280-light.png) · [输入框](redesign-05-agent-evidence/agent-composer-1280-light.png) · [手机选区附件](redesign-05-agent-evidence/agent-selection-375-light.png)
- 提案与状态：[面板提案](redesign-05-agent-evidence/agent-panel-proposal-1280-light.png) · [服务操作](redesign-05-agent-evidence/agent-service-1280-light.png) · [横幅](redesign-05-agent-evidence/agent-banners-1280-light.png) · [空状态](redesign-05-agent-evidence/agent-empty-375-light.png)

## 与计划的差异（均已认可）

- 侧栏保留了会话搜索和状态筛选（全部、进行中、待确认、已完成），视觉稿里没有。这两项是现有能力，保留。
- 每个任务下方保留“执行详情”入口，用对话框展示完整记录。
- 后端测试脚本里模拟的模型只会返回回答和修改文章两种类型。所以收集和服务操作两种场景是直接调用公开 API 准备任务的；输入框创建任务提交 `auto` 已单独验证。

截图里的会话标题前缀（“05-02”“05-04”等）是测试种子数据带的，不是界面文案。

## 遗留项（交给子项目 7）

1. **面板按钮换行**：340px 面板里，文章修改卡片的四个按钮排不下一行，“拒绝”被挤到第二行。建议把“拒绝”和“调整要求”收进一个次要菜单，或改为图标按钮。
2. **“执行详情”和“停止”样式太弱**：这两个是 ghost 按钮，看上去像散落的文字，应该和执行步骤行合并。
3. **长参数的展开**：服务操作参数里，长值前的展开三角和“展开长值”文字重复，留一个就够。
4. 合进 main 之前要配好真实模型，用真实模型和真实外部服务各验一次。现在用的都是模拟服务。

## 限制

- 只在 Chromium 自动化中验证。
- 没有真实模型，判断类型只用后端测试脚本里模拟的模型验证过，没有经过真实模型。
- 物理中文输入法和真机都没有验收。

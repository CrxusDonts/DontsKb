# 重写任务执行规则（给 Codex）

本目录的每个任务文件对应一次 `codex exec`。任务内容在对应实施计划中，任务文件只指明执行哪一段以及本任务特有的注意事项。

## 开始前必读

1. 仓库根目录的 `AGENTS.md`（其中的数据与凭据底线继续有效）。
2. 规格：[前端界面重写设计](../../superpowers/specs/2026-11-08-frontend-redesign-design.md)。
3. 任务文件指定的实施计划章节，以及该计划的 **Global Constraints**。
4. 任务文件列出的视觉稿（`docs/redesign/mockups/*.html`，可以直接用浏览器打开）。

## 工作方式

- 只在 `redesign` 分支（工作树 `/Users/donts/Desktop/DontsKb-redesign`）上工作；不切换分支、不 rebase、不 push。
- 严格按计划步骤执行：先写失败测试并确认失败，再实现，再确认通过。计划里的代码是准确要求，不是建议；只有在库的真实 API 与计划不一致时才调整，并在最终回复里写明调整了什么、为什么。
- 只改计划 **Files** 列出的文件。如果确实需要改别的文件，先确认它是完成任务所必需，并在最终回复里列出。
- 每个任务结束时按计划的提交步骤提交，提交信息使用[中文 Conventional Commits](../../commit-convention.md)，结尾加 `Co-Authored-By: Codex <noreply@openai.com>`。
- 不删除行为测试（保存、草稿、离开保护、焦点、输入法、提案确认）；只断言旧颜色或旧布局像素的断言可以更新为新值，并在最终回复里列出。

## 运行环境

- 首次在工作树里执行：`corepack pnpm install`。
- Java 后端（测试环境）已在 `http://127.0.0.1:8080` 运行，不要启动、重启或修改它；也不要动 Docker。
- 主工作区的 Vite 占用 5173。本工作树的开发服务器在后台启动于 5174：

```bash
cd apps/web && corepack pnpm exec vite --port 5174 --strictPort
```

  任务结束前停止你启动的进程。
- 需要登录的截图：打开 `http://localhost:5174/login`，账号 `owner`，密码从环境变量 `DONTSKB_TEST_PASSWORD` 读取。不要把密码写进任何文件、测试、截图文件名、提交或日志输出。
- 截图保存到 `apps/web/test-results/redesign/`（已被 git 忽略）。

## 最终回复格式

最终回复（会被 Claude 读取）必须包含以下几项，用中文：

1. 完成的步骤与提交哈希。
2. 运行过的验证命令及结果（通过数 / 失败数）。
3. 截图文件路径，以及你和视觉稿对比后仍存在的差异。
4. 与计划不一致的地方及原因；计划外改动的文件。
5. 未解决的问题。没有就写“无”。

## 并行工作树

部分子项目在独立工作树中与主线并行执行。任务文件开头会写明所属工作树；没写的任务在主线执行。上文“工作方式”“运行环境”中的分支、路径与端口按下表替换：

| 子项目 | 工作树 | 分支 | 开发服务器端口 |
| --- | --- | --- | --- |
| 主线（子项目 3、5、7） | `/Users/donts/Desktop/DontsKb-redesign` | `redesign` | 5174 |
| 4 收集箱 | `/Users/donts/Desktop/DontsKb-redesign-inbox` | `redesign-inbox` | 5175 |
| 6 设置与博客管理 | `/Users/donts/Desktop/DontsKb-redesign-settings` | `redesign-settings` | 5176 |
| 3 编辑页 · 03-05 媒体块 | `/Users/donts/Desktop/DontsKb-redesign-editor-media` | `redesign-editor-media` | 5177 |
| 5 Agent · 05-01 后端 kind=auto | `/Users/donts/Desktop/DontsKb-server-agent-auto`（后端仓库） | `redesign-agent-auto` | 无（不重启 8080） |

- 只在自己的工作树与分支上工作，不读写其他工作树，不 merge、不 rebase、不 push。
- 严格遵守计划中的“并行边界”：只改允许的路径。确实需要改边界外的文件时不要改，写进最终回复的“未解决的问题”。
- E2E 用 `E2E_BASE_URL=http://localhost:<本工作树端口>`。
- 三条线共用测试后端与 `owner` 账号：种子数据标题带本子项目前缀与时间戳，只清理自己创建的数据；不改账号级偏好。
- 截图仍保存到本工作树的 `apps/web/test-results/redesign/`。

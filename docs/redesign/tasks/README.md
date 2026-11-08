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

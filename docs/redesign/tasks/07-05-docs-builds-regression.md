# 07-05 文档、各客户端构建与全量回归

**工作树**：`/Users/donts/Desktop/DontsKb-redesign`，分支 `redesign`，开发服务器端口 5174。需要看 Agent 界面时以 `VITE_AGENT_PREVIEW=true` 启动。

执行 [子项目 7 计划](../../superpowers/plans/2026-11-08-redesign-07-finish.md) 的 **Task 5**。先通读计划的 Global Constraints 与文件结构。

- 只做替换、删除与修复，不加新功能；行为测试只迁移选择器，不删除、不放宽。
- 删除任何文件前，用 `grep` 确认全仓库零引用（包括 `apps/desktop`、`apps/mobile`、`apps/browser-extension`）。
- 本地 8080 正在运行，不要重启。

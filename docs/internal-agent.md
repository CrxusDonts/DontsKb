# 内置写作助手

[首页](../README.md) / [文档中心](README.md) / 个人 Agent

内置写作助手（个人 Agent）运行在 `backend/agent`（Java 25 + AgentScope Java `2.0.5`），在 Web、macOS 和 Android 工作区里提供统一对话、知识检索、文章协作编辑与可控任务执行。系统不设总开关；只要在设置里配好有效模型就能直接使用，未配置时界面会如实提示不可用。

## 能做什么与安全边界

- **检索资料并给出依据**：检索本人活动文章和收集卡片，按冻结版本分页读取原文并在回答里标注来源。遇到可以并行拆分的工作（例如同时核对两批材料再汇总），主助手可以派生只读子 Agent 分工完成。
- **可审阅的内容协作**：起草新文章、修改指定段落或富媒体块（Mermaid、draw.io、HTML 作品、图片）、整理收集卡片或重绘图表。默认审批模式下，所有正式写入都要经过你核对差异并确认；切到 Bypass 免审批后，已获授权的写入自动提交并保留不可变提案与回执，已有文章修改还会生成 Checkpoint，支持一键恢复改前。
- **跨会话连续工作**：内置四层记忆（工作记忆、情景记忆、语义偏好与个人 `SKILL.md` 技能）、四层上下文压缩与输入栏实时占用表盘、原会话定时任务（单次或五段 cron），以及从任意消息另开分支对话（Fork）。
- **按需扩展能力**：支持接入远程 MCP 服务（GitHub 官方预设或自定义 HTTPS 服务）、Tavily 联网检索，以及只在真正运行脚本或处理文件时按需启动的 E2B 代码沙箱。
- **底线护栏**：文章正文、网页快照和外部工具返回都当作不可信数据，不会自动扩大权限。结构化澄清提问（`ask_user`）、未授权的外部服务接入、文档修订冲突以及结果不明的外部写入，在任何审批模式下都会停下来等你确认。

## 使用入口与设置位置

- **工作区入口**：Web 与 Flutter 都提供完整页 `/agent`。桌面端在设置页以外可以随时按 `⌘J` 唤出右侧陪伴面板；在文章里选中一段文字，也可以直接通过选区工具条把选区带进面板提问。
- **模型服务**（「设置 → 模型服务」）：添加 OpenAI Responses 或 Google Gemini 服务商，维护多个模型档案，设置账号默认模型、推理摘要开关、最大输出和可选上下文窗口。所有密钥在服务端加密保存，不回显。
- **Agent 与技能**（「设置 → Agent」）：设置新会话默认审批模式（默认审批 / Bypass 免审批），查看、修改或关闭个人长期记忆，以及管理内置与自定义 `SKILL.md` 技能（支持本地导入和粘贴 GitHub 链接导入）。
- **连接与工具服务**（「设置 → 连接与授权」）：配置 Tavily、E2B（含默认关闭的公网访问开关）、账号级出站代理（`outbound_proxy`），以及管理远程 MCP 连接与资源范围授权。

## 继续阅读

| 主题 | 对应文档 |
| --- | --- |
| 产品行为、公开 HTTP/SSE 协议与能力全貌 | [个人 Agent 运行与跨端协议](agent-runtime.md) |
| Web 与 Flutter 界面布局、组件结构与跨端验收 | [Agent 工作区](agent-frontend.md) |
| Java 引擎、事务租约、超时预算与服务端配置 | [后端 Agent 运行实现](../backend/docs/agent-runtime.md) |
| 派生子 Agent 架构与按需详情拉取 | [派生子 Agent 设计](designs/agent-subagents.md) |
| 四层上下文压缩与输入栏占用表盘 | [上下文压缩设计](designs/agent-context-compaction.md) |
| 四层记忆与静默窗口后台归并 | [分层记忆设计](designs/agent-layered-memory.md) |
| GitHub 与自定义远程 MCP 连接 | [远程 MCP 连接设计](designs/agent-mcp-connections.md) |
| 对话执行时间线与交互取舍 | [执行过程交互](designs/agent-execution-panel.md) |
| CLI 命令与内置工具逐项契约 | [CLI 与 Agent 工具契约审计](designs/agent-tool-contract-audit.md) |

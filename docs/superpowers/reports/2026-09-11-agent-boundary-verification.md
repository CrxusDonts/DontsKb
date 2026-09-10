# Agent 工具边界修复与验收

基于 `3371ba28` 的工作区改动；未提交、未部署生产。此前批量文本编辑覆盖与空文本节点修复一并纳入验证。

## 实现

- 保留 Pi 严格工具 schema。未进入 execute 的失败在工具结束事件边界使用相同 schema 投影为安全字段问题，并计入本轮重复失败守卫；按 toolCallId 将统一结果提供给下一轮模型与检查点。没有改写 Pi 依赖或放宽参数校验。
- heading 的 level 仅接受整数 1–6，省略时沿用默认值；通过共享内容校验覆盖写入与属性修改，不改历史数据。
- 执行详情从现有步骤计算失败数量，提醒后续可能已修复，不把单个失败等同于任务失败，也不替代审批与写入回执。
- 根 Turbo 命令通过项目内 Corepack shim 避免全局 pnpm 抢占；API 嵌套命令显式使用 Corepack。未修改全局包管理器配置。
- 保留固定上下文压缩阈值与现有事件分流；文档单位修正为 JavaScript 字符数。

## 实际验证

- `corepack pnpm test:unit`：1,423 项通过（API 528、Web 595、editor 244、SDK 51、api-client 5）。
- `corepack pnpm test:tooling`：48 项通过。
- `corepack pnpm check`：全部 6 个包通过。
- `corepack pnpm build`：全部构建任务通过；Web 仍有大 chunk 提示。
- `corepack pnpm test:artifact`：API 产物启动与保护场景 4 项、独立 SDK 产物 1 项通过。
- Pi 实际执行循环配合模拟模型响应：缺必填、多余字段均被统一；重复失败到达模型与检查点；业务 execute 未被调用。
- 浏览器渲染真实 AgentExecutionDetails 组件，以合成的失败后成功事件验证失败数量提示与展开后的字段路径。这是组件浏览器验收，不是完整聊天 UI E2E。

## 隔离环境真实模型验收

使用现有本地 PostgreSQL 的新独立数据库、随机测试密码、独立附件目录；未修改日常与生产数据库。通过正式 HTTP API 调用配置的 DeepSeek 模型，Langfuse 使用 development 标记。

1. 空文章生成正文、表格、Mermaid：一次形成完整提案，无失败步骤；确认后数据库正文确有 table 和 language=mermaid 的代码块，revision 从 1 变为 2。Trace：`a0538ae4e24e25eb6793425dcebf87bd`。
2. 同一对话确认后继续修改标题：一次形成新提案，无失败步骤；确认后标题符合请求，正文 JSON 完全不变，revision 从 2 变为 3。Trace：`8890643d428c5e7b44975f6d1a95f35b`。

测试服务已停止，隔离数据库与忽略提交的本地验收材料保留。真实模型仅覆盖上述两个任务，不代表所有模型或所有内容操作的完成率。

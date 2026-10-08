# 助手功能任务与结果展示实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 后台 Agent 任务按业务目的组织并展示可读结果，普通聊天保持原样。

**Architecture:** 会话持久化 purpose 并在列表查询时按分组过滤；Web 用明确用途选择结果展示。结果采用现有业务解析器和按需读取的 Task 材料，内部指令与原始数据渐进披露。

**Tech Stack:** 严格 TypeScript、Nest/Drizzle/PostgreSQL、React、现有 BeUI、Vitest/Playwright。

**Spec:** [设计](../specs/2026-10-08-agent-business-results-design.md)

## Global Constraints

- 不引入组件库、模型循环或供应商连接；复用 Pi Harness 与公开 Agent API。
- 仅增加增量迁移；历史数据保留；用途不承担权限控制。
- 普通聊天不按 JSON 外形猜测用途；发布与正式内容修改仍需用户确认。
- 实现与验证完成后，按用户后续授权提交、合并并推送至 main；CI 与生产交付按仓库既有流程验证。

## Review Focus

- 历史回填必须有既有业务绑定或固定自动提示词证据，重命名不影响新会话用途。
- 搜索与分页先按用途过滤，防止功能任务挤占普通对话或跨组游标。
- 功能任务流式、异常 JSON、失败与取消不误报成功；普通 JSON 保持原样。
- 材料按 task/id/revision 读取，过期响应和读取失败不会覆盖当前材料。
- 发布期间用户修改过的字段保留；查看任务结果不代表已采用或已发布。

## Task 1：会话用途、历史查询与生产者

- [x] 先增加 API/存储用例，证明用途持久化、分组分页、非法用途与游标校验。
- [x] 增加 purpose、group 契约和增量迁移；业务生产者明确写入用途。
- [x] 生成 OpenAPI；执行受影响 API/HTTP/存储测试和类型检查。

接口：Conversation `purpose?: 'chat'|'blog_metadata'|'capture_enrichment'`；创建默认 chat；`list(actor,query,archived,cursor?,group?)`；group 为 chat/tasks，缺省全部。

## Task 2：可读结果与材料

- [x] 增加展示测试：博客字段、非法与流式结果、普通 JSON、收集 draft 结果和材料加载失败。
- [x] 实现用途选择的结果展示组件及按需读取 Task 材料，复用现有解析器与 BeUI。
- [x] 内部指令和原始结果移到折叠详情；功能任务输入替换为功能入口提示。

接口：Web 读取 snapshot.conversation.purpose；材料使用公开 `/agent/conversations/{id}/tasks/{taskId}/artifacts/{artifactId}?revision=`，不读后端内部实现。

## Task 3：历史入口、文档与验收

- [x] 历史新增对话/功能任务分组；更新切换、分页与搜索测试。
- [x] 添加真实浏览器夹具，验证窄屏、默认折叠、分组、流式状态及普通 JSON。
- [x] 更新运行与使用说明；执行必要检查、差异检查和一次独立最终审阅。
- [x] 记录实际结果与未执行的环境验收。

## 实际验证（2026-10-08）

- API 受影响单元与 HTTP：24 文件、248 用例通过；用途/生成契约最终复查 42 用例、仓储单元 9 用例通过。API 类型检查通过。
- 专用 PostgreSQL：4 文件、29 用例通过，覆盖既有库迁移回填、原始记录不变、存储用途及分组分页。使用本次创建的独立测试容器，不连接日常或生产数据库。
- Web：20 文件、112 用例通过；涵盖解析、默认隐藏、材料取消/重试、历史切换、发布字段保护，以及最新 Task 验收和续跑旧结果。API client 5 用例与类型检查通过。
- Chromium 隔离浏览器：功能结果与交互 12 用例、既有流式/布局/审批回归 35 用例，共 47 用例通过。桌面与手机截图已实际检查。
- Web 类型检查、生产 bundle、仓库 lint、format、TypeScript deprecations 与 `git diff --check` 通过。构建仍报告既有大型 chunk 提示。
- 独立复核发现并修复停止入口、Task 验收以及续跑旧结果三处问题，复核通过。
- Vite 一次未接收文件变动，重启本次专用服务后以实际新代码完成浏览器验收；布局溢出断言改为等待入口动画结束后的稳定状态。
- 实现验收时未调用真实模型、未执行生产迁移、未提交/推送/部署；浏览器使用公开协议的内存夹具，不冒充真实模型质量或物理中文输入法验收。用户后续已授权提交、合并并推送至 main，实际交付状态另以 Actions 与生产 SHA 验证。

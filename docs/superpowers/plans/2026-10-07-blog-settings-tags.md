# 博客设置与标签管理实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将博客设置分成清楚的站点、文章、标签三个管理入口，提供集中整理文章发布草稿标签的能力。

**Architecture:** 沿用发布快照与工作区事务锁。批量标签修改使用受鉴权的变更接口和逐篇基础修订，事务内全部校验后更新草稿，不改已公开快照。设置页复用共享控件和实际 iframe 预览；发布弹窗复用集中标签建议。

**Tech Stack:** TypeScript、NestJS、Drizzle、React、共享 UI、Vitest、Chromium。

**Spec:** `docs/personal-blog.md` 与用户本轮要求。

## Global Constraints

- Node >=22.22，使用仓库固定 corepack pnpm。
- 未点击确认发布不能改变公开博客；不修改正文、来源与历史。
- 保留工作区归属、baseRevision、统一鉴权客户端；公开 HTTP 类型只通过生成同步。
- 不需要新表或迁移；标签来源是现有文章发布草稿。只管理已用于文章的标签，新标签仍可在发布文章时添加。
- 不覆盖 env 或无关修改，不对真实文章执行测试操作。

## Review Focus

- 合并标签去重且保留其他元数据，重命名保持网址。
- 任一修订冲突、跨工作区或标签已移除，批量事务整体拒绝。
- 设置分区切换保留未保存输入，预览失效与未知发布仍阻止误操作。
- 确认回执与后续读取错误独立；重试标签修改前重新读取修订。
- 移动端、深色、键盘焦点、固定反馈与操作清楚可见。

### Task 1: 批量标签草稿接口

**Files:** publishing service/controller/DTO、API 单元与 HTTP 测试、生成 OpenAPI/types。
**Interfaces:** POST `/api/v1/blog/tags/changes`，输入 `{slug, replacement: {name,slug}|null, posts: {id,baseRevision}[]}`，输出更新后的 BlogPostRecordDto 数组。上限1000篇，必须至少一篇；重命名相同slug，合并不同slug，移除null。

- [x] 写失败测试：重命名/合并/移除、去重、整体冲突、无归属、重复id、非匹配标签；公开版本与正文不变。
- [x] 验证 RED 后实现事务内校验所有文章，再保存metadata+revision。
- [x] 运行受影响API测试、类型检查并生成OpenAPI。

### Task 2: 设置导航与站点预览引导

**Files:** `blog-settings.tsx`、必要展示组件、设置组件测试与浏览器夹具。
**Interfaces:** 设置顶层 Tabs 为站点资料/文章管理/标签管理；标签区传入posts、onPostsChange、blocked与onBusyChange。站点资料内部三步：基本资料、关于与链接、预览发布；保存草稿与反馈始终可见。

- [x] 写步骤、分区保留、失败与独立成功回执测试并确认 RED。
- [x] 保留草稿保护、上传重试和同请求未知结果恢复，实现引导与共享反馈。
- [x] 浏览器检查手机/桌面、真实iframe就绪、返回焦点与输入保留。

### Task 3: 标签集中管理与文章复用

**Files:** 新建 `blog-tag-manager.tsx`、`blog-tags.ts`、`blog-api.ts`、发布标签输入、对应组件测试。
**Interfaces:** 标签管理接收posts、onPostsChange、blocked、onBusyChange；从草稿汇总slug/name/使用文章，搜索、关联文章、重命名/合并/移除操作先展示准确范围再提交。发布表单按相同slug复用已有标签名称。

- [x] 写汇总与批量操作失败测试，明确待发布反馈与冲突重读。
- [x] 实现集中管理及发布表单标签建议，不添加第二种持久化来源。
- [x] 运行博客组件、Web build、弃用诊断及完整博客浏览器验收。

### Task 4: 交付

- [x] 独立审查，同步使用文档与复核记录，检查差异与格式。
- [x] 交付范围确认：按用户最新要求提交并合并到本地 main；不包含推送或部署。

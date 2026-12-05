# 收藏、搜索筛选与版本对比

[首页](../README.md) / [文档中心](README.md) / 产品与使用

本文说明知识库的收藏与最近访问、全局组合搜索及历史版本对比与恢复行为。全部数据归属当前登录账号，由 Java 后端校验权限并在事务中维护一致性。

## 收藏与最近访问

点击页面顶部的星标即可收藏或取消收藏；左侧导航栏的「收藏」区与首页「继续写」提供常用入口，跳转时继续执行草稿保存与离开保护。

- 数据通过 Java 接口持久化并按账号隔离：`GET /api/v1/navigation` 读取收藏列表与最近访问，`PUT /api/v1/documents/{id}/favorite` 切换收藏，`POST /api/v1/documents/{id}/visit` 在成功打开页面后登记访问。
- 命令面板在输入为空时展示最近访问的 20 个有效页面，支持方向键选择与 `Enter` 打开。
- 回收站中的页面不会出现在收藏与最近访问中，恢复后原有收藏与访问记录自动重新可见。
- 收藏与访问记录位于独立导航状态表，不修改正文内容、修订号或版本历史；它们随 PostgreSQL 联合备份保存，不包含在 Markdown 内容导出中。后端实现见[收藏与最近访问](../backend/docs/features/navigation-state.md)。

## 组合搜索与筛选

按 `⌘/Ctrl+K` 打开命令面板调用统一搜索接口 `GET /api/v1/search`，同时覆盖文档（标题、标签、正文块）与未回收的收集卡片（标题、原文、网页快照、标签、追记与 AI 摘要）。

支持以下组合筛选：

- **范围（`scope`）**：全部（`all`）、仅页面（`documents`）或仅收集（`captures`）。
- **标签（`tag`）**：按标签名称忽略大小写精确筛选（应用于文档，与 `all` 组合时自动排除收集项）。
- **页面子树（`rootDocumentId`）**：限定指定页面及其全部有效子页面。
- **更新时间（`updatedAfter`）**：筛选指定 UTC 时刻之后更新的结果（如最近 7 天或最近 30 天，收藏与访问不改动页面更新时间）。

搜索词中的 `%` 与 `_` 按字面字符匹配，不作为 SQL 通配符展开。分页采用基于上条排序位置的游标（`nextCursor`），并与当前账号和筛选条件绑定；只要你改了关键词或筛选条件就会从头查询，服务端也会拒绝把旧游标套到新筛选上，防止结果错页。命中正文时结果会带回 `sourceBlockId`，点击即可直接滚动到对应段落。评分权重与 `pg_trgm` 索引见[知识与收集搜索](../backend/docs/features/search.md)。

## 历史版本对比与恢复

在页面右侧详情打开「历史」标签可按修订号倒序分页浏览快照（`GET /api/v1/documents/{id}/versions`），也可点击「保存当前版本」为当前修订打手工检查点（`POST /api/v1/documents/{id}/versions`，不增加正文修订号）。

选中任意历史版本时，界面展示「当前内容 → 所选版本」的恢复影响对比（包含当前尚未保存的本机草稿），可在「差异 / 全文」之间切换：

- **标题变化**：高亮展示恢复前后的标题差异。
- **正文块变化**：按顶层块区分新增、移除、修改与移动；嵌套列表、表格与格式变化计为修改，可展开只读预览核对。
- **资源引用变化**：列出图片、附件、HTML 作品与图表的引用增减；移除引用不会删除私有对象存储中的原始字节。

点击「恢复此版本」需二次确认，客户端携带当前读取到的 `baseRevision` 调用 `POST /api/v1/documents/{id}/versions/{revision}/restore`。恢复走常规保存事务并生成一条新的递增修订，原有历史快照绝不改写；如果页面在你查看历史期间又被修改过，服务端返回 `409 revision_conflict` 提醒核对，避免静默覆盖新内容。页面在树中的位置与标签不受恢复影响。后端规则见[文档历史与检查点](../backend/docs/features/document-history.md)。

## 相关验证入口

- **前端单测与布局夹具**：`apps/web/tests/unit/features/documents/version-diff.test.ts`、`version-history.test.tsx`、`apps/web/tests/unit/features/search/use-document-search.test.ts`，以及 Playwright 夹具 `apps/web/tests/e2e/favorite-feedback.spec.ts`、`navigation-display.spec.ts`、`navigation-fidelity.spec.ts`、`search-scope-fixture.spec.ts`。
- **后端单测与真实数据库集成**：`NavigationStateFlowTest`、`GlobalSearchFlowTest`、`HistoryFlowTest`，以及隔离 PostgreSQL 集成测试 `KnowledgeWorkflowIT`。运行前提见[测试与环境说明](testing-and-environments.md)。

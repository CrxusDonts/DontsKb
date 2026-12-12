# 离线导入与导出

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明知识库多文件与 ZIP 预览、原子导入及原生往返导出的契约与一致性边界。公开 HTTP 定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，原生正文见 [富文本正文](rich-content.md)，Markdown 转换见 [Markdown 交换](markdown.md)。

导入导出功能归属 `knowledge` 模块，统一组织在 `exchange` 包树（`application.exchange.{batch,markdown,workspace,dto,port}`、`domain.exchange`、`infrastructure.exchange.{archive,persistence}`）与 `interfaces.http.exchange.WorkspaceExchangeController` 下，仅在开启附件功能时注册 HTTP 入口。全部接口位于 `/api/v1/exchange/**`，要求 opaque Bearer 会话，归属由服务端可信身份确定。`KnowledgeExportService` 在一致只读事务内读取文档快照，`KnowledgeImportService` 在确认事务内批量落库；导出先经 `AssetApi.requireOwned` 批量校验全部附件归属后再读取原始字节。

## 预览、确认与不确定结果

- `POST /api/v1/exchange/imports/preview`：以 multipart `files` 提交多份 Markdown/HTML 或单个 ZIP，返回 `digest`、`documents`、`assetCount` 与 `warnings`。`documents` 包含完整正文、标题、父页面与同级位置。预览不写入页面、附件或操作记录，也不访问远程 URL。
- `POST /api/v1/exchange/imports/confirm`：重新提交相同的 `files`、`preview.digest` 与客户端新建的 UUID `operationId`，成功返回 201 与操作收据；摘要不一致返回 409。每次导入均创建新页面、`blockId` 与新资源，不覆盖同名页面；预览阶段生成的临时 ID 仅用于检视，最终 ID 以收据为准。
- `GET /api/v1/exchange/imports/{operationId}`：查询 `uploading`/`failed`/`completed` 状态、已确认上传的资产 ID、新建页面列表及告警；缺失或跨账号返回 404。进行中或已失败的操作不可自动重跑；已完成操作同输入幂等返回原收据，同 ID 异输入返回 409。

确认阶段先完成语法、父链、标签、路径、资源元数据与预算校验，在短事务内预留操作记录，随后于数据库事务外上传全部文件；最终将新建文档（修订 1）、不可变历史、块/链接/资源投影、页面树导航、标签、手工附件列表与完成收据放入同一事务原子提交。任意后续页面或手工附件绑定失败时整批回滚。

例如，同一批文章都带有已有标签 `Notes`，并引用同一张图片。写入时会一次检查本批页面 ID，按账号复用标签并批量写入关联。正文中的附件 ID 跨页去重后每组最多校验 100 个，仍会逐处核对声明和用途。如果另一页把这张图片当作 HTML 嵌入，整批都会失败。Web 在确认导入后也会刷新「全部文档」和按标签筛选的列表。

账号级写操作（含导入确认、页面树调整、标签同名查找/创建及操作状态持久化）统一通过 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取事务级咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，不跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。

对象存储上传与数据库不构成分布式事务。上传或提交失败时记录 `failed` 与已上传资产 ID，已落盘的私有文件予以保留，不自动删除或静默重试；若进程中断遗留 `uploading` 状态，客户端断线恢复时先 `GET` 核对结果，避免换用新 `operationId` 重复导入。操作收据不保存文件原始字节。

领域状态由 `ImportState(code, desc)` 与 `ImportOperation` 控制：仅 `uploading` 允许推进，终态不可逆转，仅 `completed` 携带新建页面清单。HTTP 与数据库 JSON 通过 `ImportReceipt` 显式转换小写状态码。

## 文件格式、链接映射与无损归档

- **Markdown ZIP**：按目录层级生成父页面并依相对路径稳定排序；本地页面链接映射到本批新文档 ID，本地附件仅上传被引用的文件。找不到目标的本地引用整批拒绝，页内 fragment 不冒充原生块锚点并给出告警；外部图片按 Markdown 降级规则转为文字并告警，不抓取外链；系统辅助文件跳过，未引用附件不上传并告警。
- **HTML 文件**：经 `jsoup 1.24.1` 解析标题并检查外部资源声明，原始 UTF-8 字节保存为私有 `text/html` 附件与原生 `htmlEmbed` 节点。预览不执行脚本或发起网络请求，`externalResources` 默认为 `false`。
- **导出（`POST /api/v1/exchange/exports`）**：提交 `{documentIds, includeDescendants}`（须显式非空选择并指定布尔值 `includeDescendants`），返回 ZIP 二进制流。树、正文、标签和手工附件关系在 `REPEATABLE READ` 事务内读取。所选集合外的父页面收敛为根，后代仅在 `includeDescendants=true` 时纳入。导出只包含服务端已保存快照，不含历史修订、本地草稿、凭据或未引用附件。
- **原生 ZIP 归档结构**：包含 `manifest.json`（`formatVersion: 2`）、`README.md`、`warnings.json`、`documents/<id>.md` 与 `assets/<id>/<filename>`。`manifest.json` 完整保存版本化原生 JSON、层级、标签与每篇文档的 `attachmentIds` 手工附件列表，使表格合并格、分栏、颜色、图表、HTML 作品与资源声明在往返中不因 Markdown 投影而丢失。导入原生归档时仅接受 `formatVersion: 2`（拒绝其他或未知格式版本），校验全部资源长度与 SHA-256，重新分配文档、块与资源 ID，并映射独立 `internalLink` 节点与行内链接（含 `?block=` 块定位）；未入选的内部目标去除链接并保留文本与其余样式，同时给出告警；手工附件按新资源 ID 在同一事务内批量绑定且不额外推进修订。

导出先按页面树顺序确定选择范围，超过 100 页时在读取正文前拒绝。随后[批量查询](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/exchange/persistence/ExportMapper.java)分别读取正文、标签和手工附件关系，每组各查一次，均限定当前账号及活动页面。按页面 ID 合并后仍沿用树序、标签名称顺序与附件绑定顺序。缺少所选正文时导出失败，避免生成不完整的包。附件归属校验和字节下载另行执行。

## 容量边界与依赖

- 导入原始文件合计 ≤ 6 MiB，multipart 请求 ≤ 8 MiB；导出原始总量与最终 ZIP ≤ 20 MiB；ZIP 解压累计 ≤ 64 MiB；单份 Markdown/HTML 源码 ≤ 8 MiB，单个 HTML 嵌入 ≤ 5 MiB；Markdown 转换同时受 262,144 UTF-16 码元输入上限与原生 v4 正文预算约束。
- 单批最多 100 篇新页面（含目录页）、100 个引用资源、300 个 ZIP 条目（含目录）；导出含后代超过 100 篇直接拒绝，不静默截断。
- ZIP 使用 Apache Commons Compress `1.28.0` 基于中央目录读取并校验 CRC 与长度，拒绝加密条目、符号链接、重复路径、非法路径及解压炸弹；路径统一 NFC 归一化，禁止绝对路径、反斜杠、盘符与 `..` 片段，全程不解压到本地磁盘。
- Markdown 使用 CommonMark `0.32.0` 及官方 GFM/任务列表扩展，HTML 使用 `jsoup 1.24.1` 纯字符串解析（[1.24.1 发布说明](https://jsoup.org/news/release-1.24.1)），不调用网络 API。
- JSON 接口沿用统一 `ApiResponse`；导出 ZIP 为二进制例外响应，附 `Content-Disposition: attachment`、`Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`。

## 验证入口

单元测试覆盖导入规划、摘要校验、原生资源与块 ID 重映射、HTML 离线解析、恶意 ZIP 防护、幂等重放与上传失败回滚；`WorkspaceExchangeIT` 在独立 PostgreSQL / SeaweedFS 与打包 JAR 环境中验证原生 ZIP 归档（`formatVersion: 2`）往返闭环以及手工附件绑定失败时的整事务回滚。

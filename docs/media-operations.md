# 媒体操作与资源生命周期

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

> [!NOTE]
> 本文梳理私有媒体上传、正文引用、手工附件绑定与孤立资源保护的跨端边界。服务端上传协议、事务校验和对象存储配置详见[私有附件](../backend/docs/features/assets.md)、[正文图片与文件资源](../backend/docs/features/content-assets.md)与[文档附件关联](../backend/docs/features/document-attachments.md)。

Java 后端统一托管私有 S3 兼容桶中的不可变原始字节，并在 PostgreSQL 中记录归属元数据。文档正文和历史快照只保存 `assetId` 与展示属性，不存对象键、临时签名地址或应用凭据。

## 三层独立关系

DontsKb 把“文件字节本身”“正文里的内嵌媒体”和“页面侧栏的手工附件”明确分开，避免删改正文时误伤历史版本或手工关联：

| 层次 | 核心接口 | 规则与边界 | 权威专题 |
| --- | --- | --- | --- |
| 私有附件直传与读取 | `POST /api/v1/assets/uploads`<br>`GET /api/v1/assets/uploads/{id}`<br>`POST /api/v1/assets/uploads/{id}/complete`<br>`GET /api/v1/assets/{id}`<br>`GET /api/v1/assets/{id}/content` | 客户端先申请短时条件 PUT 票据再直传 S3（应用 Bearer/Cookie 绝不发往 S3），后端确认时核验真实大小、MIME 和 SHA-256；新上传上限 `6 MiB`，确认后字节不可覆盖 | [私有附件 API](assets-api.md)<br>[私有附件实现](../backend/docs/features/assets.md) |
| 正文内嵌媒体与历史引用 | 随文档保存或原子编辑提交；只读查询 `GET /api/v1/documents/{id}/content-assets` | 覆盖 `assetImage`、`attachment`、`diagram`（源与 PNG 预览成对引用）和 `htmlEmbed`；每篇最多 100 个唯一资源，图片仅接受 `image/png`、`image/jpeg`、`image/gif`、`image/webp`、`image/avif`；保存时同事务更新当前引用并锁定历史版本引用 | [正文契约](content-contracts.md)<br>[正文资源实现](../backend/docs/features/content-assets.md) |
| 手工文档附件列表 | `GET /api/v1/documents/{id}/attachments`<br>`POST /api/v1/documents/{id}/attachments`<br>`DELETE /api/v1/documents/{id}/attachments/{assetId}` | 与正文内嵌引用彼此独立；绑定或解绑不改正文、不推进文档 `revision` 或历史，每篇最多绑定 100 个唯一附件；`DELETE` 只解除关联行，不删除原始附件 | [文档附件关联](../backend/docs/features/document-attachments.md) |

## 媒体替换与安全预览

- **先上传确认，再写进正文**：不论是 Web 编辑器、内置 Agent 还是外部 CLI，替换图片、附件、HTML 作品或 Mermaid/draw.io 源与预览时，都必须先走完私有附件上传确认，再通过文档保存或原子编辑计划（`POST /api/v1/documents/{id}/edits/preview` → `/commit`）更新块属性。CLI 提供 `dontskb media prepare` 生成保留块身份与展示属性的 `set_attributes` 计划，用法见[CLI 使用指南](cli.md)。
- **预览通过不代表正文已保存**：本地生成图表预览或上传完成只说明文件已经就绪；只有拿到服务端正式保存或编辑回执，文档里的引用才真正生效。
- **HTML 隔离预览**：HTML 作品通过认证接口拉取私有字节后，放进隔离的 `sandbox` 运行时里展示，不携带应用 Bearer，也不在服务端执行脚本；页面可以感知浅色或深色主题。所有网页、正文与外部附件字节都按不可信输入处理。

## 孤立资源与临时对象生命周期

系统把“还没确认的临时上传对象”和“已经确认的正式私有附件”分开管理：

- **过期未完成上传票据自动回收**：上传票据有效期 10 分钟；过期超过 1 小时仍未完成的 `pending` 票据，会由后台定时认领并清理其随机对象键。一旦确认进入 `completed`，正式附件永远不会进入这个清理流程。
- **Agent 沙箱临时对象独立回收**：代码沙箱的运行归档和检查点记在独立的临时对象账本（`runs`/`snapshots`）里，7 天到期后按原对象回收，不影响正式附件或已发布作品。
- **已确认正式附件长期保留**：从当前正文移除图片、解除手工附件关联、把文章移入回收站、恢复历史版本或重复上传同一文件，都不会删掉已确认的 `assets` 记录和 S3 原始字节，确保不可变历史和回执始终完整。当前不提供在线永久删附件或自动扫描清理孤立正式对象的接口。
- **运维与备份边界**：对象桶 CORS、独立浏览器上传端点（`BACKEND_ASSET_UPLOAD_ENDPOINT`）、停写联合备份（同步停写应用与资源清理后再备份数据库与对象存储）和空目标恢复见[生产运维手册](operations.md)。

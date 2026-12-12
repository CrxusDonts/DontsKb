# 媒体操作与资源生命周期

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

你把日志截图插入第 9 版笔记，又把同一个文件挂在侧栏。第 10 版删掉了正文图片。为什么侧栏还有附件，旧版也照样看得到图？

| 现在要查的内容 | 看哪里 | 示例结果 |
| --- | --- | --- |
| 最新正文有没有用这张图 | 第 10 版正文或 `content-assets` | 已经移除 |
| 以前的文章还能不能显示它 | [第 9 版历史](navigation-and-history.md#历史版本对比与恢复) | 该版仍然引用这张图 |
| 侧栏是否还挂着文件 | `attachments` | 仍有手工关联，单独解绑才消失 |
| 博客读者能否看见原图 | [当前公开快照](personal-blog.md) | 如果公开的是带图的第 9 版，读者仍可看见。要更新或撤回那次发布 |

四处可以引用同一份不可变文件。若问题出在刚插入时，先沿[上传时序图](assets-api.md)确认文件和文章分别保存到了哪一步。

## 三层独立关系

DontsApp 把“文件字节本身”“正文里的内嵌媒体”和“页面侧栏的手工附件”明确分开，避免删改正文时误伤历史版本或手工关联：

| 层次 | 核心接口 | 规则与边界 | 权威专题 |
| --- | --- | --- | --- |
| 私有附件直传与读取 | `POST /api/v1/assets/uploads`<br>`GET /api/v1/assets/uploads/{id}`<br>`POST /api/v1/assets/uploads/{id}/complete`<br>`GET /api/v1/assets/{id}`<br>`GET /api/v1/assets/{id}/content` | 客户端先申请短时条件 PUT 票据再直传 S3（应用 Bearer/Cookie 绝不发往 S3），后端确认时核验真实大小、MIME 和 SHA-256；新上传上限 `6 MiB`，确认后字节不可覆盖 | [私有附件 API](assets-api.md)<br>[私有附件实现](../backend/docs/features/assets.md) |
| 正文内嵌媒体与历史引用 | 随文档保存或原子编辑提交；只读查询 `GET /api/v1/documents/{id}/content-assets` | 覆盖 `assetImage`、`attachment`、`diagram`（源与 PNG 预览成对引用）和 `htmlEmbed`；每篇最多 100 个唯一资源，图片仅接受 `image/png`、`image/jpeg`、`image/gif`、`image/webp`、`image/avif`；保存时同事务更新当前引用并锁定历史版本引用 | [正文契约](content-contracts.md)<br>[正文资源实现](../backend/docs/features/content-assets.md) |
| 手工文档附件列表 | `GET /api/v1/documents/{id}/attachments`<br>`POST /api/v1/documents/{id}/attachments`<br>`DELETE /api/v1/documents/{id}/attachments/{assetId}` | 与正文内嵌引用彼此独立；绑定或解绑不改正文、不推进文档 `revision` 或历史，每篇最多绑定 100 个唯一附件；`DELETE` 只解除关联行，不删除原始附件 | [文档附件关联](../backend/docs/features/document-attachments.md) |

## 媒体替换与安全预览

- **先上传确认，再写进正文**：不论是 Web 编辑器、内置 Agent 还是外部 CLI，替换图片、附件、HTML 作品或 Draw.io 源与预览时，都必须先走完私有附件上传确认，再通过文档保存或原子编辑计划（`POST /api/v1/documents/{id}/edits/preview` → `/commit`）更新块属性。CLI 提供 `dontskb media prepare` 生成保留块身份与展示属性的 `set_attributes` 计划，用法见[CLI 使用指南](cli.md)。
- **Mermaid 的源码存在正文里。** 修改 Mermaid 代码块后直接保存正文。Draw.io 图表才需要成对维护源文件与预览图。[特殊块的格式](content-contracts.md)
- **HTML 隔离预览**：HTML 作品通过认证接口拉取私有字节后，放进隔离的 `sandbox` 运行时里展示，不携带应用 Bearer，也不在服务端执行脚本；页面可以感知浅色或深色主题。所有网页、正文与外部附件字节都按不可信输入处理。

## 孤立资源与临时对象生命周期

系统把“还没确认的临时上传对象”和“已经确认的正式私有附件”分开管理：

- **过期未完成上传票据自动回收**：上传票据有效期 10 分钟；过期超过 1 小时仍未完成的 `pending` 票据，会由后台定时认领并清理其随机对象键。一旦确认进入 `completed`，正式附件永远不会进入这个清理流程。
- **Agent 沙箱临时对象独立回收**：代码沙箱的运行归档和检查点记在独立的临时对象账本（`runs`/`snapshots`）里，7 天到期后按原对象回收，不影响正式附件或已发布作品。
- **用户已保存的附件长期保留**：从当前正文移除图片、解除手工附件关联、把文章移入回收站、恢复历史版本或重复上传同一文件，都不会删掉已确认的 `assets` 记录和 S3 原始字节，确保不可变历史和回执始终完整。当前不提供在线永久删附件或自动扫描清理孤立正式对象的接口。
- **后台会单独处理少数失去引用的对象。** 例如转存封面成功但[快照未落库](../backend/capture/src/main/java/com/donts/backend/capture/application/snapshot/CaptureSnapshotService.java)，或[技能包被替换](../backend/agent/src/main/java/com/donts/backend/agent/application/skill/AgentSkills.java)，服务会[检查相关附件是否仍有引用](../backend/asset/src/main/java/com/donts/backend/asset/infrastructure/persistence/metadata/MybatisAssets.java)。这种清理只处理该操作涉及的对象。
- **运维与备份边界**：[对象桶 CORS 与浏览器上传端点](../backend/docs/operations.md#s3直传端点与cors)需同时核对。停写联合备份（同步停写应用与资源清理后再备份数据库与对象存储）和空目标恢复见[生产运维手册](operations.md)。

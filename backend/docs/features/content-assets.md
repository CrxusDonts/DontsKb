# 正文图片、文件与历史资源

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明原生正文内嵌资源（图片、附件、HTML 与图表源/预览）的归属校验、引用表一致性与历史保护机制。原生节点定义见 [富文本正文](rich-content.md)，Markdown 交换见 [Markdown 交换](markdown.md)，私有上传与下载见 [私有附件](assets.md)。

原生正文（`schemaVersion=4`）使用 `assetImage`、`attachment`、`htmlEmbed` 及图表相关节点引用已上传的私有附件。调用方先完成附件上传，再将返回的 `id`、`filename`、`mimeType` 与 `size` 写入节点属性；`blockId` 在正文内唯一，`alt` 为可选说明：

```json
{
  "schemaVersion": 4,
  "editor": {
    "type": "doc",
    "content": [
      {
        "type": "assetImage",
        "attrs": {
          "blockId": "image-1",
          "assetId": "4f76b49d-1e66-46b1-9de8-6b3192f3db9f",
          "filename": "image.png",
          "mimeType": "image/png",
          "size": 100,
          "alt": "图片说明"
        }
      }
    ]
  }
}
```

以上示例仅用于说明结构，写入时元数据必须与真实上传记录一致。所有资源节点均受原生正文全篇预算与块身份约束，单篇最多引用 100 个唯一资源；允许重复引用，去重清单按首次出现顺序返回，同一资源同时被作为图片或图表预览引用时保留图片用途标记。领域层仅校验结构与引用提取，存在性、归属与媒体类型由应用保存入口批量校验；正文不保存对象键或签名 URL。

## 归属校验与读取

- 文档创建、整篇保存与历史恢复统一经 `DocumentService` 处理：先校验文档、修订与标题，再调用一次 `AssetApi.requireOwned` 批量核验正文全部资源，任一缺失或归属他人返回 404，不保存部分正文。
- `assetImage` 仅允许已登记的 `image/png`、`image/jpeg`、`image/gif`、`image/webp` 与 `image/avif`；SVG、HTML 等可作为普通 `attachment`（或各自受控节点），作为图片引用时返回 400。附件模块关闭而正文含资源引用时返回 503；无资源引用的文档不调用附件模块。
- 媒体类型校验基于已登记附件元数据，下载仍沿用私有下载入口（校验归属、长度与 SHA-256，响应 `application/octet-stream`、`attachment`、`nosniff` 与 `no-store`），不开放受信任 HTML 或 SVG 同源内联执行。
- `GET /api/v1/documents/{id}/content-assets` 在附件启用时返回当前活跃文档正文引用的去重 `AssetView[]`（按首次出现顺序）。先核验文档归属与活跃状态，再一次批量读取元数据，不读取 S3 字节，避免 N+1 查询。正文资源与手工文档附件列表彼此独立，编辑正文不会自动改动手工附件列表。

## 事务一致性与历史保护

- [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含当前正文资源引用表 `knowledge_document_content_assets` 与版本资源引用表 `knowledge_document_version_assets`。
- 每次成功写入正文时，当前引用表按整集合替换（CAS 失败不改引用），同时在追加不可变历史快照后写入该修订对应的版本引用。正文更新、搜索投影、当前引用、历史快照与历史引用全部处于同一数据库事务，任一步失败整体回滚。
- [DocumentAssetValidator](../../knowledge/src/main/java/com/donts/backend/knowledge/application/content/DocumentAssetValidator.java) 批量校验资源归属与元数据。[MybatisDocuments](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/document/MybatisDocuments.java) 按账号和文档维护引用，历史引用还记录具体修订。从正文移除资源仅移除当前引用，不删除旧历史快照或底层存储字节；移入回收站保留当前引用，恢复历史前再次校验资源归属。当前不提供自动 GC 或按孤立引用删除原始字节的命令。
- Markdown 交换使用独立段落 `![说明](asset:UUID)` 与 `[文件名](asset:UUID)` 表达资源块；预览阶段仅解析 URI，不查询或认领附件，确认保存时才执行归属核验，详见 [Markdown 交换](markdown.md)。

## 验证入口

- [ContentAssetFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/contentasset/ContentAssetFlowTest.java)：真实执行正文资源校验与文档保存流程，Mockito 仅隔离附件、仓储与时钟边界。
- [DocumentMediaIT](../../backend-app/src/test/java/com/donts/backend/integration/DocumentMediaIT.java)：基于独立 PostgreSQL / Redis / SeaweedFS 与打包 JAR，验证上传、正文保存/读取/搜索、移除当前引用、历史恢复、软删除/恢复、跨归属与 MIME 拒绝，以及历史引用写入失败后的整事务回滚。

# 正文图片、文件与历史资源

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[文档导航](../README.md) · [正文规则](rich-content.md) · [Markdown交换](markdown.md) · [私有附件](assets.md)

当前原生正文使用 `assetImage` 和 `attachment` 节点。先上传资源，再把返回的id、filename、mimeType和size写入节点属性；blockId在正文内唯一，alt为可选说明：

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

这只是结构样例，示例ID不对应可直接保存的资源，元数据必须匹配真实上传结果。图片、附件、HTML和图表各有明确的类型化属性及结构约束；所有资源节点服从原生正文的全篇预算与块身份规则，每篇最多100个唯一资源。重复引用允许，去重列表按首次出现顺序返回，同一资源被用作图片或图表预览时提升图片标记。

领域只验证结构与引用，实际存在性、归属和媒体声明由应用保存入口批量校验。正文不保存对象键或授权URL；不接受旧assetFile/caption原型节点。完整节点和投影规则见[原生正文](rich-content.md)。

## 归属与读取

普通创建、整篇保存和历史恢复均走统一DocumentService。先校验文档/修订/标题，再一次性查询AssetApi.listOwned验证全部资源，任何缺失或他人资源都404，不能保存部分正文。图片只接受元数据类型image/png、image/jpeg、image/gif、image/webp和image/avif；SVG/HTML等可以作为普通文件，作为图片时400。附件关闭且正文引用资源时503，无资源的文档不调用附件边界。

媒体类型来自已登记元数据，此检查不等于图像解码、像素预算或实际文件格式鉴定。本轮仍使用已有私有下载接口，先校验归属、长度与摘要，再用octet-stream、attachment、nosniff和no-store输出；不开放受信HTML或SVG内联执行。

`GET /api/v1/documents/{id}/content-assets`
在附件启用时返回正文引用的AssetView数组，按同一个正文快照中的首次出现顺序去重。先检查自己活动文档，再一次批量读取元数据，不读S3字节，不产生N+1。它与手工文档附件列表是两种关系，修改正文不会自动绑定或解绑手工列表。

## 一致性和历史

V8新增当前引用表knowledge_document_content_assets和版本引用表knowledge_document_version_assets。当前表随成功正文写入整集合替换，CAS失败不改引用；历史表在新增不可变快照后写入同修订的引用。正文、搜索、当前引用、快照与历史引用均参与同一个应用事务，任何一步失败整体回滚。

两张表都使用携带owner的资源/文档复合外键；历史引用额外关联同owner的确切文档修订。从当前正文移除资源只移除当前引用，不删除旧快照或原始字节。回收站操作保留当前引用，新历史同样保护资源，恢复历史前仍重新验证归属。没有自动GC、永久删除或可以据此清理孤立对象的生产命令。

Markdown以 `![说明](asset:UUID)` 和 `[文件名](asset:UUID)`
交换资源块，要求独立段落；预览只解释URI，不查询或认领资源，确认保存时再验证归属。不能据预览成功推断资源已上传或可访问；具体降级与告警见[Markdown](markdown.md)。

## 可执行验证

[ContentAssetFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/contentasset/ContentAssetFlowTest.java)
集中验证真实资源校验/文档流程，Mockito只替换公开附件、数据库和时钟边界。[DocumentMediaIT](../../backend-app/src/test/java/com/donts/backend/integration/DocumentMediaIT.java)
用本次专用S3/PostgreSQL/Redis和真实JAR验证上传字节、保存/读取/搜索、移除当前引用、恢复历史、软删/恢复、跨归属/MIME拒绝，以及历史引用写入失败后的整体回滚。现有Web私有图片和隔离HTML真实渲染另见[客户端验收](../verification/2026-11-07-java-migration.md)
；物理输入法与真机输入未验收。

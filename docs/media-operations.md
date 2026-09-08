# 媒体操作、变更摘要与孤立资源

## 图片与图表发布

文档 changes/preview 和 changes 接口除原有五种操作外，支持：

```json
{"type":"replaceImage","blockId":"image-block","assetId":"新的已激活资源 UUID"}
```

```json
{"type":"replaceDiagram","blockId":"diagram-block","sourceAssetId":"源文件 UUID","previewAssetId":"PNG 预览 UUID"}
```

请求仍携带 baseRevision、idempotencyKey 和 operations。操作可以与插入、移动、属性修改等混合，按顺序在副本执行，最终一次校验、一个修订提交。图片必须指向图片类型，图表源为 text/plain、预览为 image/png，两个资源必须不同且均已激活、属于当前工作区。服务端从数据库读取元数据，客户端不能借请求伪造文件信息。

图片替换仅更新资源 ID、文件名、MIME 与大小，保留 blockId、说明、宽度与对齐。图表替换只更新源/预览，保留标题。共享 buildImageReplacement / buildDiagramReplacement 生成既有属性 patch，Web 和 API 复用相同规则。纯操作引擎执行 replaceImage/replaceDiagram 时需通过第三个参数的 assets 映射提供已解析元数据；未提供时拒绝操作，不能绕过服务端资源校验。

网页“替换图片”先上传，再更新当前节点，失败保留原图；替换可以一次撤销。图表上传源文件成功而预览失败时，当前编辑会话重试复用成功的源资源；新 XML/导出会使旧准备状态失效。两份资源都就绪后才发布引用，未完成时继续触发离开保护。页面关闭、退出登录和取消不会把半成品发布到正文。

这不证明 draw.io 源文件与预览视觉一致，也不提供服务端 XML 渲染或 cell 编辑。

## 净变更摘要

新预览与提交结果提供 summary：

```json
{"titleChanged":false,"blocks":[{"blockId":"image-block","changes":["resources"]}]}
```

changes 包括 inserted、deleted、moved、text、attributes、resources，可同时存在。比较的是最终前后快照，不是请求列表；插入/删除引起的自然下标移动、对象键顺序、相同样式的文本分段不算额外变化。格式范围移动属于 attributes。容器内子块的修改由子块报告，避免逐层重复。

同级重排采用保留最长稳定序列的方式报告一组最小移动；它不是用户操作历史，交换两个块可能只标记其中一个。摘要不携带旧正文副本或签名 URL。预览与正式提交在相同基线下应一致，提交仍检查 revision。新回执持久保存摘要；旧回执重放可能没有 summary，客户端须兼容。

## 生命周期

pending 上传继续由 cleanup-uploads 处理。已激活但无引用的资源由新的 cleanup-assets 处理，默认 dry-run，至少保留 24 小时，每轮最多处理 100 个。执行方式与安全边界见[运维手册](operations.md)。没有启用自动清理任务。

当前正文、回收站、全部历史、成功回执及已保存资源投影都保护资源。未知或无法解析的内容版本使整个工作区跳过清理。实际删除会在与文档写入相同的工作区锁内复核并提交 deleting 状态，然后删除文件/对象，最后删除数据库记录；对象删除失败时保留状态供重试。新的正文提交不能引用 deleting 资源。

本地离线草稿不在服务端扫描范围内。24 小时宽限期只是上传后未提交资源的保留窗口，长时间离线的草稿可能需要重新上传资源；正常已发布资源因正文或历史引用会继续保留。备份时同时暂停 API 写入与资源清理。

检查 retained snapshots 的成本与工作区历史量相关；当前为个人知识库实现，尚未增加历史资源引用索引或历史淘汰策略。

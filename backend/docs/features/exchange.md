# 离线导入与导出

[文档导航](../README.md) · [公开契约片段](../contracts/exchange-openapi.yaml) · [原生正文](rich-content.md) · [Markdown](markdown.md)

导入导出归 `knowledge`，统一位于 `application/domain/infrastructure` 下的 `exchange` 功能包树（`application.exchange.{batch,markdown,workspace,dto,port}`、`domain.exchange`、`infrastructure.exchange.{archive,persistence}`）及
`interfaces.http.exchange.WorkspaceExchangeController`，启用附件功能时注册入口。HTTP继续使用 `/api/v1/exchange/**`
，操作状态、幂等回执和事务规则保持不变。所有接口要求登录，归属只取服务端账号。模块内的 KnowledgeExportService 在一致读事务中读取页面，KnowledgeImportService 在确认事务中批量创建页面。导出先用 AssetApi.requireOwned 批量确认全部附件归属，再读取原始字节。

## 预览、确认与不确定结果

- `POST /api/v1/exchange/imports/preview`：multipart `files`，接受多份 Markdown/HTML，或一份 ZIP。返回
  `digest/documents/assetCount/warnings`。documents 包含可检查的完整正文、标题、父页面与同级位置。此步骤不写页面、附件或操作记录，不读远程
  URL。
- `POST /imports/confirm`：重新提交相同 files、preview.digest、客户端新建 operationId(UUID)。成功201，data
  为操作收据；摘要变化409。每次导入都新建页面、blockId及资源，不覆盖同名页面。预览随机标识只是检查用标识，最终标识以收据为准。
- `GET /imports/{operationId}`：读取
  uploading/failed/completed、已确认上传资源ID、整批新页面和告警。跨账号或缺失404。上传中或失败操作不可自动再次执行，相同已完成操作返回原收据；相同ID不同输入409。

确认先完整验证语法、父链、标签、路径、资源元数据/用途与预算，短事务预留操作，随后在数据库事务外上传本次文件；最后正文、修订1、不可变历史、块/链接/资源投影、树、标签、手工附件列表和完成收据在同一事务提交。第二页或后续手工附件绑定失败时，前面的页面、历史、投影和关联也全部回滚。普通标签创建与导入同名查找/创建使用相同owner行锁。

资源上传与数据库不组成分布式事务。上传或最终提交失败会记录 failed 及已确认上传ID，已经上传的私有文件保留，不擅自删除或自动重试。进程中断可能保留
uploading；连接断开时先GET核对结果，不生成新操作重复导入。操作收据不保存文件原始字节。

领域状态由 `ImportState(code, desc)` 表达，`ImportOperation`
自身负责开始、进度、失败和完成转换。仅上传中允许推进，终态不可继续；只有完成状态能携带新页面，已确认上传清单只能保留或增加。HTTP
与数据库 JSON 通过 `ImportReceipt` 显式转换，继续使用原有小写状态码，领域不依赖 JSON 框架。事务服务只协调账号锁、知识批量导入和回执的原子写入。

## 文件、链接与无损归档

普通 Markdown ZIP 根据目录生成父页面，按相对路径稳定排序；本地页面链接映射本批新ID，本地附件只上传被引用的文件。找不到的本地引用整批拒绝，页内
fragment 不冒充原生块地址，并返回告警。外部图片仍使用 Markdown 转换的文字降级/告警，不下载外链。系统辅助文件跳过、未引用附件不上传并告警。

HTML 通过 jsoup 1.24.1 解析标题与检查外部资源，原始 UTF-8 字节完整保存为私有 `text/html` 附件及原生
htmlEmbed。预览不运行脚本或获取URL，externalResources 默认false；不以不完整的HTML→Markdown转换替换原稿。

`POST /api/v1/exchange/exports {documentIds,includeDescendants}` 输出ZIP二进制，要求显式非空选择，includeDescendants必须提供。树、正文与标签在
REPEATABLE_READ 中读取；所选集合外父页面转为根，后代只在明确选择时包含。只导出服务器已保存快照，不包含历史、本地草稿、凭据或未引用文件。

ZIP v2 包含 manifest.json、README.md、warnings.json、documents/<id>.md、assets/<id>/<filename>。manifest
保存完整版本化原生JSON、层级/标签与每篇attachmentIds手工附件列表，表格、分栏、颜色、图表、HTML与资源声明不会因可读Markdown投影而丢失。Markdown中资源及所选页面链接变为归档相对路径（URI
path独立识别目标，块query在可读Markdown中去除并告警，原生JSON仍完整保留）；未选内部目标不扩大选择，返回告警。导入manifest
v2时校验全部资源长度/SHA256，重新生成文档/块/资源标识并映射独立internalLink节点及文字link mark（包括?block=
块地址）；未选目标仅去掉链接、保留文字和其他样式并告警；手工附件从本次新资源映射后与正文在同一事务恢复；不在批次内的原生内部页面链接保留label并告警。正文与手工附件资源跨页面汇总去重，只查询一次完整元数据并各读一次字节。手工附件绑定复用内部批量用例，完整owner/活动/容量预检后一次查询唯一资源集合，不逐个调用get，绑定不额外增加正文修订。首版不读取旧系统manifest
v1，未知版本明确拒绝。

## 边界与依赖

- 导入原始文件累计不超过6MiB，multipart请求不超过8MiB；导出原始总量/最终ZIP仍不超过20MiB；ZIP展开累计64MiB；每份Markdown/HTML源码最多8MiB，HTML嵌入仍最多5MiB。Markdown转换同时服从262144
  UTF-16输入限制，原生正文使用其独立v4预算。
- 最多100新页面（包含目录页）、100实际引用资源、300 ZIP条目（含目录）；导出包含后代超过100时拒绝，不静默截断。
- ZIP使用Apache Commons Compress 1.28.0中央目录读取，检查CRC/长度，拒绝加密、符号链接、重复、不安全路径及解压超限。路径采用NFC，拒绝绝对路径、反斜杠、驱动器与dot片段；从不解压到本机目录。
- Markdown只使用CommonMark
  0.32.0及官方GFM/task扩展修改AST与渲染，不手写语法转义器。HTML只调用jsoup字符串解析，不使用网络连接API。jsoup版本依据[官方1.24.1发布说明](https://jsoup.org/news/release-1.24.1)。
- JSON成功与失败沿用ApiResponse。ZIP为明确二进制例外，附件下载、no-store/nosniff；错误仍为业务JSON。未开启附件功能时不注册交换HTTP入口。

集中测试覆盖规划、摘要、原生资源/块重映射、HTML不取网、恶意ZIP与UTF-8、幂等及上传失败、知识批量预检/复用标签/有界导出。WorkspaceExchangeIT
使用专用真实数据库/S3/JAR验证原生ZIP闭环和注入手工附件绑定中途数据库失败后的全事务回滚。

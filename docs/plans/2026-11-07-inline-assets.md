# 正文图片、文件与历史引用保护

**目标：**继续已授权知识库开发，补齐上传附件进入正文的实际能力。独立Agent仍延后；不修改旧前端/旧数据，不提交推送部署。

**实现取舍：**
新增正文v3，保留v1/v2历史的既有含义。assetImage和assetFile均为块节点，用assetId引用当前账号的不可变私有资源，caption为可选说明；不在正文保存对象键或授权URL。确认写入时校验元数据，正文/当前引用/历史引用在同一数据库事务提交。下载继续使用已有鉴权二进制接口；不开放可执行内联HTML/SVG、永久删除或GC。

## 冻结接口与规则

- ContentNode.Attributes扩展为(blockId,level,language,href,title,start,assetId,caption)
  ，保留2/6参数委托构造。新字段在v1/v2和其他v3节点必须为空。v3沿用v2规则，仅增加assetImage/assetFile块；根/引用/列表项均可包含它们，不能放进行内。
-
图片/文件attrs只允许blockId、assetId、caption，assetId为36字符UUID，caption可省略/空串，最多2000Unicode码点，拒绝NUL/孤立surrogate，计入全篇262144文本预算。新节点无text/marks/content。全篇最多100个唯一资源，重复引用允许，块ID仍唯一。
- domain/content/model/ContentAssetReference(String assetId,boolean image)；DocumentContent.assetReferences()
  返回首现顺序的去重引用，同ID只要有一次图片用途image即true。纯文本投影索引caption，不索引资源ID或地址。
- application/content/DocumentAssetValidator.validateOwned(String ownerId,DocumentContent content)
  ：无引用不访问附件；有引用则通过ObjectProvider<AssetApi>
  取得公开边界（关闭附件时503），一次listOwned验证完整归属，缺失/他人统一404；图片只允许image/png、image/jpeg、image/gif、image/webp、image/avif元数据，其他400。此元数据判断不冒充图像解码/格式鉴定，下载仍octet-stream/no-store/nosniff。
-
DocumentService增加该validator依赖，create先构造有效Document后校验资源再写；save先授权/校验revision与标题，再校验资源再CAS写。history.restore复用save，所有路径保持事务一致；不绕过统一写入链路。
-
infrastructure/persistence/content/ContentAssetMapper由MybatisDocuments调用：insert/update成功后替换当前引用，CAS失败不动引用；appendVersion先写快照再写版本引用。V8只新增引用表/历史三元unique并允许正文版本3。当前表knowledge_document_content_assets
(owner_id,document_id,asset_id,position)，PK(doc,asset)及归属复合FK；历史表knowledge_document_version_assets
(owner_id,document_id,revision,asset_id)，PK(doc,revision,asset)和(版本+归属)/(资源+归属)
FK。0..99位置按首现排序；不删除历史引用，trash/restore的appendVersion也自动保护引用。
- GET /api/v1/documents/{id}/content-assets
  在附件启用时返回当前活动文档引用资源的AssetView数组，先documents.get获取同一个正文快照、再一次listOwned按引用顺序返回，无N+1。手工附件列表仍独立；正文移除只清当前引用，历史和原字节保留。
- MarkdownCodec.parse现在产生v3。标准CommonMark段落恰好一个Image且destination为asset:UUID时转assetImage；单个Link为asset:
  UUID时转assetFile。caption为显示文字，导出交真实Image/Link AST且保留asset:
  UUID；无caption文件显示“附件”。混在普通行内时保留原Markdown文字并返回asset_position_as_text，外部图片仍image_as_text，不抓取URL。预览不验证归属，确认保存时校验，不能用预览冒充上传/鉴权成功。

## 并行任务与独占文件

- [x]
  A：domain/content、现有RichContentFlowTest与新增资源集中场景、rich-content文档。v3合法/非法属性、去重预算、caption投影；把原DocumentFlowTest未知版本3改4。先测试RED，再实现，不跑Maven。
- [x]
  B：CommonMarkMarkdownCodec及其功能测试、Markdown专题。先测试资源URI的图片/文件往返、混合位置降级/外部图片、caption转义及不取网，通知root跑RED再实现；原codec测试中解析版本2更新3。不得改HTTP、POM或共享契约。
- [x]
  C：DocumentAssetValidator、DocumentService接入、MybatisDocuments/ContentAssetMapper、V8、内容资源列表应用/HTTP，及相关按功能测试。允许更新四处DocumentService测试构造（加mock
  validator），测试外部AssetApi/存储，真实业务校验不mock；先测试RED再实现。不能将资产验证放到领域或S3操作塞进事务。
- [x]
  Root：共享规范/静态OpenAPI与真实HTTP/SQL/S3验收。验证真实上传→v3保存→资源数组/搜索→删当前引用→历史恢复，跨归属/错误MIME拒绝且无写入，历史引用插入故障回滚正文/当前引用/历史。V8后全部旧回归重跑，结束一次独立审查。

## 验证

root统一运行Maven，避免共享target并发；Agents先落测试并通知，收到root实际RED后实现。中间可独立编译到临时目录但不写target。最终clean
verify -Pintegration、Python脚本/文档检查，逐项报告边界。本批不做图像解码、编辑器UI、模型、远程资源下载或自动附件清理。

## 本轮实际证据

2026-11-07 `./mvnw -B -ntp spotless:apply clean verify -Pintegration` BUILD
SUCCESS：171项快速回归、28项真实集成均零失败/错误/跳过。DocumentMediaIT三个真实场景全部通过，包含实际私有S3上传和字节核对、V8当前/历史引用保护、恢复/回收站、跨归属与MIME拒绝，以及历史引用触发失败后的整体回滚。默认附件关闭的正式非root镜像也启动通过。

Python12项通过；44篇Markdown无坏链，git diff
--check通过。JAR中的V7/V8齐全，OpenAPI与源文件逐字节一致，SHA256为7061e6a54d6ee695deaefae41b80847bcba3f93573e2f20684b0576c7bb9030f；实际依赖CommonMark0.32.0及同版本删除线扩展。一次独立审查未发现新的重要缺陷；caption纯文字语义已明确记入专题。

旧DontsKb仓库保持无差异；没有提交、推送或部署。后端测试不等于前端渲染/物理输入法、图像解码或生产验收，Agent继续延后。

# 对外内容操作 API 与 CLI

状态：按用户授权自主设计与迁移，接口不兼容旧实现；设计中的具体取舍由本次执行者负责。范围是知识模块公开API、SDK、CLI、文档与隔离验收，不实现Agent运行时，不提交/推送/部署，不接管旧数据。

## 目标与方案

让外部调用方在有限上下文内读懂文档，按稳定块身份修改局部内容，并可靠确认网络重试结果。保持原生Tiptap
v4的结构、marks、属性、资源、CAS及不可变历史。

考虑三种方案：JSON
Patch依赖数组位置且容易丢格式；照搬旧compile/changes协议留下重复入口与旧模型负担；采用一个语义编辑计划协议，有界读取与原生块读取互补。选择第三种，CLI只包装同一套公开协议，不另建编辑规则。用户已将设计取舍与迁移交给执行者，本方案不另设逐步批准点。

## 读取

- `GET /api/v1/documents/{id}/content`：`view=text|markdown|outline`，默认text；可选blockId限定子树；`limit`
  默认12000、范围256..64000
  UTF-16单元。返回documentId、revision、schemaVersion、view、blockId（可空）、text、nextCursor（可空）。outline包含可定位块ID、类型及有界文本说明；Markdown沿用正式codec与损失告警，不能视作无损编辑表示。
-
cursor为有界不透明续读令牌，绑定文档、修订、view、blockId、limit及字符偏移；同一快照续读，不静默切换实时内容。修订变化返回revision_conflict；错误绑定或无效编码返回invalid_input；分页不切开surrogate
pair。每次先验证归属，无凭据进入URL。
- `GET /api/v1/documents/{id}/blocks/{blockId}`
  ：返回documentId、revision、schemaVersion、parentBlockId及完整原生node，不截断JSON。整篇精确读取沿用现有GET
  document；不重复返回根子树和后代子树。

## 编辑计划协议

`POST /api/v1/documents/{id}/edits/preview` 接受计划：`operationId`（UUID）、`baseRevision`（正整数）、可选title、`operations`
（最多100项，只有title变更时可空）。操作按顺序作用于副本，后项可引用前项插入的ID。

操作使用稳定type编码：

- `insert_blocks`
  ：parentBlockId（null为根）、beforeBlockId（null为末尾）、nodes（原生块）或markdown（二者只能有一项）。Markdown调用正式codec，所有生成blockId由operationId+操作序号+树序确定，重试不生成新身份；告警随预览返回。
- `replace_block`：blockId、node；替换节点保留目标blockId，明确提交整块内容；后代新ID不能与外部冲突。
- `set_content`：blockId、content；只改子内容，保留块身份、类型和属性。
- `set_attributes`：blockId、attributes；合并属性补丁，禁止修改blockId；显式null、缺省与值遵循原生规则。在协议适配边界用TiptapNodes构造具体类型，不在领域恢复通用attrs
  Map。
- `replace_text`
  ：blockId、text、replacement、expectedOccurrences（默认1，范围1..100）；仅在目标文本块的相邻text节点上匹配，跨marks保留未修改片段，替换文字继承匹配起点的marks，不跨hardBreak/内部链接/子块；数量不符拒绝，不能静默全篇替换。
- `move_blocks`：blockIds（按给定顺序）、parentBlockId、beforeBlockId；保留子树身份，拒绝重叠选区、环、自锚点和不存在/不同父的锚点。
- `delete_blocks`：blockIds；删除整棵子树，拒绝重叠或重复选择，不能删除doc根。

输入未知字段/错误类型拒绝。编辑内核使用不可变类型化节点与独立临时树，允许批次中间短暂缺失必需子节点，但身份、定位与环必须始终明确；最终一次重建具体节点并执行完整结构/预算校验。失败不修改原树。不提供任意代码执行、draw.io内部编辑或自动并发合并。

## 预览、提交与重试

预览不写库、历史、回执或资源，不访问对象字节或网络；读取归属资源元数据检查与保存一致。返回documentId、baseRevision、operationId、digest、resultHash、changedBlockIds（最多200）、changedBlockCount、truncated、warnings和候选title。摘要包含规范化请求和候选正文，固定时间与响应序列化不影响摘要。CLI可用精确块读取查看详情，不把摘要冒充完整diff。

`POST /api/v1/documents/{id}/edits/commit` 接受 `{plan,digest}`
。必须携带匹配候选的digest；该无状态校验和不证明曾调用预览接口，CLI流程负责先预览再提交；服务端重算并比较，防止计划被预览后替换。digest不是授权凭据，提交仍检查当前归属、修订、资源与结构。

提交在账号锁与短事务内，先校验活动文档归属，再按owner+document+operationId查持久回执；相同请求和digest重放原结果（replayed=
true），即使文档已有新修订；异输入同键409
operation_conflict。无回执时检查CAS、重算候选/digest，通过DocumentService.save写正文/投影/历史，最后写回执。同一事务全部成功或全部回滚。幂等成功回执只保存摘要/结果修订及有界变化范围，不再复制整篇正文。

成功结果包含documentId、operationId、baseRevision、revision、resultHash、changedBlockIds/count/truncated、replayed。预览不预留操作号；失败不消耗操作号。回执长期保留，作用域和容量写入文档。响应丢失重试同一个prepared文件；冲突必须重新读取并产生新operationId，不能自动重基。

## 错误和安全

沿用ApiResponse
code/desc/data与真实HTTP状态。输入/定位/最终结构不合法400；旧修订409；预览不匹配409；其他归属及已回收文档404；未知视图或无效cursor400。不把动态请求值或资源信息塞进日志。可增加知识特有invalid_edit、preview_mismatch稳定码，但不新增通用异常层。

媒体编辑复用set_attributes/replace_block与已有私有上传API。CLI媒体prepare读取当前块和真实资源元数据，构造图片/附件/HTML/diagram引用补丁，保留未修改展示属性；diagram源/预览一起替换。上传和预览不等于提交，旧字节及历史引用保留，不自动清理孤立上传。

## SDK、CLI与验证

SDK提供content.read、content.block、edits.preview、edits.commit。CLI提供docs read、blocks get、changes
prepare/preview/commit、schema edits、media
prepare；prepared文件包含协议版本、服务器origin、documentId、plan、digest及有界preview，禁止在其他origin发送。不自动提交，不自动重试生成新操作号；commit网络错误明确标识结果未知，可用原文件重试。使用现有java-v1认证，生成类型来自OpenAPI，不回退旧API。

测试按功能组织，默认Mock外部存储/身份/模块API。覆盖结构/marks/重复文本/布局/媒体/大小/游标绑定/preview无副作用/重放及冲突。真实Testcontainers和JAR覆盖持久化并发重放、失败回滚、HTTP归属、资源历史及CLI实际prepared链路。与现有Web整篇保存协作仍通过CAS，服务端不覆盖其本地草稿。

## 实施补充约束

整份JSON沿用全局8MiB硬上限；计划累计携带节点最多50000、文字最多1048576
UTF16单元，临时树每次操作检查峰值节点/文字/深度。replace_text拒绝空搜索，按从左到右非重叠匹配，空替换移除空文字节点。replace_block节点自身blockId必须等于目标。changedBlockIds对比最终块子树、直接父身份及子序，包含删除后代与受影响父块；最多返回200身份，count报告完整差异。游标续读可只提供cursor；令牌携带参数，显式查询参数必须一致。Markdown子树对不能直接组成doc的结构块返回400，可改用text/outline或精确node。

独立设计复核已完成，上述峰值预算、游标默认、无状态摘要语义和prepared账号绑定均纳入实现。

# 对外内容操作

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[文档导航](../README.md) · [正文规则](rich-content.md) · [公开契约](../contracts.md)

知识模块为CLI、自动化和未来Agent提供同一套原生内容API。调用者必须通过现有opaque
Bearer认证；服务端从会话取得账号。接口不兼容旧compile/changes协议，不执行任意脚本，不实现Agent运行时。

## 读取

| 入口                                          | 行为                                                      |
|-----------------------------------------------|-----------------------------------------------------------|
| `GET /api/v1/documents/{id}/content`          | 有界text、markdown或outline；可选blockId限定子树          |
| `GET /api/v1/documents/{id}/blocks/{blockId}` | 精确原生node、直接parentBlockId、文档revision；不截断JSON |
| `GET /api/v1/documents/{id}`                  | 沿用整篇无损读取                                          |

有界读取的limit默认12000，范围256–64000 UTF-16单元；返回
`documentId,revision,schemaVersion,view,blockId,text,nextCursor,warnings`
。blockId与nextCursor无值时显式null；空正文为字符串而非null。outline包含块ID、类型及每块最多96单元文字摘要，不能替代完整JSON或完整diff。Markdown通过正式CommonMark适配并返回损失告警；不能直接组成doc的listItem、表格行/单元格等结构子树在Markdown视图返回400，可使用text、outline或精确块读取。

续读只传cursor即可，令牌绑定文档、修订、视图、子树和limit；显式传入的参数必须与令牌一致。令牌最长2731字符，严格Base64URL/UTF8/JSON，偏移不得越界或落在surrogate
pair中间。文档变化返回409 revision_conflict，错误绑定或非法参数400。每次先检查当前归属与活动状态，其他账号或回收页面404；令牌不是授权凭据。

## 编辑计划

`POST /api/v1/documents/{id}/edits/preview`接受：

```json
{
  "operationId": "11111111-1111-4111-8111-111111111111",
  "baseRevision": 7,
  "operations": [
    {"type": "replace_text", "blockId": "paragraph-1", "text": "旧文字", "replacement": "新文字"},
    {"type": "set_attributes", "blockId": "image-1", "attributes": {"widthPercent": 75}}
  ]
}
```

可选title只改标题，缺省/null保留原标题；空字符串表示清空标题。最多100项，只有提供title时operations才可为空。所有JSON未知字段和错误标量拒绝。整份请求最多8MiB，计划累计携带原生节点最多50000、文字最多1048576
UTF-16单元；临时树每次检查节点、深度和文字峰值。最终结果继续完整执行原生正文约束。

| type             | 字段与身份规则                                                                                                                                         |
|------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------|
| `insert_blocks`  | parentBlockId（null为根）、beforeBlockId（null为末尾）；nodes与markdown恰有一项。原生节点需自带合法ID；Markdown生成ID由operationId、操作序号和树序确定 |
| `replace_block`  | blockId、node；node自身ID必须等于目标，其他未修改属性由调用方明确保留                                                                                  |
| `set_content`    | blockId、content；保留节点类型、身份与属性，只替换子内容                                                                                               |
| `set_attributes` | blockId、attributes；合并原生属性，禁止修改blockId；未知字段与非法值拒绝，null遵循节点规则                                                             |
| `replace_text`   | blockId、非空text、replacement（可空）、expectedOccurrences（缺省1，1–100）；从左到右非重叠匹配，次数不符拒绝                                          |
| `move_blocks`    | blockIds、parentBlockId、beforeBlockId；按指定顺序移动完整子树，禁止重叠/重复选区、环和自身锚点                                                        |
| `delete_blocks`  | blockIds；删除完整子树，禁止重叠、重复和doc根                                                                                                          |

文字替换只匹配同一文本块的相邻text节点，可跨marks；不会跨hardBreak、internalLink或后代块。未改片段保留格式，替换文字继承匹配起点的marks；空替换会去掉空text节点。结构操作作用于独立临时树，可在批次中间短暂缺失必需子项，最终重建时仍必须合法；失败不修改原文。

## 预览与事务提交

预览返回
`documentId,baseRevision,operationId,digest,resultHash,title,changedBlockIds,changedBlockCount,truncated,warnings`
，不写文档、历史、回执或资源。按可信账号只读检查资源元数据，不读取对象字节或远程URL。Markdown插入的转换告警需要调用方核对。

changedBlockIds最多200个，完整数量由changedBlockCount提供，截断时truncated=
true。比较原生块子树、直接父身份和子序，包含受影响父块及已删除身份；这是范围摘要，不是完整diff。精确内容仍以原生块或整篇JSON为准。

提交到`POST /api/v1/documents/{id}/edits/commit`，body为`{plan,digest}`
：plan原样使用预览时的完整合法计划，digest使用该次预览返回的64位小写十六进制摘要；只有标题变更时空operations才合法。digest是SHA-256一致性校验和，不是授权、审批或服务端曾调用预览的证明。摘要绑定账号、文档、修订、规范化计划和最终标题/正文；不含时间。计划或候选不一致409
preview_mismatch；提交仍检查当前修订、结构和资源。每个首次成功提交通过既有DocumentService.save推进一个修订，投影/历史与回执同事务。

V20增加`knowledge_content_edits`
：owner+document+operationId唯一，保存请求摘要、digest及有界结果，不额外复制正文。提交先按既有账号锁协调生命周期，再检查活动归属和回执。同键同计划同digest重放原结果，replayed=
true，不重复增加修订；同键异输入409
operation_conflict。重放结果可以早于当前修订，调用者不能把当前缓存回退。失败不消耗操作号，回执写入失败会整体回滚。新计划用过期baseRevision返回409
revision_conflict，不自动合并或重基。

回执长期保留，备份须计入这张表。文档回收后不允许靠旧回执绕过活动状态。跨文档操作、回执自动过期、细粒度并发合并、draw.io内部XML编辑不在本接口范围内。

## SDK与CLI

客户端SDK入口`@dontskb/sdk`提供`content.read/block`与`edits.preview/commit`，类型来自生成OpenAPI。CLI当前用法见客户端仓库
`docs/cli.md`：

```bash
dontskb docs read <id> --view outline --limit 12000
dontskb blocks get <id> --block-id paragraph-1
dontskb changes prepare <id> --base-revision 7 --file operations.json --out prepared.json
dontskb changes preview --file prepared.json
dontskb changes commit --file prepared.json
dontskb media prepare <id> --block-id image-1 --asset-id <new-id> --out media.json
dontskb schema edits
```

prepared原子写入并设0600权限，含独立协议版本、规范化服务器origin、账号、文档、完整计划、服务端候选摘要及本地校验和。发送前重新检查shape、内容一致性、origin与当前账号；不把本地校验和当安全签名。commit不重新预览或自动重基，所以丢失成功响应时仍可用同文件重放。发出后的网络、超时、取消、5xx或无效成功响应标记outcome_unknown，退出7并保留原文件；本地校验失败不误报“可能已写入”。

媒体prepare读取同一个块快照的revision及真实资源元数据，形成set_attributes计划，保留展示属性。图片、文件、HTML引用分别校验用途，diagram源和预览成对替换；不上传后自动提交，不删除历史字节或孤立资源。

## 验证

[编辑内核测试](../../knowledge/src/test/java/com/donts/backend/knowledge/contentedit/EditableContentTest.java)、[完整用例](../../knowledge/src/test/java/com/donts/backend/knowledge/contentedit/ContentEditFlowTest.java)
与[读取测试](../../knowledge/src/test/java/com/donts/backend/knowledge/contentread/ContentReadFlowTest.java)
按功能组织，外部存储/身份采用Mockito；原生结构、Markdown、marks、摘要和游标执行真实规则。

[ContentOperationsIT](../../backend-app/src/test/java/com/donts/backend/integration/ContentOperationsIT.java)
使用专用Testcontainers
PG/Redis/S3及真实JAR/HTTP，验证并发重放、回执故障回滚、严格输入、跨归属资源和Unicode快照游标。真实客户端验收包含构建后CLI的prepared提交/重放与媒体替换，不通过旧API或Mock业务响应。

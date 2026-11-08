# 正文节点对象模型验收记录

日期：2026-11-07。未提交、推送或部署。

后续统一构建：[封装检查](2026-11-07-encapsulation-audit.md)
已在节点枚举与原生正文清理都完成后，从当前源码通过319项快速测试和30项选定真实集成；下文各阶段数据保留其原有范围，不累加为新的全量验收。

## 已完成的节点变更

- 28种原生节点采用具体不可变对象和类型化属性，按text/list/table/layout/media分包，无通用Map节点兜底。
- 节点自身负责属性与直接子结构、局部文本投影及资源声明；EditorContent负责全篇预算、身份和祖先约束。
- 用户追加要求后，EditorNode.type()
  统一返回EditorNodeType，全部28常量具有稳定code与中文desc。JSON只输出getCode，领域与适配器内部使用枚举比较；String协议工厂严格解析code，枚举重建不重复解析字符串。
- JSON适配仍使用统一不可变JsonUtils；领域无Jackson/IO，Node serializer不输出Java枚举名称或属性包装。
- 新鲜独立评审发现的缺省标题发布、纵向合并覆盖空行已修正；Java直接构造也拒绝可变Number破坏分栏比例。

## 实际执行及阶段

| 执行                                                                                                           | 实际结果                                                                                                                                                        |
|----------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 旧编译实现执行ContentNodeObjectsTest                                                                           | 两项RED：实际通用EditorNode、错误子结构未被独立节点拒绝。`/tmp/donts-node-objects-red-tests.log`                                                                |
| `./mvnw -B -ntp spotless:apply verify -Pintegration`                                                           | 对象重构第一轮322项快速、61项真实IT全通过，含正式镜像启动。`/tmp/donts-node-objects-integration.log`                                                            |
| 评审缺陷JUnit回归                                                                                              | 标题缺省发布与全行覆盖空row两项RED。`/tmp/donts-node-review-red.log`                                                                                            |
| `./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=NativeEditorIT,PublishingIT,WorkspaceExchangeIT` | 语义修复后324项快速及7项实际IT全通过，含空行JSONB/历史往返及默认一级标题公开发布。`/tmp/donts-node-objects-final.log`                                           |
| 现有客户端真实验收                                                                                             | 24组通过，新增实际工作区和公开Astro reader中的缺省标题/完整合并格。`.local/client-tests/ed6123f7012c/browser-report.json`                                       |
| 直接构造不可变性JUnit                                                                                          | AtomicInteger比例先RED，保护后GREEN；`/tmp/donts-node-immutable-red.log`与`/tmp/donts-node-immutable-green.log`                                                 |
| 节点枚举JUnit                                                                                                  | type仍为String的断言先RED，改为EditorNodeType并校验code/desc/JSON往返后GREEN。`/tmp/donts-node-type-enum-red.log`与`/tmp/donts-node-type-enum-green.log`        |
| 并行native-only清理后的整仓快速回归                                                                            | 实际日志`/tmp/donts-remove-legacy-tests.log`，310项通过，包含枚举节点与严格JSON回归。此命令由并行聊天执行，本聊天直接核对日志及当前实现，没有冒充自己重新执行。 |

上述61项真实IT、后续7项重跑及24组浏览器均发生在最后枚举追加和并行删除原型格式之前，不能把这些结果称为当前native-only版本的全栈重跑。枚举本身的对象类型与JSON编码已通过当前定点JUnit及整仓快速回归。

## 并行变更归属

用户在另一个聊天“评估后端迁移到 Java (2)”明确要求删除原型正文。它正在把DocumentContent收敛为`(schemaVersion,editor)`
，删除root/ContentNode/LegacyContent并更新数据库和契约；此需求已覆盖本计划最初“隔离保留原型”的选择。本聊天保留这些变更，不恢复旧分支，也不在共享target并发构建。当前native-only整体真实验收以[删除原型计划](../plans/2026-11-07-remove-legacy-content.md)
及其最终报告为准。

## 范围

本记录证明节点OO与枚举改造的实现和所列阶段结果，不证明生产部署、真机输入或原生安装包发布。协议版本4和实际Tiptap节点编码不因Java枚举变化而改变。

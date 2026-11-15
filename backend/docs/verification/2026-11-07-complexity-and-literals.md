# 复杂方法与重复字面量治理记录

[文档导航](../README.md) · [实施计划](../plans/2026-11-07-complexity-and-literals.md)

## 检查口径

生产源码使用固定Checkstyle13.5.0、Maven插件3.6.0，默认绑定`validate`。圈复杂度上限20，`tokens`排除`LITERAL_CASE`
，保留内部条件、循环、三元和短路表达式。没有启用会忽略整个switch内部控制点的`switchBlockAsSingleDecisionPoint`
选项。同文件字符串最多出现两次，忽略注解与空白/纯标点/转义分隔符，测试夹具不启用此规则。没有文件豁免或遗留基线白名单。

规则与理由见[编码规范](../coding-conventions.md)
和[配置](../../config/checkstyle.xml)。[官方圈复杂度说明](https://checkstyle.org/checks/metrics/cyclomaticcomplexity.html)、[重复字符串说明](https://checkstyle.org/checks/coding/multiplestringliterals.html)
仅作为工具语义依据，不代替项目的职责评审。

首次Checkstyle扫描记录18项复杂度超限、68项重复字符串告警（包括后来明确作为分隔符例外的换行）。日志
`/tmp/donts-checkstyle-before.log`
保留原始结果。首次配置用了switch整体计分选项，独立复核发现其漏掉内部条件后已改为明确的tokens列表，并增加嵌套分支反例；首次数据不冒充最终配置的同口径全量对比。此前临时JavaParser库存工具按每个case计数，也不能与最终门禁混用。

## 实际重构

下表保留初次盘点与职责变化；涉及switch的方法初次数字只作为历史盘点，最终以修正规则的整仓扫描为准。另以最终配置重新计量，当前全工程最高20；原Markdown源码留存件最高54，拆分后的Import最高13、Export最高17，为同口径对比。最终计量日志
`/tmp/donts-quality-metrics-final.log`中的max=0仅用于导出全部分数，不是项目门禁配置。

| 原职责                              | 初次盘点        | 新组织                                                                                                    |
|-------------------------------------|-----------------|-----------------------------------------------------------------------------------------------------------|
| Markdown blocks                     | 54              | 最终口径导入入口5，完整资源/列表/表格/代码各自处理；双向适配分为Adapter、Import和Export，最高17           |
| Markdown inlines                    | 29              | 最终口径内联入口8，样式继承、安全链接和文本合并保留完整职责                                               |
| ImportPlanner.plan / nativeManifest | 40 / 48         | application.planning按输入收集、普通文件、原生清单、正文重映射分包内组织；入口2，普通文件规划7，原生规划4 |
| BlogRenderer.nativeNode             | 26              | 类型分派4，文字、内部链接、普通块、表格、任务、代码、资源和布局按完整职责处理，最高10                     |
| KnowledgeImportService.create       | 37              | 编排7，批次预检15；导航规划、附件恢复、标签关联保持原事务与查询顺序                                       |
| PublicWebTarget.parse / isPublic    | 35 / 45         | 解析13，地址分类19；协议/端口、字面IP、IPv4保留段分离，原SSRF策略不变                                     |
| BackupArchive.verify                | 27              | 入口4；清单读取、形状校验、全部文件摘要分别4/19/5，恢复仍先完整验证再访问S3                               |
| 搜索、表格、JSON和附件              | 原相关方法21–27 | 查询范围归一化、表格列宽、单节点解码和附件批量归属按真实职责组织；保留全文预算与事务边界                  |

重复定义归属如下：

- 原生正文属性键归`knowledge.api.content.TiptapAttributes`；领域继续使用类型化属性，不反向依赖协议Map。
- 预览错误采用`PreviewError(code, desc)`，搜索范围采用内部枚举；JSON和持久化编码保持原值。
- HTTP标准头使用Spring `HttpHeaders`。博客告警、快照类型、发布状态、媒体用途分别归对应责任类型；HTML属性与正文属性即使同名也不盲目共用。
- 元信息解析器的HTML与JSON-LD字段分别命名，归档文件名与归档错误只在归档类维护。不创建万能Constants或CommonUtils。

## 验证

已执行：

- 私有目录从当前全工程生产源码编译，运行本轮原有功能组（排除架构测试与另一个聊天新增的功能组）：313/313通过，0跳过；日志
  `/tmp/donts-complexity-functional.log`。这不是正式Maven验证的替代品。
- Markdown同一功能组重构前后均22/22；原实现与新实现对24份Markdown样本和完整原生fixture的差分一致；日志
  `/tmp/donts-markdown-differential.log`。
- 临时反例证明复杂度22与同字符串3次均被门禁拒绝，转义换行分隔符被允许；日志`/tmp/donts-quality-negative.log`。
- 修正规则后，单个case内部21个if实际被计为复杂度22并拒绝，防止隐藏分支；日志`/tmp/donts-quality-switch-negative.log`。
- 不使用Maven/Checkstyle缓存，对当前357个生产Java文件直接重新解析检查，0项告警、退出码0；日志
  `/tmp/donts-checkstyle-clean-scan.log`。包含同期新增并已按相同规则整理的正文读取/编辑代码。
- 修正switch计分规则后，再对全部357个文件重新解析，仍为0告警；日志`/tmp/donts-checkstyle-inner-branches.log`
  。最终门禁结果采用本项，不采用先前会漏算switch内部的配置。
- 相关文档链接与空白检查通过。

共享工作区稳定后实际执行：

| 命令                                                                                                                                                                                                                 | 结果                                                                                              |
|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------|
| `./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=BackendHttpIT,NativeEditorIT,PublishingIT,WorkspaceExchangeIT,DocumentMediaIT,CaptureWorkflowIT,CaptureUrlPreviewIT,KnowledgeWorkflowIT,MaintenanceIT` | BUILD SUCCESS；58组345项快速测试、9组36项真实集成，失败/错误/跳过均0；2026-11-07 13:18:44 +08结束 |
| `./mvnw -B -ntp validate`                                                                                                                                                                                            | 最终修正的switch计数规则通过全部模块的质量/格式门禁；13:19:35 +08结束                             |
| `python3 scripts/check_docs.py`                                                                                                                                                                                      | 68份Markdown，0个失效本地链接                                                                     |
| 两仓 `git diff --check`                                                                                                                                                                                              | 通过                                                                                              |

正式日志：`/tmp/donts-complexity-verify-final.log`、`/tmp/donts-quality-validate-final.log`
。正式verify的运行过程中仅修正了静态检查配置，未修改已编译的生产逻辑；最终配置另外完成了鲜扫和Maven
validate。不要把初次带旧配置的质量结果冒充最终计量。

真实验收使用本轮专用PostgreSQL/Redis/SeaweedFS与本次JAR，覆盖原生正文/历史/媒体、发布与撤回、离线交换/原子回滚、收集整理、网页预览/SSRF边界、HTTP及联合备份恢复。本轮没有重跑全部集成、正式镜像构建、浏览器脚本或原生安装包。

另一个聊天同期新增正文读取/编辑用例，已获用户授权同步规则与错开共享构建；新增快测纳入本轮345项，其新ContentEditingIT不在本轮36项范围。共享构建已释放，未覆盖或豁免该聊天的进行中代码。

本轮未提交、推送或部署。

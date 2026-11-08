# Sonar整改与验证

[文档导航](../README.md)

日期：2026-11-07。范围为当前Java后端工作区，基线提交为`bfcb78f`；此前未提交的虚拟线程实现、规范和诊断日志调整保留。本轮不提交、不推送、不部署。

## 扫描来源与处理

实际读取IDEA SonarQube for IDE的全项目报告：初始68个文件170条；15:10重扫20个文件39条；15:
13重扫15个文件32条。最后一轮集中收尾与验证结果在下节记录，不把旧报告中失效的位置当成新扫描结果。

- 修复4种含字节数组record的内容相等、hashCode与安全诊断文本，保持构造/读取的防御复制。发布媒体诊断文本不再输出私有资源绑定。新增功能回归先实际失败，再实施修复。
- 博客预览加载使用完整的私有加载职责，公开读事务、发布写事务及原先预览媒体远程读取的事务边界保持；消除事务方法自调用。slug匹配不回溯；公开链接、媒体权限和批量标签规则按完整职责整理。
- 抓取保留最多4个平台DNS线程/无排队、15秒总预算、socket真实取消、逐跳SSRF与原Host/TLS校验；按职责整理响应读取、网页解析、卡片视图及整批规划。后台认领、owner/revision/lease和最终事务未拆散。
- Markdown连续样式文本合并、列表结构首空段落、空值与损失告警保持。ZIP按整包剩余预算读取单个条目，保留路径、symlink/加密、重复项、CRC与大小核验；备份按单对象下载职责整理，不回显私有路径或原始异常。
- MyBatis重复`@Arg`已核对实际3.5.19源码与映射器解析方式。搜索入口用`SearchQuery`表达客户端查询条件，可信owner独立传入；文章保存复用已有
  `PostRow`，公开版本写入复用`PublicationSnapshot`，减少长标量参数列表，不新增无语义参数袋。
- 测试中的异常断言先构造输入，只覆盖实际目标调用。HTTP启动、Redis恢复及预览状态用Awaitility等待真实条件，进程提前退出立即失败，日志路径可定位。
- 文档链接检查器改为线性扫描，已复现15万个未闭合左括号导致CLI超时。开发配置、工作区启动/readiness/停止和JAR
  smoke按完整职责整理，凭据隔离、独占创建及进程组回收保持。

## 审阅后保留

未关闭扫描规则、提高阈值或添加抑制标记。以下建议不能直接按通用规则改写：

| 规则与数量  | 位置                                                                   | 保留原因                                                                                                                                                                                                            |
|-------------|------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| S1168，15条 | TiptapNodes属性转换                                                    | `null`表示属性整体缺失，空Map表示显式`attrs:{}`。改为空Map会改变JSON协议；真实序列化回归覆盖缺失/null/空对象。                                                                                                      |
| S6878，4条  | AssetDownload、PublicMedia、FetchedPage、WebTransport.Response的equals | record解构会调用覆写的`bytes()`并克隆整个载荷；当前同类内部字段比较保持防御复制边界且避免额外分配。已用Java25探针核对。附件预算20MiB，抓取预算2MiB，直接构造对象本身不新增大小校验。                                |
| S5961，5条  | 设备授权、正文媒体、备份恢复、发布、富文本IT                           | 断言覆盖完整功能场景中的权限、数据与失败边界；按断言数量拆散会增加测试数量与重复环境准备，不删除有效断言。                                                                                                          |
| S2925，2条  | WebMetadataFlowTest慢速服务器                                          | 350ms响应头延迟与10ms分段发送是故障输入，验证headers+body共享500ms绝对deadline；没有用sleep判断被测功能是否就绪。                                                                                                   |
| S1075，1条  | BlogSyndication                                                        | 固定sitemap XML namespace是协议标识，不是网络调用地址，不应外置为可变配置。                                                                                                                                         |
| S5693，2条  | multipart大小                                                          | 20MiB单文件是明确附件契约，22MiB请求为边界和头部留开销。应用继续检查声明与实际读取大小、仅一个file part、可信身份与资源归属；配置保持有限上限，不能按扫描器8MiB建议缩小产品契约。此审阅不等于大并发上传的容量基准。 |

## 本次实际验证

完整全量、最后收尾的定向重跑及客户端联调分别记录，不能相互替代。

- `./mvnw -B -ntp spotless:apply verify -Pintegration`：15:18完成，七业务模块及父工程BUILD
  SUCCESS，368个快速测试、18组70个真实集成场景，失败/错误/跳过均为0；覆盖正式Docker镜像、备份恢复、SQL事务与HTTP业务链路。完整IT摘要保存在本轮忽略的工作目录。
- 收尾长参数调整后，首次全快速重跑在`ModuleTopologyTest`失败：并行工作已把根POM加入`agent`
  ，测试仍断言原七模块。本轮未回滚Agent模块或修改其拓扑断言，不以该次失败冒充通过；此后只对本轮受影响功能定向重跑并重新打包。
- Python脚本：`python3 -m unittest discover -s scripts/tests`，28个测试通过；`python3 scripts/check_docs.py`
  核对78篇Markdown，0坏链。最终文档增加后的篇数以最后输出为准。
- 独立静态复核未发现本轮可确认P0/P1/P2问题；新增查询对象与MyBatis嵌套参数路径已补审。复核不替代真实执行。

- 收尾定向构建：
  `./mvnw -B -ntp -pl backend-app -am spotless:apply verify -Pintegration -Dtest=GlobalSearchFlowTest,AssetFlowTest,PublishingFlowTest,WebMetadataFlowTest,ContentNodeObjectsTest,NativeMarkdownFlowTest,MarkdownCodecFlowTest,OpenApiContractTest,ResponseContractTest,ProtocolErrorsTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=PublishingIT,PublishingTagsIT,KnowledgeWorkflowIT`
  ，15:21 BUILD SUCCESS；本轮72个功能测试及3组7个真实IT通过，无失败/错误/跳过。包含新查询对象的公开HTTP搜索、文章/站点写入和发布标签。
- `python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb`
  ：真实Java/PostgreSQL/Redis/S3及浏览器/CLI/扩展26项联调通过，凭据安全报告保存在忽略目录
  `.local/client-tests/77f33a81e8b7/browser-report.json`，不提交运行日志和临时凭据。
- `git diff --check`通过。并行Agent随后接入app依赖后，完整格式复查在其新建`Harness204Test`
  发现尚未格式化内容；本轮不替另一项任务改写该文件，按明确模块列表复查本轮范围。未改动扫描规则、未暂存/提交/推送。

## 最终复扫状态

用户于15:
30完成最终全项目扫描，已读取IDEA新报告：20个文件44条。其中非Agent为29条，全部对应上表已逐项核实的保留项；搜索入口和PublishingMapper最后3条S107已不再出现。未关闭规则、添加抑制或把失效位置标记当作重扫结果。

新增15条来自同时开发的Agent模块。用户随后明确“Agent模块先不管”，因此将其排除本轮整改；已撤回刚尝试的7个Agent文件中的Sonar语义调整，保留并行开发原有内容与新注解。此后不修改、不测试或宣称验收Agent模块。该模块的开发状态与告警交由其独立工作处理。

本轮非Agent整改已完成；29条保留项不代表扫描归零。验证分别以本次全量、收尾定向和客户端结果为准，不将并行Agent加入后的工作区整体宣称全绿。

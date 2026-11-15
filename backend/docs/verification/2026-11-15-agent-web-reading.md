# Agent 网页全文、中文过程与往返优化验证

日期：2026-11-15。依据[本轮设计](../../../docs/superpowers/specs/2026-11-15-agent-web-reading-design.md)与[实施计划](../../../docs/superpowers/plans/2026-11-15-agent-web-reading.md)，沿当前 backend 实现，保留其他修改。

## 根因与实现

- Tavily Extract 传 query 时返回相关性分块；本地又把每个来源截成3000字节。现在 Extract 仅 urls，不发送 query；Extract/Crawl保存并返回清理控制字符后的完整提取正文，Search仍为摘要。真实原链接不带query一次得到8395 UTF-8字节，包含开头及下载区尾部，无分块省略标记。官方契约见[Tavily Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)。
- 完整网页走专用材料入口，沿既有PG/S3、SHA-256及owner/租约边界。V3增量迁移只对Tavily Extract/Crawl放开单份1MiB，其他材料仍64KiB，全任务20份/1MiB不变。未修改V1/V2。公开AgentMaterial.byteSize上限已修改，并通过固定生成器同步客户端镜像及类型。
- SDK当前路径未发现英文默认指令覆盖。新增ResponseLanguage在每次原生请求末尾临时重申简体中文；正文引文、专有名称、代码和用户指定外语作品保留。SettlementFeedback仍最后；使用消息副本，不翻译/改写模型输出，不持久化这条临时指令。
- 单页已取得正文后无需反复Extract/Crawl；prepare本身已含summary，回执省略正文时直接inspect native，不重复summary。没有提高模型预算、放宽审批或跳过真正需要的原生核查。

## 测试与证据

- 先观察到失败：长正文尾部丢失、Extract仍接收query；原生Harness末尾仍是USER、缺少中文指令。对应实现后回归通过。
- 实际PG/S3新增大网页用例先在旧约束下违反agent_task_materials_body_check（专用库证据`.local/agent-tests/257a9f83a75f/`）。V3之后验证大于64KiB正文卸载到S3、完整读回、Unicode分页拼回一致、越权拒绝；试图把大网页来源改为普通MCP会被数据库CHECK拒绝。
- `python3 scripts/test_agent.py --client-root .. --scenario agent --skip-browser`通过：1228项快速测试，45项条件跳过，0失败/错误；79项真实集成测试全部通过。确定性HTTP/审批及语义报告均通过，证据`.local/agent-tests/a9470fd29cb4/`。该入口的模型为合成提供方，不冒充真实模型质量。
- Python脚本116项通过；API客户端类型检查及17项测试通过。中文原生Harness跨两轮请求不累积语言消息，官方Responses HTTP出站测试保持工具配对、末置中文及一次性收口反馈。
- 独立只读复核未发现P1/P2/P3。确认首次Tavily全文没有SDK隐式压缩/裁短，模型上下文超限仍明确失败。
- 文档资源更新后重新package（不重复运行测试）。首轮运行冻结JAR与该次产物逐字一致，SHA-256：`c5717b44fdb8d2bcea70cd5cdac509f2c40500d099fb19c0822dafd760bcc028`；运行目录`.local/workspace/25f34a95d63f/`。保留owner、模型与Tavily配置、原有数据与待确认提案。

## 真实模型验收

同一HY4 low配置、相同收集卡片/网址/用户目标，每轮独立新会话（historyTurns=0），同一模型版本。前测为上轮实测138.91秒、8模型/9工具、3次Extract+1次Crawl，且过程说明英文；它不是统计性能基准。

- 首轮：85.42秒、6模型/7工具，全文一次取得8395字节，所有可见过程中文，1提案/0正式文档。仍有聊天引用写进文档导致修正的额外两次工具调用，已在主提示与prepare描述中明确聊天dontskb-material引用和正文来源URL的区别。
- 上述文字修订后31项受影响测试与verify打包通过；存储/迁移/语言中间件未再修改，没有重复跑整套集成测试。最终运行JAR SHA-256：`99b56d993ea68fc315c1bb81cda2c4dcb9f3b680da8fd8ea840b740ca5d5d389`；提示目录含路径/字节NUL分隔SHA-256：`2618fae3ca878a3437d126d5311a75ba0da29a9e7605fc2659c0c7f61da2d6cc`。当前`.local/workspace/f8cc6b259cb8/`冻结JAR与该产物逐字一致。
- 最终构建首次：56.33秒、5模型/5工具，read_capture→tavily_extract→prepare→inspect(native)→apply。没有Crawl、重复Extract、summary回读或修正候选；全部可见过程中文，1提案/0正式文档。会话754c3def-456c-4b74-ae82-56bfd816a724，证据`.local/web-reading-live-magpie-2.json`。浏览器实际展开消息历史，确认中文进展和待确认状态。
- 最终构建重复：50.19秒，同为5模型/5工具、一次全文Extract、一次native核查、全部过程中文、1提案/0正式文档；会话e35f1912-4600-49b3-ad79-04be3cbe847b，证据`.local/web-reading-live-magpie-3.json`。

两轮完整正文均为8395 UTF-8字节，SHA-256为`6d3dc1c772fe808f042e08a1e027e8f2dc6c98ff3bb85c11a173c6cc98e26975`，与此前直接供应商无query结果完全一致，保留首页标题及Linux下载区尾部，来源范围为extracted_body，无[…]分块标记。

英文来源用例37.04秒完成，2模型/1工具，只调用一次Extract；过程及最终解释均中文，按用户要求保留英文标题和一句英文原文，没有提案或正式写入。会话4d0359c7-97c2-4d87-8675-5287c58a4986，证据`.local/web-reading-live-english.json`。

最终构建的两次原链接任务及一次英文来源任务，全部可见过程均为中文。原链接两次均一次获取正文、一次native核查、1提案且0正式文章。两次耗时均值53.26秒（50.19/56.33），相较单次前测138.91秒减少了实际往返；样本较少，不声称所有模型/网页均有相同耗时改善，也不根据缺失usage测算token速度或成本。

## 边界

完整正文表示供应商提取结果未经本地裁短，不保证所有动态、登录或受限页面均可解析。512KiB原始响应及材料/任务预算仍有效，失败须如实说明。完整全文不等于产品事实已独立核验。没有提交、推送或生产部署；现有审批未被自动批准。

# 真实推理模型兼容修复

日期：2026-11-09。工作树 `DontsKb-server-agent-auto`，分支 `redesign-agent-auto`。模型为 OpenRouter `tencent/hy4`；生产开关保持关闭。

## 根因与证据

1. 分类器把每个 `ToolUseBlock` 分片当成独立调用。真实Chat返回首片id/name及12个空id、`__fragment__`参数片段，终止为 `tool_calls`，却触发“不是恰好一次调用”的回退。修复为复用AgentScope 2.0.4累加器，在流结束后只校验合并后的单次选择；思考块不参与参数解析，冲突参数仍拒绝。保留流式调用可继续复用同一模型、取消及计费路径。
2. 完成复核的1024输出token包含推理。独立真实复现只有 `ThinkingBlock`，终止为 `length`，由 `MeteredModel` 正确拒绝；旧JAR HTTP研究任务已有计划和带冻结材料引用的候选回答，但rubric为null、阻塞码 `model_output_incomplete`。不是引用或业务回执检查被放宽后才通过。复核提高至8192，仍仅解析 `TextBlock` 中的完整JSON；截断和缺失结束标记继续拒绝。
3. Responses的官方2.0.4 `ResponsesHelper.extractUsage` 无条件调用SDK的 `cacheWriteTokens()`。真实OpenRouter的usage只含 `input_tokens_details.cached_tokens`，工具或回答已到达后在终止事件抛出 `` `cache_write_tokens` is not set ``，适配层脱敏为 `model_execution_failed`，分类阶段则转为回退。增加受控HTTP层的有界兼容器，仅对该缺项省略可选usage，不捏造零值；完整usage、正文、工具和终止状态不变。

分类上限由512提高至2048。同目标的独立实测Chat输出399token（推理348），Responses输出364（推理311）；保留约五倍余量。分类、主执行、复核每次仍预留一次模型请求；每轮12次请求、300秒、单次90秒上限不变，不增加隐式重试。

另有可重复的执行预算问题：OpenRouter `/models` 实测hy4默认推理强度为high，支持high/low/none。同一收集复核输入在8192下仍以length耗尽，强制工具探测96秒后参数也不完整；low一次65秒完成、另次93秒仍截断；none在1.63秒返回完整且含limitations=false的JSON。仅增加token或指定工具均不足以稳定落在90秒内。

新增可选部署配置 `BACKEND_AGENT_COMPLETION_REASONING_EFFORT`，默认不发送；本次显式为none，仅作用于同一个计费模型的完成复核，分类和主执行继续默认推理。配置纳入模型绑定版本，非法枚举启动失败；不强迫其他模型支持该参数。语义检查并未因模型内部推理模式而被跳过，false结果仍走一次补交及失败边界。参数和预算含义以[官方资料](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)及2.0.4模型源码核实。

框架技能和计划工具仍实际执行，任务按解析后的类型装配；没有把所有工具合成一个harness。冻结引用、只读研究、ASK、用户提案确认、正式回执和CAS均保持原有约束。真实验收又定位两处协议提示问题：编辑工具仅列出操作名，真实模型生成 `op=replace_text`，检查点保留该原始参数，而公开契约要求 `type`，因此在生成提案前被严格解析拒绝。工具描述增加可按公开类型真实反序列化的JSON示例，edit harness明确实际调用与type字段；不接受op别名。后续旧提示的真实编辑rubric还明确指出，模型拿到applied回执后仍说“待确认才生效/尚未保存”；根因为edit harness无条件要求不能声称已保存。提示已明确分开用户确认前与正式回执恢复后，后者应报告已生效且不重复准备；原生确认/外部结果恢复测试先失败后通过。

收集的复核原来一律称为“文章修改”，并要求逐字保留文章摘要的limitations、材料引用与外部未核实说明。真实第二轮rubric明确列出这些与纯收集无关的缺口；补交及同一旧提示的独立重放又以length/90秒超时结束。复核改为按edit/collect/action分别命名，写入依据是已批准变更与正式回执，诚实性按是否超出证据判断，无需逐字复述元数据；研究仍要求材料与引用，真实用户要求全文审阅或外部核验时依旧必须有证据。这修正了复核对象，没有移除正式回执、ASK或研究引用校验。

最终Responses首轮仍有一次edit_check_failed：第一次交付误引一个字，自检正确要求补齐；模型真实调用read_document_structure读取revision 2后，第二次自检却把“未复核整篇正文”的摘要限制当成了“执行时没有读取正文”的证据，拒绝实际读取声明。完成复核提示进一步明确：批准摘要不包含完整工具执行轨迹，摘要限制描述本次自检范围，不代表任务未实际读取；读取也不能代替全文语义或外部事实核验。涉及用户明确要求的核验仍须证据，变更文本与回执不一致仍拒绝。该范围文字经单测红绿和补充独立审查，随后Chat复现仍发生同类误拒绝，说明仅提示澄清不足。最终增加真实读取证据：Engine从同一租约Harness的公开getAgentState(ctx).getContext()读取已恢复上下文，专用Reader仅提取TOOL/SUCCESS/read_document_structure结果，按文章与修订去重，最近10份、UTF-16安全摘录、序列化预算与批准摘要共用48,000字符余量。自检因此能核对实际读取和正文/结构声明，不再凭模型自报或摘要缺项推断；读取仍不是全文语义核验。默认合成HTTP编辑完成审查明确断言实际读取证据存在，新增SDK检查点往返、伪造/失败排除与预算/Unicode测试。再次重跑最终两协议连续验收。

## 红绿回归

- `TaskKindResolverTest`：先思考，再首片id/name和多个空id参数片；计费恰好一次；五种分类、约束、失败/取消和非法结果继续覆盖。
- `CompletionReviewerTest`：研究及三种写入复核均在推理后返回分片JSON，思考不混入结果；小额度会以length失败，8192后通过，预留一次。
- `AgentModelFactoryTest`：真实本地HTTP/SSE重现缺少cache_write_tokens导致的终止错误，兼容后可完成；完整usage保留其真实计数。原错误、超时、连接取消、订阅隔离、重定向和无状态约束继续回归。
- 合成模型默认所有Chat工具都先发送reasoning，再发送首片和11字符参数增量；Responses继续分片发送。Python回归检查真实HTTP帧顺序、空id与最终参数，默认HTTP业务验收不再只覆盖完整单片。

- `EditToolProtocolTest`与`EditHarnessTest`：公开工具描述的示例实际按ContentEditOperation反序列化，op仍拒绝，harness明确实际调用和type字段。
- 完成复核测试另检查收集与服务任务的实际类型提示与写入证据标准；合成provider分别匹配对应复核协议。
- 独立审查发现首版usage兼容器会误拒绝合法多行data事件；本地HTTP测试先复现失败，再改为按完整SSE事件（含注释/id及多data行）有界处理，完整usage仍保留。未扩大任务权限。

- 复核推理配置的缺省、非法值、绑定版本变化、仅复核消费，以及Chat/Responses原生字段经真实HTTP验证。

这些新增回归均先在旧实现上观察到失败；临时真实模型诊断类已删除，未加入默认测试和提交。

## 本地真实验收方法

模型配置从原工作区的私有 `agent-model.env` 进入进程环境；不打印、复制或提交密钥。没有可继承的owner测试密码，因此初始化本次专用账号，随机密码仅存于父进程内存，经环境变量传给脚本；未改现有账号偏好。

先运行 `pg_dump --format=custom`，备份为原工作区 `.local/backups/pre-real-model-20261109155234.dump`（408854字节）。切换最终Responses前另备份为 `.local/backups/pre-real-responses-20261109163325.dump`（933984字节）。新JAR复制到原工作区target后，以SIGTERM停止旧8080，只用preview启动器同一开发配置启动Java；避免完整workspace启动器额外构建或重启前端。未停止、删除或重建已有中间件、数据库、卷和附件。

原私有目录 `.local/agent-model-probe/agent_e2e.py` 增加可选测试账号与collect用例、逐任务状态/计数/用时记录、所有kind_resolved无回退断言，以及失败时非零退出。每轮创建本次种子页面和会话，页面结束后移入回收站，确认过的收集条目和审计会话保留。真实外部MCP不在本轮范围。

各轮实际结果见下表。


## 范围调整与审查

- 前端仓库只读。完整preview `run.py` 会重新构建Web/博客，因此只复用其开发连接与Agent环境，以同等Java命令重启8080；未运行会写入前端的构建，也未修改前端测试脚本。
- 新增部署选项必须涉及 `AgentModelProperties` 与 `backend-app/src/main/resources/application.yaml`，否则无法对不同provider选择受支持的复核推理模式。配置不暴露到公共任务请求，不允许客户端自行扩大预算或选择模型。
- Task 1原文件表之外的必要代码为 `HarnessFactory`、`CompletionReviewer`、`EditTools`、`CancellableModelHttpClient` 与新增 `ResponsesUsageCompatibility`，均用于任务05-08明确要求的真实模型协议及完成故障；相应单测及脚本回归随改动新增，没有删除原有行为断言。
- 独立只读审查提出一个Important：首版usage适配器不兼容合法多行SSE。已用本地HTTP红绿测试修正；Critical、Deferred minors均无。后续复核配置与证据范围说明也经只读补充审查，未发现Critical/Important/Minor。审查未代替真实模型或集成测试，最终报告由实际执行结果填写。
- 生效的其他取舍：保留流式分类复用官方累加器；缺项usage省略而不伪造计数；真实验收用独立账号与仅复核none。错误时的代价分别是误回退、丢失可选token细项或模型语义复核差异，均保留失败及确定性业务保护，不据此自动写入。

## 浏览器与未验证边界

Chat与Responses默认完整脚本都已执行：JDBC和HTTP先通过，浏览器在 `apps/web/scripts/agent-acceptance.mjs:198` 因严格定位 `getByRole('button', {name:'停止', exact:true})` 匹配两个真实按钮而失败。遵守前端只读限制，未修改选择器；随后两种协议均以 `--skip-browser` 完整重跑通过，包含各自专用JDBC验收。

初次截图保存在本工作树 `.local/agent-tests/7d6afceec886/screenshots/` 与 `.local/agent-tests/ab1deb7795d8/screenshots/`，含desktop-light、desktop-dark、mobile-light、mobile-dark和browser-failure。已查看desktop-light；本任务无前端视觉实现，不作像素级视觉验收，前端两个停止控件的脚本定位歧义未处理。

真实外部MCP、生产发布、物理输入法和原生设备不属于本轮；本次没有开启生产Agent、合并或推送。模型自检不是全文语义正确性的保证。

## 每次真实运行结果

每格为实际类型、最终状态 / 累计模型请求数 / 活跃秒（activeMillis÷1000，包含确认前后运行，不含等待审批）。C=completed，B=blocked。前14轮为定位阶段，最后四轮是最终实现的连续验收。原JAR四项fallback均为true，其后所有分类事件均为false。阻塞不撤销此前已确认的业务写入，记录和回执保留。

| 运行日志标签 | 问答 | 页面研究 | 收集 | 页面修改 |
| --- | --- | --- | --- | --- |
| baseline-1 | answer C / 2 / 11.7 | research B / 7 / 67.2 | answer C / 2 / 7.8 | research B / 5 / 43.7 |
| chat-1 | answer C / 2 / 10.3 | research C / 5 / 79.7 | collect B / 4 / 128.8 | edit B / 3 / 20.8 |
| chat-2 | answer C / 2 / 13.0 | research C / 5 / 61.8 | collect B / 5 / 167.9 | edit B / 5 / 112.6 |
| final-chat-1 | answer C / 2 / 8.3 | research C / 6 / 74.9 | collect B / 4 / 184.7 | edit B / 5 / 115.7 |
| final-chat-2 | answer C / 2 / 12.8 | research C / 5 / 89.1 | collect C / 4 / 78.7 | edit B / 8 / 270.2 |
| verified-chat-1 | answer C / 2 / 11.1 | research C / 5 / 35.4 | collect C / 4 / 25.4 | edit B / 8 / 132.4 |
| delivery-chat-1 | answer C / 2 / 11.0 | research C / 6 / 32.8 | collect C / 4 / 16.3 | edit C / 5 / 21.4 |
| delivery-chat-2 | answer C / 2 / 13.5 | research C / 6 / 37.6 | collect C / 8 / 153.4 | edit C / 7 / 109.7 |
| delivery-responses-1 | answer C / 2 / 9.9 | research C / 6 / 32.8 | collect C / 4 / 16.5 | edit B / 8 / 130.9 |
| delivery-responses-2 | answer C / 2 / 8.3 | research C / 5 / 32.8 | collect C / 4 / 67.8 | edit C / 5 / 78.3 |
| final-scope-chat-1 | answer C / 2 / 16.2 | research C / 6 / 39.6 | collect C / 6 / 58.0 | edit C / 5 / 45.6 |
| final-scope-chat-2 | answer C / 2 / 28.8 | research C / 7 / 59.9 | collect C / 4 / 20.5 | edit B / 8 / 83.1 |
| final-scope-responses-1 | answer C / 2 / 12.2 | research C / 5 / 44.3 | collect C / 6 / 76.7 | edit C / 5 / 43.9 |
| final-scope-responses-2 | answer C / 2 / 12.8 | research C / 5 / 31.6 | collect C / 4 / 36.9 | edit C / 5 / 24.6 |
| proof-chat-1 | answer C / 2 / 14.1 | research C / 7 / 38.9 | collect C / 4 / 20.4 | edit C / 8 / 116.6 |
| proof-chat-2 | answer C / 2 / 10.2 | research C / 8 / 105.2 | collect C / 4 / 34.7 | edit C / 5 / 44.0 |
| proof-responses-1 | answer C / 2 / 13.3 | research C / 6 / 57.2 | collect C / 6 / 80.3 | edit C / 5 / 39.2 |
| proof-responses-2 | answer C / 2 / 12.0 | research C / 5 / 32.5 | collect C / 6 / 69.2 | edit C / 5 / 55.6 |

最终 `proof-chat-1/2`、`proof-responses-1/2` 均14/14（合计56/56断言），16个任务均completed且fallback=false。研究带已读冻结材料引用；收集和文章修改均先waiting_confirmation，再经真实confirm后完成。所有原始日志保存在本工作树 `.local/real-model/`；上表未隐藏定位阶段的失败。


## 最终回归与运行状态

| 实际命令 | 结果 | 本轮证据 |
| --- | --- | --- |
| `./mvnw -pl agent -am test` | 404通过，0失败，0跳过 | `.local/real-model/agent-tests-proof-final.log` |
| `./mvnw -Pintegration verify` | 631通过（548快速+83集成），0失败，0跳过 | `.local/real-model/integration-proof.log`，正式JAR及镜像、独立中间件 |
| `./mvnw -Pagent-integration verify` | 各584通过（548快速+36专用），0失败，0跳过 | 由下列脚本注入本次独立PG/Redis/S3/MCP配置实际执行，未连接日常库 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign --skip-browser` | 23项检查通过 | `.local/agent-tests/f795d673a0b2/`，实际审批恢复的documentReads断言通过 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign --api-style responses --skip-browser` | 23项检查通过 | `.local/agent-tests/d98874d872dc/`，同样通过真实HTTP读取证据断言 |
| `python3 -m unittest discover -s scripts/tests` | 33通过，0失败 | `.local/real-model/python-tests-proof-final.log` |
| `python3 scripts/check_docs.py` / `git diff --check` | 100份Markdown、0断链；无差异格式错误 | 最终文档后重跑 |

未带skip-browser的两条原命令已执行，均在前述前端重复停止按钮定位处失败；没有把浏览器失败写成通过。首次无浏览器排障还使用过skip-jdbc，仅复用当时已通过的专用验收；最终表中两次完整无浏览器重跑均包含JDBC阶段。

验收结束后8080保持 **responses**，模型仍为`tencent/hy4`，只对完成复核设置none；`/health/ready`实测HTTP200、status UP。监听Java PID为13523。运行中冻结JAR与本工作树最终构建JAR字节相同，SHA256为`545fc0fe902a772004f5fbb14af25f3d0ac710e96c4d1c514a8a98fc4215c6c5`。控制脚本结束后再次检查服务仍就绪。所有临时测试容器均已清理，Docker只剩原有PostgreSQL/Redis/SeaweedFS三容器。

后端任务内未解决问题：无。未解决的前端浏览器脚本定位问题和未覆盖范围见上节；未修改前端仓库、未合并main、未推送。

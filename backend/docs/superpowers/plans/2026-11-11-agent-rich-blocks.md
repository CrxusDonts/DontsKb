# Agent 富文本候选、纠错与审批实施计划

> 执行方式：superpowers:executing-plans，作者逐片实施、TDD，一次最终独立评审。用户已明确“直接写plan然后实现，别问我”，不再安排确认或执行方式选择；不提交、推送或部署。

**Goal:** Agent生成富文本后能接收具体错误、修正同一候选，再请求用户批准，并以正式回执完成文章写入。

**Architecture:** knowledge提供原生内容能力和校验/读取公开边界；agent持久化候选与有限修复账本。prepare工具可执行且不触发ASK，request_document_approval只绑定READY候选并走原有产品审批/知识事务。特殊渲染按后续纵向片加入，不伪装已有能力。

**Tech Stack:** Java25、Spring MVC、AgentScope2.0.4、MyBatis/PostgreSQL/Flyway、统一JsonUtils；Web沿@dontskb/ui。

**Spec:** [已授权设计](../specs/2026-11-11-agent-rich-blocks-design.md)，特别是第6、12、18节。

## Global Constraints

- 当前两仓库已有Tavily与模型适配未提交工作。保留起始diff；不覆盖.env/agent-model.env/并行模型文件，不清理他人产物。
- 生产backendCapabilities.agent和legacyAgentEnabled保持false；没有任意代码/文件执行、主动发布、独立Node业务后端。
- 正文保持schemaVersion=4、原生块身份/marks/资源/历史；数据库只加下一号迁移（当前V36已存在），测试只用显式TEST_DATABASE_URL及本轮新临时资源。
- 所有真正业务写入必须经正式提案、用户确认、digest和baseRevision校验。候选准备不能产生pending审批或正文修改。
- 同候选初次+最多2次纠错、同目标最多6次修正、重复相同输入/错误2次提前停，累计预算与fencing跨恢复保持。
- 工具错误需实际回到框架上下文，不能只打日志。权限/失租/取消与未知正式结果不得当内容错误重试。
- 公开HTTP变更时按仓库backend:generate同步镜像/类型，不手改生成内容。

## Review Focus

1. 已READY候选被另一修复或会话更新后，旧版本/digest不得再批准。
2. 模型把相同错误换candidateId/callId提交，不能重置持久修复预算。
3. 材料/校验失败回传不能吞掉权限撤销或fencing失败。
4. 冻结原生正文在确认时不得重新解释/降为纯文本，重放不得增加修订。
5. 框架ASK后发现候选过期，系统拒绝必须恢复为诊断，不能伪造用户拒绝或卡死。

## 文件与职责

- knowledge/api/draft：可定位校验结果、内容能力DTO及公开准备端口；knowledge/application/contentdraft：复用原生节点与Markdown的草稿准备。
- agent/application/content：DocumentCandidates及DTO/Store端口，限定身份、状态、版本、指纹和预算。
- agent/infrastructure/persistence/content：MyBatis候选与调用账本；backend-app V37增量迁移。
- agent/infrastructure/engine/contentedit：候选工具与既有EditTools协作；HarnessFactory、AgentToolCatalog、AgentScopeEngine与ApprovalResumption调整装配和恢复。
- agent/application/approval：原生新建payload与已验证候选转提案，正式保存仍复用原有Store/KnowledgeApi。
- tests：ContentDraftTest、DocumentCandidateTest、CandidateHarnessTest、真实PG/HTTP/SSE验收；Web工具动作/诊断展示测试。
- 后续原生语义处理器与固定渲染适配留各自纵向片，不在基础片伪造READY图形。

## Task 1：真实富文本准备和诊断

- [x] 先写ContentDraftTest：Markdown生成heading/bold/table而非字面符号；native保持28节点既有结构；错误分栏70/50返回ratios路径且正文未生成；未知属性/类型/超限拒绝。
- [x] 运行`./mvnw -q -pl knowledge -am -Dspotless.check.skip=true -Dtest=ContentDraftTest -Dsurefire.failIfNoSpecifiedTests=false test`，确认目标红。
- [x] 实现类型化KnowledgeDraftApi及元数据目录，复用现有parseMarkdown/原生节点，不创建另一套mapper或宽松schema。精确位置在协议适配边界附加，最终领域校验不省略。
- [x] 同命令变绿，运行受影响knowledge快速回归，原有正文往返基线失败单列。

## Task 2：候选与纠错账本真实持久化

- [x] 写DocumentCandidateTest：无效候选可修复成新READY版本、同call重放、异输入冲突、同错误停止、全目标预算、owner/目标隔离、旧版本拒绝、权限异常不吞。
- [x] 定向运行确认红；实现DocumentCandidates与DocumentCandidateStore，所有转移位于当前fenced事务中；校验不产生pending提案。
- [x] V37创建候选/版本/调用账本，复合归属键、唯一call、CAS版本、累计修复数量和JSONB结果；不在事务里进行远程渲染。
- [x] 专用临时PG使用显式TEST_DATABASE_URL：先缺表红，再V37迁移绿；测试并发CAS、重放和跨任务隔离。

## Task 3：真正的模型纠错→ASK→回执

- [x] 先写CandidateHarnessTest：模型第一次生成错误分栏，第二轮看到具体ToolResult后修正，inspect实际候选，再request批准；批准前零业务写入、零pending（request前）。
- [x] 框架测试红后，增加可执行prepare/inspect/能力读取，注册request ASK；保持旧非统一任务的既有审批边界。
- [x] request对匹配READY版本创建原产品不可变提案；候选系统拒绝用正式2.0.4 ConfirmResult恢复，记录可信决议，处理AllToolsDenied分流和有限循环。
- [x] 原生新建payload保存DocumentContent，审批与回执不得重新变成纯文本；旧创建行为测试不覆盖并行工作。
- [x] 定向Harness绿；运行全agent及backend契约/架构回归，公开契约差异决定是否生成客户端类型。

## Task 4：当前Web和隔离端到端

- [x] 先写工具状态/错误展示失败测试；加入候选修正/检查/请求批准的真实中文动作，不展示未装配图形能力。
- [x] 更新确定性模型验收场景，实际Java/PG/Redis/SSE运行错误→修正→预览→确认→原生富文本→回执→重放，加入旧版本/跨归属/预算断言。
- [x] 在专用验收服务中用真实浏览器检查混合正文、长内容、桌面/窄屏与浅深；认证不录trace/HAR。截图保留在本轮证据目录。
- [x] Web test/check、触碰文件Biome；服务端脚本测试/文档/范围Spotless、两仓diff --check；记录真实模型与设备未验证边界。

## 后续依赖切片（同一授权范围持续实施）

- [ ] 原生便捷语义：format_text、列表/包装、表格行列与合并保留原生子树、分栏；每类先红测试，再编译到7类正式操作，验实际预览/回执。
- [ ] Mermaid：核对固定11.17.2与Java驱动实际API/依赖，真实受控parse/render→诊断修正→审批→源码保存；缺依赖不得假成功。
- [ ] draw.io：完整XML的有界解码/安全解析，真实固定renderer→PNG→成对不可变资产→整图替换；不提供cell编辑。隔离/运行条件未具备时明确unavailable，不调用公网替代。
- [ ] HTML/媒体：真实私有源读取、完整HTML准备/隔离预览及本人资产引用；跨端恢复、旧批准失效、历史字节不覆盖。

## 最终验证与交付

- [x] 一次fresh独立最终代码评审，Important/Critical按TDD修复；Minor记录，不顺带清理。
- [x] 记录实际红绿、完整命令/输出/证据、基线失败、未完成切片；不把任何目标能力当成已实现。用户未授权提交，保留工作树和本地产物。

## Ledger

- 用户已授权设计后直接写计划、实现并自测，跳过技能默认的计划审批提问。
- 起始两仓差异与受保护文件哈希：`/tmp/dontskb-rich-content-evidence`指向本轮私有目录；任何未来恢复先核对该目录，不重做已验证任务。
- 当前branch为main，但用户指定现有工作区连续实施且已有大量未提交授权工作；不新建/迁移工作树，不暂存或提交。

## 当前实测与裁定（2026-11-12）

- 已完成Task1–4候选/纠错/批准基础片，后置处理器保持未勾选。它们没有工具注册，也没有可绕过的假READY。能力目录目前是紧凑规则清单，按族详细属性示例仍随后续处理器补齐。
- 真实PG V36缺表红→V37迁移绿；真实HTTP/SSE和浏览器使用明确合成模型，未拿合成结果冒充真实模型或外部渲染。
- 浏览器实际发现额外lazy/Suspense包裹编辑器时首个复杂原生预览销毁后重连失败；改为直接复用DocumentEditor后，同场景桌面/390px浅深、确认、回执和刷新通过。没有另建静态预览组件体系。
- 独立最终评审2项Important：不存在候选ID导致ASK崩溃、纯读取参数错误误写修复账本。均先复现红，再最小修复绿；对应CandidateEngineTest与CandidateReadTest。
- 全量Maven默认test当前仅保护文件ReasoningTextTranslator.java:28触发表达式规范测试失败；未修改并行模型。历史知识模块5项正文往返失败本轮未复现，不能沿用历史失败为本轮结果。
- 不提交、不推送；不清理本轮证据、工作树或其他本地产物。完整命令/输出与未验证边界见[本次验证报告](../../verification/2026-11-12-agent-rich-candidates.md)。

## Task 5：原生便捷语义（继续执行）

- [x] 先写SemanticOperationsTest/TableSemanticTest：跨marks精准format_text；匹配次数/原子边界；转换/包装/列表/分栏不丢ID；表格跨合并行列增删、无损合并拆分、宽度与对齐；稳定ID与未知字段诊断。先跑目标红。
- [x] KnowledgeDraftApi增加基于已读DocumentContent的operations重载；知识模块按功能处理器将语义操作编译为原7类ContentEditOperation。逐步作用同一暂存树，最终真实原生校验。DocumentCandidates读取owner当前快照与baseRevision，候选冻结同一正式计划。
- [x] 更新真实Harness/HTTP验收：格式修改、表格与组合块修改→确认→完全相同原生正文和回执；失败不产生审批。

## Task 6：受控实际renderer与作品账本

- [x] 固定Mermaid11.17.2、draw.io26.2.2（Apache2）、Playwright Java1.62.0（真实已发布包）与对应浏览器；静态依赖校验摘要/许可证，不在请求时下载。模型没有evaluate/shell工具。
- [x] 先写XML安全/解压/引用、HTML声明及renderer真实测试。Java拥有一次性容器，network=none、只读资源、无凭据、非root与Chromium sandbox；并发2/队列8、30秒实际终止回收。真实parse/render和PNG检查，明确的错误回到原工具调用。
- [x] V38作品头/调用/用量账本：先fenced持久PREPARING，外部render与uploadOnce离开事务，READY前重验fence；稳定键恢复、同call冲突/重放、取消/失租不发READY、累计10作品/50MiB。
- [x] read_block_source、prepare_document_artifact及inspect装配进AgentTool/目录；sourceMaterial输入只用本人冻结材料，native只接受同目标READY artifact引用，防止直接换资源绕过。
- [x] HTTP作品报告/源码/预览使用统一Bearer及公开schema；确认与BOUND/正式正文/历史资源/回执同事务，重放不重复写。OpenAPI变更后按backend:generate同步镜像和类型。

## Task 7：当前Web、实际验收与最终评审

- [x] 同一提案卡展示真实图形/源码差异、多页列表、HTML明确外部资源声明与手动隔离预览，不复制视觉系统。
- [x] 专用TEST_DATABASE_URL、实际renderer/S3/JAR/HTTP/SSE、真实浏览器浅深/窄屏/长内容/冲突/恢复。合成模型只用来确定性验证工具循环；实际模型验证另列。
- [x] 全相关回归、脚本/文档/生成/Biome/范围Spotless/diffcheck；一次fresh最终评审并按TDD修复Important；不得以未完成列表作为本轮交付终点。

Task5–7实际实现、一次最终评审、红绿与环境边界见[完整补齐验证](../../verification/2026-11-12-agent-rich-blocks-completion.md)。

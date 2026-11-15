# Agent 语义与作品准备补齐验证（2026-11-12）

本轮完成此前未实现的便捷语义操作，以及 Mermaid、draw.io、HTML 作品准备、源码读取、整块替换和审批展示。对应[确认设计](../superpowers/specs/2026-11-11-agent-rich-blocks-design.md)、[计划 Task5–7](../superpowers/plans/2026-11-11-agent-rich-blocks.md)与[当前能力说明](../features/agent-rich-content.md)。不是整个 Agent 系统或真实模型质量的全面验收；Web 生产开关仍关闭，没有提交、推送或部署。

## 实际可用链路

- 精确样式、标题转换、块包装/解除、列表、分栏及跨合并格表格操作，编译为现有正式七类操作；失败给出定位 issue，修正同一候选，正式确认消费冻结结果。
- 读取已保存特殊块的本人原始源码，按修订/摘要分页并冻结为任务材料。新建 Mermaid、完整多页 draw.io 或 HTML：源错误→同身份修正→READY→原生候选→一次用户审批→正式内容、历史资源、BOUND 和幂等回执。
- 三类作品整体替换保留 blockId、标题与显示属性；draw.io 的源和预览成对更新，原始多页 XML 保留。没有 draw.io 节点/连线编辑。
- Mermaid 真实解析/渲染；draw.io 使用真实 Graph/mxCodec，核对每一页 PNG。HTML 仅核实完整结构和声明，服务器不执行脚本；Web 默认暂停，用户主动操作才运行既有双层隔离预览。
- 审批中所有页和完整源码可检查；源码断网失败禁止确认，恢复网络后显式重试；刷新恢复同一审批。并发修改文章后保留冲突，不能覆盖新正文。

## 模块、存储和公开契约

知识模块 `application/contentdraft/semantic/` 承载语义编译，`KnowledgeDraftApi` 提供能力目录及准备入口。原始工具输入仍限64KiB；核实作品引用展开后按8MiB正文预算校验，正式内容规则、资源归属和CAS保持权威。

Agent 新增 `application/content/artifact/`、`infrastructure/content/source/`、`infrastructure/content/render/` 和持久化适配。`ArtifactTools` 装配三个工具：`read_block_source`、`prepare_document_artifact`、`inspect_document_artifact`；固定工具身份复用 `AgentTool` / `AgentToolCatalog`。正式审批仍经 `request_document_approval`，没有模型正式保存入口。

新增增量迁移 **V38__agent_document_artifacts.sql**，保存版本/调用/预算/提案绑定；V37是此前候选基础迁移，V36是保留的并行Tavily工作。本轮不重写既有基线。先落PREPARING再事务外渲染/上传，最终fencing发布。未知上传保留原版本、稳定上传键及保守预算，工具返回原身份与核实动作；最多两次同版本临时恢复，不用换ID重建。

公开路径不新增；`AgentProposalDetail.artifacts` 增加私有源assetId/hash、版本、全部页、限制和诊断，`MarkdownWarning`增加列表勾选状态损失告警。已执行正式生成命令同步客户端镜像和类型，未手改生成文件。Web 复用 `@dontskb/ui`、tokens、鉴权资产客户端和原生编辑器。

实际离线镜像：`sha256:958518757068373529ecf421846e161a7f4ef8927b3cd03506aba28e8d143ccb`，构建证据 `.local/renderer-builds/c38ee40acb98/`。固定Playwright Java1.62.0、Chromium1234、Mermaid11.17.2、draw.io26.2.2；供应包与许可证、摘要在`agent-renderer/vendor/`。需显式配置`BACKEND_AGENT_ARTIFACT_RENDERER_IMAGE`，没有自动pull或安装。非root、断网、只读、无凭据/宿主挂载，sandbox开启；仅SYS_CHROOT，无SYS_ADMIN。并发2、总在途10、30秒硬期限；实际取消测试核实本次容器回收。

## 红→绿与一次最终评审

证据根目录：`.local/rich-blocks-completion-20261112/`。早期实现的红绿日志和裁定保存在同计划ledger，本表列出主要目标及最后评审修复。

| 目标 | 红证据 | 绿证据 |
| --- | --- | --- |
| 便捷语义/表格/能力目录 | 新API/语义处理器缺失，精确匹配与勾选参数回归 | SemanticOperationsTest、TableSemanticTest、ContentCapabilitiesTest及真实semantic-report |
| 真实renderer/安全XML/结构HTML | 真实浏览器SDK、沙箱与图源诊断探针；压缩/XML/外部资源错误测试 | ArtifactSourceTest、ArtifactRendererTest，实际ArtifactRuntimeTest5项 |
| 私有资产关闭仍能启动 | ArtifactDependencyTest原必需Bean失败 | 可启动，准备返回明确DEPENDENCY_UNAVAILABLE |
| 未知预算、停止/环境状态 | recovery-red.log：3失败（32→0、停止仍可修复、环境换源） | ArtifactRecoveryTest3项、expanded-source-green.log |
| 作品展开与活动链接 | expanded-red.log缺API；source-link-red.log允许活动wrapper链接 | ContentDraftTest保持原64KiB限制；核实展开可大于64KiB，链接拒绝 |
| 版本溢出/错身份 | tool-recovery-red.log：Arithmetic/Business异常逸出 | ArtifactToolRecoveryTest，鉴权异常仍传播 |
| 原生HTML模板 | 缺caption:null导致浏览器严格正文验证禁用确认 | ArtifactPreparationTest与客户端原生协议测试；保留严格解析 |
| 评审P1：模型无法恢复未知上传 | unknown-harness-red.log：实际SDK返回Error而不是含恢复身份的JSON | 实际ArtifactHarnessTest2项；原artifactId/version、同上传键、仅一份作品和一次预算 |
| 评审P2：替换覆盖前序排版 | review-artifact-red.log：widthPercent50被改回100 | ArtifactReferenceRecoveryTest：两种操作顺序均保留新显示属性和成对源 |
| 评审P2：列表提升重排 | review-composition-red.log：A/C/T/B/D | SemanticOperationsTest：A/B/C/T/D，保留身份与marks |
| 评审P2：非法引用异常 | review-artifact-red.log：缺artifactId触发NPE | 明确required/type/attrs校验；实际候选工具返回needs_correction，无审批 |

一次fresh评审由`review_rich_completion`完成：无Critical、4项Important，均按上表先红后绿；无待处理Minor。没有第二次评审替代测试。

## 实际命令和结果

```sh
# 构建固定renderer；构建时安装，运行时无下载
python3 scripts/build_agent_renderer.py

# 显式专用PG，V1–V38和真实持久适配
python3 scripts/test_rich_content.py

# 本轮最终定向测试；镜像身份来自已保存构建产物
ARTIFACT_RENDERER_IMAGE="$(cat .local/renderer-builds/c38ee40acb98/image.id)" \
./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true \
-Dtest='Artifact*Test,BlockSourceTest,SemanticOperationsTest,TableSemanticTest,ContentCapabilitiesTest,ContentDraftTest,Candidate*Test,DocumentCandidateTest,NativeCreatePayloadTest,AgentToolPolicyTest,OpenApiContractTest,ModuleTopologyTest,ArchitectureTest' \
-Dsurefire.failIfNoSpecifiedTests=false test

# 正常隔离入口：诚实保留已存在的保护文件style失败
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario artifacts

# 本地显式排除该唯一基线style测试；保留全部其他*Test及四类Agent JDBC IT
ARTIFACT_RENDERER_IMAGE="$(cat .local/renderer-builds/c38ee40acb98/image.id)" \
python3 .local/rich-blocks-completion-20261112/run_without_parallel_style.py \
--client-root /Users/donts/Desktop/DontsKb --scenario artifacts

# 同一实际JAR重新执行HTTP/SSE和浏览器，补截图；无JDBC重复
ARTIFACT_RENDERER_IMAGE="$(cat .local/renderer-builds/c38ee40acb98/image.id)" \
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario artifacts --skip-jdbc

corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
node apps/cli/scripts/generate-java-content-schema.mjs
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/cli test
corepack pnpm --filter @dontskb/cli check
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
node scripts/check-docs.mjs  # 客户端
```

- 定向104测试，0失败/错误/跳过，含实际renderer5项；`final-renderer-regression.log`、`final-focused-summary.json`。
- 真PG持久4测试，0失败/错误/跳过；`persistence-final.log`及`persistence-final-summary.txt`，只清理本次容器。
- 完整隔离回归`.local/agent-tests/5d7150309a55/`：Maven汇总722测试，0失败/错误、13项条件跳过；四类真实JDBC IT合计37项通过。条件renderer另外在定向5项中实际运行，不能把汇总中的跳过算通过。HTTP、S3、SSE和浏览器均通过；模型传输明确合成。
- 正常未排除入口`.local/agent-tests/b70e7a414cec/`确实失败：唯一`ProductionExpressionStyleTest`指向受保护的`ReasoningTextTranslator.java:28`。未修改、回退或隐藏该文件；本地helper仅给验收中的Maven追加`-Dtest=*Test,!ProductionExpressionStyleTest`，不改业务断言。**默认全量不是全绿。**
- Web196文件/1384测试通过，tsc和生产构建通过；构建有既有大chunk提示。Biome检查本轮5个文件通过；CLI schema重新生成的唯一变化是告警枚举，CLI43测试和类型检查通过。脚本34测试通过；服务端119篇/客户端284篇文档零断链（增补本报告后再次检查）；两仓`git diff --check`通过。
- 受保护的两个模型源码、模型测试及`agent-model.env`与开始时哈希一致；两个客户端生产开关仍false。无提交/推送/部署。

## 截图与未验证边界

核心全流程证据`.local/agent-tests/5d7150309a55/`；补充完整截图的最后一次真实HTTP/SSE/浏览器验收`.local/agent-tests/b64b576f38c1/`同样通过（`final-browser-evidence.log`）。后者`screenshots/`有8张：`artifact-drawio-all-pages.png`、`artifact-html-explicit-runtime.png`、桌面/390px浅深各两张、`artifact-source-offline.png`、`artifact-approval-conflict.png`。已人工打开检查真实多页图、HTML运行、桌面与移动深色截图。浏览器实际测试了HTML主动执行后脚本标记、双层opaque sandbox及暂停，不把结构检查等同于运行正确。

真实模型生成质量、真实外部MCP、真机/折叠屏硬件、原生壳、物理中文输入法/软键盘、屏幕阅读器未验收。供应包固定版本/许可证/摘要与实际沙箱测试不等于上游全源码安全审计或生产部署审计。HTML任意交互的正确性仍需要用户预览；外部图片/custom stencil/MathJax等不在固定draw.io运行包内时明确拒绝，不静默丢失。

## 实施裁定完整记录

以下按ledger顺序保留裁定，包含此前基础切片的历史边界；本轮Task5–7已补齐其当时后置项。

- Ruling: User explicitly authorized execute without asking; stay in dirty current checkout, no commits. Existing Tavily/model changes protected by before patches and hashes.

- Ruling: Playwright Java实际无1.62.1，官方Maven1.62.0已发布，选择1.62.0及配套浏览器；Web现有1.62.1不因此更改。draw.io固定26.2.2已核对Apache2，使用实际运行包而非自行绘图替代。

- Final: Ruling: reviewer未审保护的模型/Tavily改动、压缩vendor全量源码及生产部署安全，视为本轮未验证边界；供应运行包固定官方版本/许可证/摘要并实际离线执行，不宣称安全审计完成 — 错误时仍可能有上游未发现缺陷，生产开关保持关闭。

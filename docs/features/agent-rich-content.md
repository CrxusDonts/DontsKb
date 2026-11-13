# Agent 原生语义与作品准备

[Agent 运行](../agent-runtime.md) · [内容变更](content-operations.md) · [确认设计](../superpowers/specs/2026-11-11-agent-rich-blocks-design.md)

模型只能准备候选；正式文章修改继续经过不可变提案、用户确认、baseRevision、知识模块事务和正式回执。框架自然语言结束不等于保存成功。生产 Agent 开关仍关闭。

## 普通块语义

`get_document_capabilities(family)`按需返回实际节点属性、28类节点、8类marks、有效示例和语义动作。family为summary/all/text/list/table/layout/media；示例资源身份不是可直接使用的本人资源。

| 操作 | 用途与边界 |
| --- | --- |
| format_text | 精确匹配文本及次数，添加/移除指定marks，保留其他样式，不跨硬换行/内部链接，不混入code样式冲突 |
| convert_block | 段落/标题转换，保留原块身份 |
| wrap_blocks / unwrap_block | 包装连续块或解除包装；折叠标题转为段落保留，不丢弃原内容 |
| edit_list | 列表类型、编号起点、勾选、插入/删除、缩进/提升；任务列表去除勾选状态会告警 |
| edit_columns | 比例与完整内容重排；减列必须声明全部内容去向 |
| edit_table | 跨合并格的行列增删、矩形合并/拆分、表头、宽度、对齐及单元格内容；合并拼接原生子块，不把代码、列表、marks或资源降为文本 |

语义操作按数组顺序编译为既有七类`ContentEditOperation`，再由正式编译器预览并冻结。确认不重新执行模型语义。索引从0开始，单计划最多100条展开操作，失败整体不写正文。原有原生操作继续可用。

## 特殊作品工具

- `read_block_source(documentId,blockId,expectedRevision,cursor?)`：按本人实际文章/块读取Mermaid、draw.io、HTML或允许的文本附件；游标绑定修订和源摘要，返回complete/truncated与冻结sourceMaterialId。材料仍受既有任务材料数量/总字节预算约束，大源不塞入SSE。
- `prepare_document_artifact(kind,source|sourceMaterialId,artifactId?,expectedVersion?,externalResources?,title?)`：只准备作品。kind为mermaid/drawio/html，源码和本任务冻结材料恰一项。初次失败后修正原artifactId及expectedVersion，不能换身份绕过预算。
- `inspect_document_artifact(artifactId,view?,cursor?)`：summary返回保存的校验报告、全部页、源摘要与限制；source有界续读完整原源。

准备好的作品在native候选中使用`{type:"artifact",artifactId:"...",attrs:{...排版}}`。服务端移除临时引用，生成正式原生节点。整图替换使用`{type:"replace_artifact",blockId:"已读块",artifactId:"..."}`，保留原块身份、标题和显示属性；draw.io不提供cell编辑。模型不能填写新的源/预览资产身份绕过当前任务READY证明，也不能修改受保护的语言、媒体类型、字节数或HTML外部资源声明。

Mermaid做真实parse和render，再保存原始源码与实际PNG，正文仍是原生Mermaid代码块。draw.io做有界XML/压缩页解析、引用和资源检查，固定Graph/mxCodec实际导入并导出每一页PNG；完整原始XML原样保存，正文使用第一页预览，审批列出全部页。未知图形、缺字体/外部依赖或超预算不能静默替换为矩形或丢页。

HTML最多5MiB，服务端只核实完整html/body结构和声明，不执行脚本、不声称运行正确。外部资源默认关闭；显式开启必须在确认前显示。Web继续复用原生隔离HTML预览，审批时默认暂停，用户主动运行。

## 账本与恢复

V38保存作品版本、调用摘要、别名重放、累计材料预算和提案绑定。先在fenced事务落PREPARING，再在事务外校验/渲染/幂等上传，复核当前设备会话及租约后才能READY。源码和每页预览各有稳定上传操作键；上传结果未知保留原版本、稳定键及保守预留；后续环境失败也不释放可能已上传的预算。环境故障只重试原源，STOPPED不得再修正。相同调用异输入冲突，修正使用版本CAS；同错误重复或次数耗尽停止，不冒充未知正式业务结果。

正式确认把作品BOUND、文章CAS、当前/历史资源引用、操作回执和任务事件放进同一数据库事务。旧修订冲突先返回冲突，不绑定作品或改写baseRevision。已绑定作品不可原地改源；下一次整图修改准备新作品。

`AgentProposalDetail.artifacts`只包含作品身份/版本、私有源码assetId/hash、全部PNG及限制，不包含源字节或执行身份。私有字节仍走统一鉴权资产客户端，Bearer不进入URL。Web展示全部页、按需完整源码与校验记录；预览加载失败时禁止确认并允许重试。

## 固定离线运行环境

实际依赖为Playwright Java **1.62.0**，对应Chromium headless-shell **1234**、Mermaid **11.17.2**、draw.io **26.2.2**、jsoup **1.24.1**。固定JS及许可证在`agent/src/main/resources/agent-renderer/vendor/`，manifest记录摘要。Java版本与客户端Playwright补丁号分别固定，不照搬上游main示例。

```sh
./mvnw -pl backend-app -am -DskipTests -Dspotless.check.skip=true package
python3 scripts/build_agent_renderer.py
```

构建脚本输出sha256镜像身份和证据目录，操作员把该身份配置为`BACKEND_AGENT_ARTIFACT_RENDERER_IMAGE`，沿既有开发启动入口加载；脚本不改环境文件、不启动服务、不推送镜像或部署。请求时禁止pull/install。未配置镜像时图形准备明确unavailable；普通文章和HTML结构准备不依赖图形运行环境。

Java拥有一次性容器，不新增Node服务。容器非root、断网、只读、无宿主挂载和应用凭据；仅临时目录可写且noexec。SDK Node及package构建时放到只读/opt，使用该正式版本支持的PLAYWRIGHT_DRIVER_DIR。Chromium sandbox保持开启，固定官方seccomp支持其user namespace；cap-drop ALL后仅保留其chroot所需SYS_CHROOT，不使用SYS_ADMIN或no-sandbox。并发2、总在途10，单运行30秒，容器内部也有硬期限；外层取消终止本次容器。固定Worker的stdout只用于有界IPC，是架构守卫的精确例外，不用于应用日志。

渲染预算：Mermaid源50000字符/500边；draw.io源2MiB、展开XML8MiB、10页/5000cell。单PNG4096×4096且16M像素/10MiB内，全预览20MiB；单任务生成材料50MiB，最多10次作品准备。模型内联参数64KiB限制独立生效；核实后的多作品引用展开按8MiB正文准备预算再次校验，不错误套用模型内联上限。冻结输入仍取任务既有1MiB/20份材料预算的更小值。

## 验证入口

```sh
python3 scripts/test_rich_content.py
ARTIFACT_RENDERER_IMAGE=sha256:固定镜像身份 python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario artifacts
```

第二项自建本次PG/Redis/S3，真实Java/JDBC/HTTP/SSE与浏览器，不拦截业务API；仅模型传输是明确合成。真实模型、外部MCP、真机/原生壳、物理输入法和屏幕阅读器须另验，截图不替代这些证据。

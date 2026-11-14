# Agent 真实反馈修复与复测

本轮承接[前次真实 MySQL 任务报告](2026-11-14-agent-mysql-real-model.md)。前次失败记录保留；本轮没有提交、推送或部署，生产 Agent 开关保持关闭。时间跨越2026-11-14/15，以下区分确定性回归与真实模型。

## 修复及红到绿

| 缺陷 | 失败证据 | 最小修复与通过证据 |
| --- | --- | --- |
| 放大预览黑底 | Mermaid真实浏览器测试在浅/深主题均读到固定黑色 `oklab(0 0 0 / 0.9)` | `image-viewer.tsx` 的画布从 `bg-black/90` 改为 `bg-kb-surface`。浅色期望白色、深色期望主题surface；两例通过，覆盖缩放、适应窗口及关闭后焦点；实际既有文章画布也读到 `rgb(255,255,255)` |
| 重复预览与校验术语 | ArtifactReports红测找到“已通过服务端语法检查和实际渲染” | 原生正文已有Mermaid时隐藏重复缩略图、像素尺寸和成功说明；图片仍加载以保护确认按钮，失败重新显示重试。3例通过，多页draw.io保留 |
| 模型没有看图 | ArtifactVisionTest原工具返回0个ImageBlock，期望1 | 新增ArtifactVisuals，经AssetApi归属与PNG字节检查，在prepare及preview工具结果附真实ImageBlock；4例覆盖图片、摘要无IO、超限/非PNG及权限拒绝 |
| 响应截断 | 真实提供方探针 `response.incomplete/max_output_tokens`，8192输出全部是推理、正文为空；官方SDK流红测复现不完整终止 | 16384输出、low推理、180秒总请求/90秒空闲。真实低推理探针完成，11953输出token、1240正文字符、106秒。原不完整终止保护保留，不派发残缺参数，不重放业务工具；另一次medium/32768诊断手动中止，未计通过 |
| 审批已保存但工具未知 | 隔离真实JDBC红测期望waiting_confirmation，实际unknown | 按owner/task/goalRevision/callId关联权威提案/回执；未决waiting_confirmation，有正式回执才completed，实际unknown不变。覆盖待确认、批准、拒绝、过期、取消、冲突及其他目标隔离，39项JDBC验收通过 |
| 可修正错误显示失败 | ToolExecutionTraceTest在框架ERROR分支期望needs_correction，实际failed | ERROR与SUCCESS均识别结构化修正结果；参数化测试通过 |

AgentScope公共API核对的是本机Maven缓存的2.0.4正式版源码包，`ImageBlock`/`Base64Source`及ResponsesRequestMapper支持多模态function_call_output；没有复制main分支示例。私有PNG每批最多4页、8MiB；日志不内联Base64或签名URL，框架执行状态可能持久化图片块。文件权威数据仍在私有S3。

## 公开契约与模块

服务端涉及作品工具、Responses模型配置、执行项投影、AgentMapper与MybatisTaskStore；客户端涉及图片查看器、作品报告/审批卡、执行项状态和审批变化后的历史刷新。公开AgentExecutionItem.status新增waiting_confirmation；已执行生成命令，镜像与类型由生成器更新，没有手改生成文件，无数据库迁移。

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
```

关键文件：服务端 `infrastructure/engine/contentedit/ArtifactVisuals.java`、`ArtifactTools.java`、`application/content/dto/InspectionView.java`、`infrastructure/engine/model/AgentModelFactory.java`/`ResponsesProvider.java`、`AgentEngineConfiguration.java`、`infrastructure/persistence/execution/ExecutionItemRow.java`、`AgentMapper.java`、`MybatisTaskStore.java`、`ExecutionItemStatus.java`及`ToolExecutionTrace.java`。客户端 `features/media/image-viewer.tsx`、`personal-agent/proposals/artifact-reports.tsx`/`proposal-card.tsx`、`messages/execution-item.tsx`/`task-progress.tsx`。

并行前端目录移动在浏览器验收中暴露3处失效相对导入：mobile-share-inbox、context-panel、use-document-tree。本轮只机械修正对应路径，保留移动和其他所有未提交修改。

## 实际验证

- `corepack pnpm --filter @dontskb/web test`：初次207文件、1452测试通过；目录移动后最终当前树复跑209文件、1460测试通过，见web-tests-final.log。
- `corepack pnpm --filter @dontskb/web check`：exit 0。
- `corepack pnpm --filter @dontskb/web build`：exit 0，有既有大chunk提示。
- `E2E_BASE_URL=http://127.0.0.1:5186 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/mermaid-layout.spec.ts tests/e2e/redesign/agent.spec.ts`：25 passed。该组为合成页面回归，不是模型验收。
- `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario rich-content --skip-format-check`：Agent快速测试348项（8项跳过）、backend-app快速测试158项（25项跳过），均0失败；39项真实JDBC通过，随后浏览器因并行目录移动的旧导入失败；未把这次整条命令写成全绿。
- 修正导入后 `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario rich-content --skip-jdbc`：exit 0，真实PG/Redis/S3、HTTP、authenticated SSE、文章确认/回执和浏览器通过；模型传输为确定性提供方，报告显式realModel=false。
- `python3 -m unittest discover -s scripts/tests`：49 passed。
- Java仅对本轮触碰文件执行Spotless，未格式化capture模块或其他既有差异。
- 客户端10个触碰文件Biome通过；机械导入修正后2个文件补做import排序。
- 服务端 `python3 scripts/check_docs.py`：163文件、0断链。客户端 `corepack pnpm check:docs`：首次292文件、11断链，来自并行目录移动后的历史路径；并行工作修正后最终复跑292文件、0断链，日志为docs-check-final.log。
- 两仓库 `git diff --check`：exit 0。最终readiness和Web Agent均HTTP 200。

证据：客户端 `.local/agent-mysql-real/eea1711c/` 的web-feedback-regression/build、browser-feedback-final日志；最终复跑 `.local/agent-feedback-fixes/`。服务端 `.local/agent-tests/da56536d2989/jdbc-acceptance.log`、`.local/agent-tests/82959f04bad8/`（HTTP/SSE/浏览器及截图）、`.local/agent-feedback-fixes/`（模型终止探针、红测、脚本测试）。日志含合成密钥的均非真实凭据；无认证trace/HAR。

## 真实模型任务

使用原本地Agent环境与实际模型tencent/hy4，新后端JAR SHA256为 `d09e376d65ba7a6be14cbbeeef900209927987c9aa3d20d1a92644a0089cb156`；readiness=200，运行进程的8项Agent环境与原配置私下逐项比较一致。没有修改.env或打印密钥。

真实会话：[a12b0f33](http://localhost:5173/agent?c=a12b0f33-7ac8-4fca-b803-686bc2fc0069)。实际查看器和任务截图位于客户端 `.local/agent-feedback-fixes/a12b0f33/`。

首次任务确实调用真实渲染服务，模型看图后指出文字太小、分层狭窄和连线遮挡并生成后续版本；并非只读取ready元信息。但模型随后自拟candidateId，又将artifact误写成diagram属性，导致候选修复预算耗尽。手动继续一次仍未到审批；没有批准错误候选。保留失败截图与完整可见步骤，随后通过普通用户消息明确首次创建省略候选身份、使用顶层artifact引用，开始第二个真实任务。这是人工参数指引，不能宣称首次自主完成。

第二个任务真实返回图片块、准备出ready候选。补充参数指引里“不要变成codeBlock”不准确：本项目Mermaid原生落库就是language=mermaid的codeBlock，artifact会正常解析成此结构。此条人工指引导致模型额外核对；已通过界面的“引导当前任务”明确纠正，生成第2目标版本。这是本次验收中的人工失误，不能归因于业务数据错误。

原始真实会话 eea1711c 的已保存任务也已重新打开：原先两条“结果待核实”的 request_document_approval 均变为“已返回”，展开详情包含原正式回执 `5b226561-fd35-3c2b-9a13-3b2fee599097`，无需重写历史数据。截图04及original-approval-fixed.txt保存实际结果。

第二个任务在第2目标版本达到300秒执行窗口后保留内容并停止，手动继续一次后走通：真实图片检查 → 紧凑版修正 → 新建候选 → inspect → pending审批 → 确认 → 正式回执 → completed。用时累计9分8秒、21次工具调用，包含引导和续跑。实际检查到第一版316×1106过于狭长，模型再次生成316×679的紧凑作品；浏览器实际文字可读、连线无重叠。这是有人工干预的成功，不是一次自主完成。

| 对象 | 实际结果 |
| --- | --- |
| 任务 | `7a3a4cf6-22c5-4a1c-90f8-d57b0ea50fc1`，目标版本2，刷新前后DOM权威快照状态均为completed |
| 作品 | `942ebfef-ee8f-4a50-9f13-96c2bcae8aca`，真实PNG已传入模型 |
| 候选 | `1166889d-65a3-47bf-8d80-2ba05dd1cb73`，版本1 |
| 实际文章 | [MySQL 架构简图](http://localhost:5173/documents/4cfbb8e2-f2ea-4b6b-8da3-a7946855673a)，revision 1，刷新后标题、原生图和两段中文说明保留 |
| 正式回执 | `fc86b1ff-99e0-3862-b258-a487eb8cbd3b`，document_create，5个changedBlockIds，resultHash=`904bcaacb467576bd912c8137aeb09d70d0284381bfb37c7de381f5355a670e6` |
| 审批状态 | 待审批时工具项“待确认”；应用后两次框架派发均“已返回”，刷新详情中proposalStatus=applied并有同一正式回执 |
| 重复内容 | 原生正文只有一张可见图；作品区域仅保留源码与诊断入口，无成功校验文案或重复像素缩略图 |
| 放大查看器 | 实际文章刷新后画布仍为白色，computed background=`rgb(255,255,255)`，截图08/10 |

本次文章文字是模型的入门概述，连接池归属、连接层与Server层的划分仍有简化，不声称逐句技术专家审校。模型过程说明曾使用英文，最终回答与文章为中文；未为此扩展本轮产品修改范围。

截图索引：01原文章白色画布，02真实候选失败，03实际图片工具结果，04原审批回执修正，05新提案实际图，06待确认状态，07实际文章，08实际文章白色画布，09刷新后的完成/回执，10刷新后的白色画布。可见文本与回执另保存同目录txt。

## 边界

本轮不覆盖真实外部MCP、物理中文输入法、真机软键盘、原生壳或屏幕阅读器。深色与窄屏属于浏览器回归，不能替代真机验收。读取真实渲染图不等于已验收E2B完整销毁/恢复生命周期。此前候选身份与图形引用说明不足造成的模型空转如实保留；不放宽修复预算、权限或批准门槛来伪造成功。

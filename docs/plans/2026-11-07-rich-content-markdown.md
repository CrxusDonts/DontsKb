# 富文本与 Markdown 交换实施计划

**目标：**继续完成知识库后端，提供可保存、搜索和恢复的富文本正文，以及可检查损失的 Markdown 预览和导出；用户已要求连续并行实施，不重复等待设计批准。

**架构：**权威正文继续为版本化结构 JSON。v1解释保持不变，v2增加块和链接；CommonMark
0.32.0负责语法解析与Markdown渲染，项目只适配业务节点。预览不落库，前端检查后复用已有创建/保存接口；导出通过统一JSON响应返回Markdown和告警。当前前端Tiptap与新后端协议不同，本批先完成明确可验证的后端契约，不修改旧应用或运行其生产服务。

## 公共契约

- ContentNode现有五参数不变；Attributes扩展为(blockId,level,language,href,title,start)
  ，保留两参数委托构造表示旧节点默认属性。新增属性逐类型校验，v1拒绝新属性和新节点。
-
v2块：paragraph、heading、blockquote、bulletList、orderedList、listItem、codeBlock、horizontalRule；行内text、hardBreak、link。每个块均有全局唯一blockId；link没有blockId，包含非嵌套text/hardBreak，href只接受无凭据HTTP
(S)、mailto和`/documents/<uuid>`相对路径；禁止脚本与任意相对路径。文本marks沿用bold/italic/strike/code。
- 根、引用、列表项包含非空块集合；列表只包含非空listItem；段落/标题包含行内；代码块只包含无marks文本；水平线无子节点。orderedList
  start可省略默认为1，范围1–999999999；language可省略，提供时匹配[A-Za-z0-9_+#.-]
  {1,50}。深度至多32，节点至多10000，文本UTF16总长度至多262144。
- MarkdownCodec.parse(String) -> MarkdownImportResult(content,warnings)，render(DocumentContent) -> MarkdownExportResult
  (markdown,warnings)
  。结果/告警记录位于application.exchange.dto；warning为code、desc，仅有限固定中文说明，不返回原文片段。解析生成新blockId，版本2，空输入生成空段落。v1和v2均可导出。
- CommonMark不执行HTML或访问URL；HTML作为文字保留并告警，图片作为原Markdown文字保留并告警（不抓远程资源），不安全链接文字保留并告警，无法表示的fence
  info保留源码并告警；普通不支持的语法保留文本。strike扩展依赖commonmark-ext-gfm-strikethrough同步0.32.0。
- `POST /api/v1/documents/markdown/preview {markdown}` -> ApiResponse<MarkdownImportResult>
  ，需登录、不写数据库。markdown必填非null，可空、最大262144UTF16单元，拒绝NUL/孤立surrogate。
  `GET /api/v1/documents/{id}/markdown` -> ApiResponse<MarkdownDocumentExport
  (documentId,title,revision,markdown,warnings)>，只接受自己活动文档。无文件写入、目录或ZIP。

## 并行任务

- [x] A：领域v2校验与纯文本投影。所有规则在domain独立测试，覆盖嵌套列表/代码/链接、错误结构/深度/全局ID和v1边界。独占domain/content与对应测试，补功能文档。
- [x] B：CommonMark适配器和按功能测试。使用真实库，无外部依赖；往返覆盖所有受支持节点、转义/代码围栏、损失告警、空/大/深输入。独占infrastructure/content/markdown与对应测试。
- [x]
  C：Markdown应用/HTTP入口及Mockito流程测试。预览不调用存储、导出查可信归属，复用DocumentService；不为每个转发方法建测试。独占application/exchange与interfaces/http/exchange（共享接口/DTO由root先创建）。
- [x] Root：依赖管理、共享接口、静态OpenAPI/文档与真实HTTP/SQL验收。创建富文本→搜索→保存→历史恢复→导出/再预览、错误输入不落库、预览无副作用、跨账号和已回收404。

## 检查与交付

root统一执行Maven，避免共享target并发污染；Agents先提供测试，root运行确认RED，再实现并确认GREEN。完成后clean verify
-Pintegration，脚本与文档检查，一次独立审查。只保留按功能和真实边界测试，不堆方法镜像。未授权提交、推送或部署。

## 本轮证据

2026-11-07最终 `./mvnw -B -ntp spotless:apply clean verify -Pintegration` BUILD
SUCCESS，153快速/25真实集成均零失败、错误和跳过；Python12项通过，41篇文档无坏链，diff-check通过。V7已由真实v2写入失败RED验证后补入；实际富文本写入/搜索/历史恢复/Markdown导出预览及相邻样式分段HTTP回归通过。一次独立审查发现的相邻样式内容损坏已修复，真实CommonMark逐字样式回归通过。未改旧仓库，未提交推送部署。

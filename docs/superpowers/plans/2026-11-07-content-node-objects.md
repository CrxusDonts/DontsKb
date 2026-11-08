# 正文节点面向对象重构 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Independent owned file groups may execute in parallel as explicitly authorized by the user. Steps use checkbox syntax
> for tracking.

**Goal:** 用具体节点对象封装正文规则，保持现有编辑器及跨模块功能无损。

**Architecture:** 原生节点按语义建模、属性类型化；知识公开API的TiptapNodes承担JSON形状转换，领域无JSON框架。整树预算/唯一性集中，节点自身规则和局部投影多态分派；旧原型规则隔离。

**Tech Stack:** Java25、现有Jackson3/JsonUtils、JUnit5/Mockito、ArchUnit、Testcontainers；无新依赖。

**Spec:** [设计](../specs/2026-11-07-content-node-objects.md)

## 执行状态

节点OO与枚举实现已完成，实际分阶段证据见[验收记录](../../verification/2026-11-07-content-node-objects.md)
。用户在另一并行聊天追加删除原型格式，其计划覆盖本文最初的LegacyContent保留策略；当前正文已收敛为(schemaVersion,editor)
。整体native-only的最终真实验收归[删除原型计划](../../plans/2026-11-07-remove-legacy-content.md)
，不能把本轮此前的61IT/24浏览器当成之后的重跑。

## Global Constraints

- Tiptap schema10/v4和HTTP、JSONB格式不变；null/default/blockId/marks不可丢失。
- 深度64、节点50000、文字1048576 UTF16、资源100、表格100×100保持。
- 复用现有checkout；所有先前未提交文件保留；不提交/推送/部署，不碰旧数据。
- 领域无Spring/Jackson/IO；共用JsonUtils保持不可变、common不反向依赖业务。
- 字段多行中文Javadoc、枚举code/desc、显式类型/import、功能分包。

## Review Focus

- 缺省字段与显式null/空集合往返不被类型化默认值归一化，Task1/3固定fixture证明。
- 非法父子关系、表格跨度/列宽及nested columns继续拒绝，Task1/2现有功能场景证明。
- 重复blockId及有界输入在整树层拒绝，Task2保留边界用例。
- 资源用途/元数据/历史保护、文本/反链投影不变，Task2/4及真实IT证明。
- JSON模块在测试classpath及Boot fat JAR均被发现，Task3/5证明。

## Task1：具体节点、类型化属性与协议构造（A独占）

Files:
editor/model下接口及按text/list/table/layout/media分包的具体节点、属性与公共原语；api/content/TiptapNodes.java；editor/service/EditorSchema.java（删节点规则，仅保留样式相关稳定原语）。

Interfaces: EditorNode暴露type():String、content()/children():List<EditorNode>、marks()/styles():List<EditorMark>、text():
String、blockId():String、ownTextLength():int、localAssetReferences():List<EditorAssetReference>、appendPlainText
(StringBuilder):void。无attrs()/attribute(String)。TiptapNodes.node(String,Map<String,Object>,String,List<EditorNode>
,List<EditorMark>):EditorNode；TiptapNodes.attributes(EditorNode):Map<String,Object>
。协议工厂按type构造具体对象，结构规则归节点；所有现有节点覆盖，不保留GenericNode兜底。

- [x] 增加功能测试证明heading/image/table等实际具体类型和节点自己拒绝错误；先观察失败。
- [x] 实现28类节点与具体属性，字段存在性和null保持；集合不可变。
- [x] Factory仅负责协议解码和未知键检查，属性/直接子结构/文本/资源语义由对象实现。
- [x] 用现有native fixture、恶意输入、表格和marks回归证明无损及拒绝规则。

## Task2：文档边界与整树规则（B独占）

Files:
DocumentContent.java、model/legacy/LegacyContent.java；EditorContent.java；相关document/content测试（不碰NativeEditorFlowTest）。

Interfaces:
消费Task1的blockId/children/ownTextLength/localAssetReferences/appendPlainText。保留EditorContent.validate/assetReferences/plainText公共签名，内部不按字符串处理节点局部规则。具体节点自身constructor保证直接子结构，整树遍历只负责全局约束；祖先分栏上下文用明确类型判断。

- [x] 固定全篇身份/预算、投影/资源及旧格式回归作为前置测试。
- [x] 旧v1..3规则原样隔离，DocumentContent缩减为版本分派和稳定正文行为。
- [x] EditorContent委派节点多态行为，消除集中table/paragraph/image等分支。
- [x] 真实搜索/关系/历史行为在Task5一起验证。

## Task3：统一JSON模块与模型功能回归（root独占）

Files:
knowledge/infrastructure/content/json/、knowledge/src/main/resources/META-INF/services/tools.jackson.databind.JacksonModule；NativeEditorFlowTest与新增ContentNodeObjectsTest；app
ArchitectureTest（只允许明确JSON适配器使用Jackson，不允许另造mapper）。

- [x] 先写readValue为EditorNode与具体类型断言/完整fixture严格往返测试，观察RED。
- [x] 使用实际Jackson3.1.4源码确认SimpleModule/ValueSerializer/ValueDeserializer API；模块注册仅构造serializer/deserializer。
- [x] 显式wire DTO保留type/attrs/text/content/marks，decode调用TiptapNodes，encode序列化原有形状；拒绝未知字段、错误类型与null子节点。
- [x] HTTP/JSONB/规范化指纹共用同一个JsonUtils mapper；无领域Jackson依赖。

## Task4：实际调用方与构造链路（C独占）

Files: knowledge/infrastructure/content/markdown/*
；knowledge/domain/reference/service/ContentProjection.java；capture/exchange/publishing所有相关生产与测试调用；不改核心node/schema/content服务和root模型测试。

- [x] 现有new EditorNode构造改为TiptapNodes.node，协议场景attrs改为TiptapNodes.attributes；引用投影blockId等用明确公共行为。
- [x] 正常业务新建优先使用具体节点；格式转换/ZIP重映射允许协议工厂，不让业务重新实现节点校验。
- [x] 原有成功/拒绝功能测试保留；不通过删除断言、skip或转成假fixture解决失败。

## Task5：集成、复核与文档（root）

- [x] 统一执行spotless及十一模块verify，修复改动引起的失败，不并发写target。
- [x] 跑全体Testcontainers真实JAR/正式镜像IT，必要时受影响重跑；再跑真实客户端23组，无业务mock。
- [x] 新鲜Agent只读审查类型化、行为归属、未知字段/安全边界；修复重要问题并验证。
- [x] 更新架构/正文/规范、计划勾选与实际验收记录；运行文档和git diff --check。

无自动commit步骤：用户只授权计划与修改，全部保持本地可评审状态。

## Task6：用户追加的节点类型枚举

用户指出ListItemNode#type仍返回String，要求领域节点类型统一枚举。EditorNodeType持有稳定code与中文desc，28节点的type():
EditorNodeType；所有领域比较使用枚举，协议边界仅输出getCode，EditorMark/旧原型协议不在此次追加节点类型范围。

- [x] 以现有类型化节点往返功能组固定type仍为String的RED，再断言枚举及code/desc。
- [x] 具体节点、TiptapNodes重建/解码、整篇与引用投影、Markdown/发布/交换调用方全部迁移，未知code拒绝。
- [x] 更新JSON serializer与必要架构/规范文档，不改变OpenAPI或客户端字符串协议。
- [x] 节点枚举当前JUnit与native-only整仓快速310项通过；后续整体验证归删除原型计划，阶段结果已如实记录。

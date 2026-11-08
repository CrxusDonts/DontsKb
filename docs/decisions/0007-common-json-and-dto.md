# 0007 共用 DTO 与统一 JSON 入口

> 模块清单及错误类型工程归属已由 [ADR 0013](0013-consolidate-business-modules.md)
> 接续；本页保留原始取舍，当前结构见[架构](../architecture.md)。

- 状态：accepted（按用户集中 JSON 与共用 DTO 的要求实施）
- 日期：2026-11-07
-
关联：[ADR 0004](0004-business-modules-pragmatic-ddd.md)、[ADR 0006](0006-first-knowledge-slice.md)、[实施记录](../plans/2026-11-07-common-json.md)

## 背景与约束

统一响应属于跨业务的传输约定，JSON 序列化也需要让 HTTP 与持久化采用同一套规则。原先 `ApiResponse` 位于
platform-core，令错误与异常模块带上 Jackson 注解依赖；基础设施通过注入 ObjectMapper 使用 JSON，容易让各处新建或维护配置。

用户要求集中 JSON 工具与真正共用的 DTO，并允许按需新增 common；本次选择建立独立 common 承载这两项实际能力。继续保留 Maven
多模块、单 Boot 应用和务实 DDD；公开响应 JSON、HTTP 状态、正文版本与存储语义保持不变。

## 决定与理由

- 五个实际模块为 `platform-core`、`common`、`identity`、`knowledge`、`backend-app`。platform-core 只保留纯业务错误编码与异常，不依赖
  Jackson；Lombok 仍为编译期依赖。
- common 依赖 core 与 Jackson 3，不依赖 Spring。共用响应移动到 `com.donts.backend.common.dto.ApiResponse`
  ；业务特有的请求、响应与状态继续留在各自模块，不集中搬入 common。
- `common.json.JsonUtils` 持有单一、不可变的 Jackson 3 JsonMapper，提供静态 `toJson(Object)` 和
  `fromJson(String, Class<T>)`。仅当实际调用需要时才增加泛型 TypeReference 等入口。
- 严格 JSON 类型、未知字段拒绝、普通 null 字段省略与 ISO 8601 时刻由该 mapper 一次配置。`ApiResponse.data`、树根 `parentId`
  等契约规定的显式 null 继续通过字段注解保留。
- backend-app 的 `JsonConfiguration` 把 `JsonUtils.sharedMapper()` 注册为 HTTP 使用的 Bean。sharedMapper
  只用于启动组装，业务与基础设施统一调用 JsonUtils，不再声明或各自创建 ObjectMapper。工具类不通过静态注入或可变全局 setter
  接入 Spring。
- domain 不依赖 `common.json` 或 Jackson，正文校验等纯业务规则保持独立。application 的完整用例事务边界不因 JSON 工具调整而改变。

## 后果与验证

共用能力有单独的依赖方向：common → core，业务模块按实际使用依赖 common，app 负责组装。统一入口让 JSONB 与 HTTP
采用同一配置；升级配置时必须同时验证实际输入、持久化和输出，不能只检查工具方法。

验证入口继续为 `./mvnw test` 与 `./mvnw verify -Pintegration`，还应检查模块边界、原包引用消除、严格类型和显式 null/ISO
时刻行为。本 ADR 记录已经接受的决定，具体执行结果由本次[实施记录](../plans/2026-11-07-common-json.md)
补充，不引用此前四模块测试结果证明本次改动。

## 替代关系

本决定接续 ADR 0006 的初始四模块划分，调整共用 DTO 与 JSON 职责；ADR 0006
的认证、账号归属、正文和事务保存决定继续有效。早期实施计划保留当时的结构及验证记录，当前模块职责以本 ADR
和[架构现状](../architecture.md)为准。

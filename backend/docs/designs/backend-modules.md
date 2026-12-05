# DontsBackend 命名与知识库首阶段模块方案

[首页](../../../README.md) / [后端文档](../README.md) / 设计记录

> [!WARNING]
> **历史设计草案（已归档）**：本文为早期 `DontsKb-server` 独立后端阶段的模块草案，已被 [ADR 0013](../decisions/0013-consolidate-business-modules.md)、[ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md) 及现行 Maven 八模块架构取代，仅保留作历史参考。现行架构与模块边界以 [架构现状](../architecture.md) 为准。

[架构入口](../architecture.md) · [组织原则](../decisions/0004-business-modules-pragmatic-ddd.md) · [知识模块草案](knowledge-module.md)

## 1. 命名建议

| 项目              | 建议                             | 当前实际状态                                  |
|-------------------|----------------------------------|-----------------------------------------------|
| 项目 / 后续仓库名 | `DontsBackend`                   | 桌面目录仍为 `DontsKb-server`，未创建远程仓库 |
| 父工程坐标        | `com.donts:donts-backend-parent` | 已采用建议坐标                                |
| Java 包前缀       | `com.donts.backend`              | 已采用建议包名                                |
| 启动类            | `DontsBackendApplication`        | 已采用建议启动类                              |
| 可执行 JAR        | `donts-backend.jar`              | 已采用建议产物名                              |

DontsBackend 表达个人应用后端的长期范围，知识库为第一个实际应用。项目、包、构建和产物命名已同步，物理目录继续保留
DontsKb-server。

## 2. 知识库阶段的模块建议

| 模块            | 职责                                     | 建立时机                           |
|-----------------|------------------------------------------|------------------------------------|
| `backend-app`   | 启动、组装、应用配置与唯一可执行产物     | 工程拆分时                         |
| `platform-core` | 少量实际共享的身份上下文、错误约定等     | 有真实跨模块复用时；不为占位而建立 |
| `identity`      | 账号、登录、会话与可信操作者             | 首个认证功能                       |
| `asset`         | 资产登记、上传、私有存储、本地/S3 适配   | 首个附件功能                       |
| `knowledge`     | 知识空间、文档、正文、页面树、历史及查询 | 知识库业务起步                     |

业务模块内部按需 DDD 分层，层内按功能分包。父 POM 负责聚合和版本管理；启动模块生成可执行 JAR，其余为普通
JAR。首阶段只建设交付知识库需要的结构。

`capture` 与 `agent` 保留为后续业务边界候选，当前不创建、不设计其运行时，不列为知识库启动依赖。其他个人应用也按实际需求再增加。

## 3. 初始依赖方向

箭头表示编译依赖，各业务模块只访问对方公开能力。图中公共模块仅在实际创建后出现对应依赖。

```mermaid
flowchart TD
    App[backend-app] --> Core[platform-core]
    App --> Identity[identity]
    App --> Asset[asset]
    App --> Knowledge[knowledge]
    Knowledge --> Identity
    Knowledge --> Asset
    Knowledge --> Core
    Identity --> Core
    Asset --> Core
```

这是允许依赖的方向，不要求在没有调用时加入所有依赖。业务模块不反向依赖启动模块；`platform-core` 不依赖业务。声明 Maven
依赖不等于可以访问对方内部 Mapper、PO 或实现包，实际边界通过公开入口与架构检查约束。

账号由 identity 管理；个人知识空间及业务权限归 knowledge。其他应用未来可以采用账本或项目等自己的归属模型，不被迫使用知识库概念。

## 4. 资产与内容边界

一个 asset 模块先承接资产登记、文件元数据和存储适配，不额外拆一个空 storage Maven 工程。knowledge
负责哪些用户能访问知识附件、正文与历史如何引用附件，以及知识资源归属。

建议知识 HTTP 入口完成业务权限校验后调用资产内部入口，资产仍复核登记归属、状态与请求范围；不提供仅凭 assetId
即签名读取的通用接口。具体新接口和数据字段不要求沿用旧实现。

资产清理与知识引用保护需要协作。若产生反向依赖，可由资产定义必要的引用保护接口，在组装层连接知识公开查询能力；不为此建设通用插件系统。查询失败不可视作无引用。清理与新引用的竞争通过明确的锁和状态协议解决，不能只查一次引用后直接删字节。

这些并发细节在附件功能设计时补齐；当前不增加删除或清理实现。

## 5. 知识内部组织

正文处理、知识搜索先留在知识模块内部；导入导出按真实需求增加，不作为首个保存流程的前置。复杂规则与应用流程分开，简单查询直接返回
DTO。

```text
knowledge/
├── pom.xml
└── src/main/java/com/donts/backend/knowledge/
    ├── api/
    ├── interfaces/http/
    │   ├── document/
    │   └── asset/
    ├── application/
    │   ├── document/
    │   ├── navigation/
    │   └── search/
    ├── domain/
    │   ├── document/
    │   ├── content/
    │   └── tree/
    └── infrastructure/
        ├── persistence/
        └── content/
```

目录按功能建立，不提前生成空层、单方法接口、通用 CRUD 基类和成套同字段 DTO。具体规则见[开发规范](../coding-conventions.md)。

## 6. 延后能力

- 独立个人 Agent：产品定位和 AgentScope Java 2
  方向保留，知识库只是未来入口/能力之一。详细运行时、会话、工具、审批和恢复设计暂停，见 [Agent 方向](../agent-runtime.md)。
- 收集箱：独立卡片与整理生命周期可作为后续业务，具体范围另定。
- 博客发布、复杂导入导出、多端接入：根据新产品需要安排，不要求复制旧产品全部能力。

后续 Agent 通过适配器使用知识公开入口，知识核心不认识 AgentScope。保持这种清楚边界即可，不为未来 Agent 在首版预建框架。

## 7. 落地顺序建议

1. 细化知识库首个写作闭环、正文契约与认证方案。
2. 拆出父 POM 和 backend-app，保留现有启动、健康和构建能力；按真实功能增加业务模块。
3. 贯通登录、创建、读取、编辑与保存；通过新接口接入客户端。
4. 逐步加入页面组织、附件、搜索和恢复能力，再评估后续收集与 Agent。

新数据库采用新初始 schema，后续增量演进；不连接旧库、不提供旧接口适配。常规功能测试继续采用真实业务逻辑加 Mockito
外部依赖，功能完成后整理为稳定回归场景；相关持久化及中间件协作还需用 Docker/Testcontainers 完成真实适配与 HTTP 关键链路验收。

本页保留早期职责划分与演进理由，不作为当前功能验收报告；实际代码、模块和证据以架构现状、专题及本次执行记录为准。

# Java 后端文档中心

[全仓首页](../../README.md) · [全仓文档中心](../../docs/README.md) · [后端首页](../README.md) · [后端 Agent 约定](../AGENTS.md)

> [!IMPORTANT]
> Java 25 与 Spring Boot 组成一个可执行应用。先从[模块与入口](../README.md)找到业务，再查专题。数据库从 [V1 基线](operations.md#v1-数据库基线)按顺序应用[增量迁移](../backend-app/src/main/resources/db/migration)。

## 从一个请求读到事务

- [同一张卡片的两次创建响应为何可能不同](../../docs/captures-api.md) · [卡片创建与后台任务](features/captures.md)
- [两次保存如何串行](../../docs/document-save.md) · [历史标记和恢复](features/document-history.md)
- [文件上传成功后还要做什么](../../docs/assets-api.md) · [正文与历史资源引用](features/content-assets.md)
- [文章已保存，任务为什么继续排队](../../docs/agent-protocol.md) · [后台执行与租约](agent-runtime.md)

## 入门与工程约定

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| 环境与构建 | [开发指南](development.md) | JDK 25、Maven 命令、虚拟线程与连接池上限、本地开发栈与手工环境变量 |
| 测试与验收 | [测试与可测性](testing.md) | 快速回归、ArchUnit 守卫、`-Pintegration`、Agent 与客户端全栈隔离验收矩阵 |
| 编码规范 | [开发规范](coding-conventions.md) | 现行有效规范（Checkstyle / Spotless / ArchUnit 强制执行）：方法粒度、表达式、枚举、注释与并发 |
| 依赖资料 | [依赖与官方资料](dependencies.md) | 实际使用依赖版本、官方文档入口、AgentScope/Gemini/MCP/E2B 适配边界 |
| 协作流程 | [开发与交付说明](../CONTRIBUTING.md) | 日常验证、OpenAPI 同步、提交规范与文档维护原则 |
| 运维与验收脚本 | [脚本导航](../scripts/README.md) | `dev.py`、`test_*.py`、`check_docs.py`、`refresh_model_context_windows.py` 与维护脚本 |

## 架构、契约与决策记录

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| 总体架构 | [架构现状](architecture.md) | 八模块依赖拓扑、ADR 0015 零豁免架构守卫、咨询锁、收集/博客/工作区活动与 Agent 边界 |
| HTTP 与正文契约 | [HTTP 与正文契约](contracts.md) | `ApiResponse` 包装、分域接口索引与单篇分享、原生 Tiptap v4 与错误码总表 |
| 机器可读契约 | [OpenAPI 3.1 规范](../backend-app/src/main/resources/static/openapi.yaml) | 唯一公开 HTTP 契约事实源（供 `@dontskb/api-client`、Flutter 与 CLI 生成与核对） |
| Agent 后端运行 | [Agent 运行架构与实现](agent-runtime.md) | AgentScope `2.0.5` 接入、并发/租约/围栏、预算与超时分层、Bypass/Checkpoint、子 Agent、压缩、记忆、定时/分支与配置表 |
| Agent 跨端协议 | [跨端 Agent 运行协议](../../docs/agent-runtime.md) | 产品交互行为、前端工作台接入与 SSE 消费规范（位于全仓 `docs/`） |
| 技术决策 | [技术决策索引（ADR）](decisions/README.md) | `ADR 0001` 至 `ADR 0015` 状态索引与历史取舍 |
| 已实施结构记录 | [Agent Java 工程结构](designs/agent-java-structure.md) | `agent` 模块解耦与契约重构的已实施设计记录 |

## 业务模块专题

### 身份、会话、附件与跨模块检索（`identity` / `asset` / `backend-app`）

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| Redis 与会话 | [Redis、会话与登录限流](features/redis.md) | 单一 RedissonClient、Sa-Token 30 天滑动会话、OVERALL 限流与博客缓存 |
| 设备授权 | [设备授权](features/device-authorization.md) | 匿名挑战、轮询兑换、浏览器决策与单设备撤销 |
| 账号偏好 | [账号通用偏好](features/preferences.md) | 主题、字体与正文宽度的按账号读取与部分更新 |
| 私有附件 | [私有附件：预签名直传与确认](features/assets.md) | 预签名条件直传、SHA-256 核验、私有下载与临时对象清理 |
| 全局检索 | [知识与收集搜索](features/search.md) | 跨文档与收集的有界游标搜索与筛选条件 |

### 知识库与工作区交换（`knowledge`）

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| 原生正文 | [原生富文本正文](features/rich-content.md) | Tiptap `schemaVersion=4` 节点模型、类型化属性与整篇预算 |
| 正文资源 | [正文图片、文件与历史资源](features/content-assets.md) | 正文内私有资源归属校验与不可变历史保护 |
| 对外内容操作 | [对外内容操作](features/content-operations.md) | 有界读取、精确原生块、语义编辑预览与 CAS/幂等提交 |
| 历史与检查点 | [文档历史与检查点](features/document-history.md) | 不可变快照游标分页、手工检查点与 CAS 恢复 |
| 页面树 | [页面树](features/document-tree.md) | 广度优先平铺树、环检测、同级重排与咨询锁 |
| 收藏与最近访问 | [收藏与最近访问](features/navigation-state.md) | 独立导航状态、全量收藏与最近 20 篇访问 |
| 回收站 | [回收站](features/trash.md) | 单篇软删除、直接子节点提升、`PageResult` 分页与恢复 |
| 标签 | [标签与文档关联](features/tags.md) | 私有标签、`by-name` 精确查询与整集合替换 |
| 手工附件 | [文档附件关联](features/document-attachments.md) | 活动文档手工附件列表、幂等绑定与解绑 |
| Markdown 交换 | [Markdown 预览与导出](features/markdown.md) | CommonMark/GFM 适配、GitHub Alert 导入、告警与无副作用预览 |
| 离线导入导出 | [离线导入与导出](features/exchange.md) | 多 Markdown/HTML/ZIP 预检、原子导入与原生往返导出 |

### 收集箱与个人博客（`capture` / `blog`）

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| 收集箱 | [收集模块](features/captures.md) | 幂等卡片、扩展快照与安全抓取、私有封面、AI 理解、双源标签、追记与转正 |
| 博客与单篇分享 | [分享接口](contracts.md#单篇分享) · [独立博客发布](features/publishing.md) · [博客前端包](../blog/frontend/README.md) | 站点/草稿/冻结预览、不可变公开快照、独立媒体授权、公开路由与缓存 |

### 个人 Agent 与外部工具（`agent`）

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| 模型服务设置 | [个人模型服务设置](features/model-settings.md) | Responses / Gemini 服务商与个人配置、AES-256-GCM 主密钥与任务版本冻结 |
| 工具服务设置 | [工具服务设置](features/tool-service-settings.md) | Tavily / E2B / Outbound Proxy 账号配置、凭据版本与任务绑定 |
| Agent 行为评测 | [改完 Prompt，怎么知道 Agent 变好了](features/agent-behavior.md) | 固定任务、工具路径、回执与模型费用对比 |
| 提示词维护 | [Agent 的提示词与工具选择](features/agent-prompts.md) | 内置提示词资源、启动期校验与模板参数 |
| 原生作品准备 | [Agent 原生语义与作品准备](features/agent-rich-content.md) | Mermaid / draw.io / HTML 作品准备、E2B 渲染校验与提案绑定 |
| E2B 代码沙箱 | [E2B 代码执行与可复用作品](features/agent-sandbox.md) | 按需远端执行、标准 `SKILL.md` 技能、工作区检查点与发布产物 |
| Tavily 联网工具 | [Tavily 联网工具](features/tavily.md) | Search / Extract / Crawl / 异步 Research 与出站代理边界 |

## 构建、部署与运维

| 主题 | 文档 | 说明 |
| --- | --- | --- |
| 生产构建与部署 | [Java 生产构建与部署](production-deployment.md) | Actions 触发、三阶段 Docker 构建与缓存、Cloudflare Workers 前端回源与 `ops/cf-proxy` |
| 本地操作与维护 | [本地操作与维护边界](operations.md) | 开发栈操作、V1 数据库基线、S3 直传 CORS、停写式联合备份恢复与主密钥运维 |
| 全仓生产运维 | [生产运维手册](../../docs/operations.md) | 跨端公网拓扑、认证生命周期与全仓运维总览 |

<details>
<summary>历史设计草案与分域契约参考（仅作背景，不作为现行实现依据）</summary>

- [DontsBackend 命名与知识库首阶段模块方案](designs/backend-modules.md)：早期独立服务端阶段草案，已被 `ADR 0013`、`ADR 0015` 与现行八模块架构取代。
- [知识模块预期形态](designs/knowledge-module.md)：早期知识库讨论草案，现行契约与能力见 [架构现状](architecture.md) 与 [HTTP 与正文契约](contracts.md)。
- `backend/docs/contracts/{capture,device,exchange,publishing}-openapi.yaml`：历史分域 OpenAPI 片段，其路径均已收敛至唯一事实源 [openapi.yaml](../backend-app/src/main/resources/static/openapi.yaml)。

</details>

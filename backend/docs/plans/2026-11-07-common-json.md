# common 与统一 JSON 实施记录

[文档导航](../README.md) · [ADR 0007](../decisions/0007-common-json-and-dto.md)

范围：在当前本地仓库新增 common，移动共用 ApiResponse，统一 JsonUtils 与 HTTP 的不可变 Jackson 3 mapper。公开 JSON
契约和数据库结构不变，不提交、推送或部署。

## 实施范围

- `platform-core` 只保留错误码与异常，移除 Jackson 依赖。
- `common.dto.ApiResponse` 承载共用响应；业务特有 DTO 保留在业务模块。
- `common.json.JsonUtils` 提供静态 toJson/fromJson，由一套严格 JSON、NON_NULL、ISO 时刻配置支持。
- app 的 JsonConfiguration 仅在启动时使用 sharedMapper 注册 HTTP Bean；业务与持久化统一使用 JsonUtils。
- 同步依赖、导入、架构约束与回归；领域不依赖 common.json，不引入可变静态注入。

早期[首条链路计划](2026-11-07-knowledge-first-slice.md)
中的四模块描述和验证数字是历史记录，不改写为本次执行证据。当前五模块结构见[架构现状](../architecture.md)。

## 验证记录

- RED：公共 JSON 测试先证明默认 Mapper 会接受隐式类型转换、保留应省略的普通 null；Boot
  配置测试先证明原自动配置生成了不同于公共工具的实例。两类测试都观察到预期失败后再收敛实现。
- GREEN：`./mvnw -B -ntp spotless:apply clean verify -Pintegration` 于 2026-11-07 03:00:36（Asia/Shanghai）成功，耗时 43.057
  秒。62 项快速回归、14 项真实集成均无失败、错误或跳过。
- 真实 HTTP 重新覆盖严格输入、显式 null、ISO 时刻、JSONB 保存读取、历史恢复、并发与回滚；正式 Dockerfile 镜像启动通过。HTTP
  Bean 与公共工具实例相同的 Spring 自动配置测试通过。
- Python 工具回归 10 项通过；30 个 Markdown 文件本地链接无断链；`git diff --check` 通过。common 已进入最终 JAR，OpenAPI
  字节与源码一致；core JAR 仅包含 ErrorCode 与 BusinessException。
- 业务运行源码不再依赖 Jackson 解析类，架构规则阻止 identity/knowledge 绕过统一工具。未提交、推送或部署。

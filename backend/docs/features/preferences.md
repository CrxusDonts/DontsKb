# 账号通用偏好

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人账号跨设备通用偏好（主题、正文字体、正文宽度）的读取与原子部分更新。完整接口定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)。

账号偏好位于 `identity` 模块的 `preferences` 功能包，暴露 `/api/v1/settings/preferences` 接口。主题、正文字体与正文宽度按账号持久化并在多端复用；本机侧栏宽度、面板展开状态及 Agent 配置不属于本接口范围。

## 接口与允许取值

| 接口 | 输入 | HTTP 200 `data` |
| --- | --- | --- |
| `GET /api/v1/settings/preferences` | 无 | `{theme, documentFont, documentWidth}` |
| `PATCH /api/v1/settings/preferences` | 至少提供一个下列偏好字段 | 原子合并后的完整三个偏好字段 |

| 字段 | 精确编码 | 默认值 |
| --- | --- | --- |
| `theme` | `system`、`light`、`dark` | `system` |
| `documentFont` | `sans`、`serif` | `sans` |
| `documentWidth` | `standard`、`wide` | `standard` |

全部请求要求 opaque Bearer 会话，归属取自服务端可信身份；响应遵循 `{code: "success", desc: "成功", data: ...}`，失败保留真实 HTTP 状态码与稳定错误码，`data` 为 `null`。

- 首次 `GET` 仅返回默认值，不向数据库写入新行。
- `PATCH` 省略的字段保留现值，首次 `PATCH` 未提供的字段取默认值。显式 `null`、空对象 `{}`、未知字段、大小写错误、空字符串、非法编码及隐式标量转换均返回 400。

## 原子合并与存储

- 部分更新使用 PostgreSQL 单条 `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`：`INSERT` 分支为缺省字段填入默认值，冲突分支仅覆盖本次请求实际给出的字段，避免先读再写导致并发更新主题与字体相互覆盖。
- 领域层通过含稳定 `code` 与中文 `desc` 的 `Theme`、`DocumentFont`、`DocumentWidth` 枚举约束取值，HTTP 与数据库边界均显式映射稳定小写编码，不按枚举名或序数落库。偏好表不含任何密码、会话或外部凭据。
- `settings_preferences` 表已纳入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，以账号为主键并带外键与取值 `CHECK` 约束。

## 验证边界

- `PreferencesFlowTest` 覆盖默认不落库、部分字段合并、非法编码拒绝、可信归属与存储异常传播。
- `PreferencesHttpTest` 经 MockMvc 验证默认 `GET`、单字段 `PATCH` 及显式 `null`/未知字段/错误标量拒绝。
- 真实 PostgreSQL `ON CONFLICT` 并发合并与重启持久化在 `-Pintegration` 集成测试中验证。

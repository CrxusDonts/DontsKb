# 账号通用偏好

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

在电脑上把正文字体改成衬线体，手机几乎同时切到深色模式。两台设备都只发送自己改动的字段。两个请求成功后再读取，应该同时看到衬线体和深色模式。

主题、正文字体与正文宽度由 `identity` 按账号保存。本机侧栏宽度和面板展开状态留在设备上。Agent 设置走各自的接口。完整定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)。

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

桌面向 `PATCH /api/v1/settings/preferences` 发送下面的请求。手机只发 `{"theme":"dark"}`。

<!-- openapi PATCH /api/v1/settings/preferences -->
```json
{ "documentFont": "serif" }
```

[PreferencesMapper](../../identity/src/main/java/com/donts/backend/identity/infrastructure/persistence/preferences/PreferencesMapper.java) 对 `identity_accounts.preferences` 执行单条 `UPDATE … RETURNING`。按默认值、当前 JSONB、本次补丁的顺序合并，后面的同名字段覆盖前面的值。数据库串行更新同一账号行。若客户端把旧主题也一起发回，就可能盖掉另一台设备的新选择，因此只传改动的字段。

[MybatisPreferences](../../identity/src/main/java/com/donts/backend/identity/infrastructure/persistence/preferences/MybatisPreferences.java) 负责将小写编码与领域枚举互转。读取空偏好会使用默认值。

## 验证边界

- `PreferencesFlowTest` 覆盖默认不落库、部分字段合并、非法编码拒绝、可信归属与存储异常传播。
- `PreferencesHttpTest` 经 MockMvc 验证默认 `GET`、单字段 `PATCH` 及显式 `null`/未知字段/错误标量拒绝。
- [MybatisPreferencesTest](../../identity/src/test/java/com/donts/backend/identity/preferences/MybatisPreferencesTest.java) 覆盖持久层映射。验证数据库并发行为时，分别提交两个单字段补丁，再用 GET 检查两项是否都保留。

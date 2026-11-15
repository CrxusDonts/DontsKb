# 账号通用偏好

[文档导航](../README.md)

账号偏好归 `identity` 各层的 `preferences` 功能包，保留 `/api/v1/settings/preferences` HTTP
路径，提供账号通用偏好的读取与部分更新。主题、正文字体和正文宽度属于账号，跨设备复用；本机侧栏尺寸、面板展开及 Agent 配置不属于本功能。

| 接口                                 | 输入                 | HTTP 200 的 data                     |
|--------------------------------------|----------------------|--------------------------------------|
| `GET /api/v1/settings/preferences`   | 无                   | `{theme,documentFont,documentWidth}` |
| `PATCH /api/v1/settings/preferences` | 至少一个下列偏好字段 | 原子合并后完整的三个偏好字段         |

| 字段            | 精确编码                  | 默认值     |
|-----------------|---------------------------|------------|
| `theme`         | `system`、`light`、`dark` | `system`   |
| `documentFont`  | `sans`、`serif`           | `sans`     |
| `documentWidth` | `standard`、`wide`        | `standard` |

所有请求要求 Bearer 会话，归属来自服务端身份，不接受客户端指定账号。响应统一使用 `{code:"success",desc:"成功",data:...}`
，失败保留对应 HTTP 状态与稳定错误编码，`data:null`。

首次 GET 只返回默认值，不插入数据库行。PATCH 省略的字段保留现值，首次 PATCH 未提供的字段采用默认值。显式
null、空对象、未知字段、错误大小写、空字符串、非法编码和隐式标量转换均返回 400。新契约不接收旧 `readingFont`、`readingWidth` 或
`initializeOnly` 字段。

部分更新使用 PostgreSQL 单条 `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`；INSERT 分支为缺省字段应用默认值，冲突分支只覆盖实际提供的字段。不会先
GET 再保存整个旧快照，因此同账号并发修改主题和字体不会互相抹掉。数据库返回实际合并结果，存储异常向外传播，不能将失败显示为已保存。

领域使用含稳定 code 和中文 desc 的 `Theme`、`DocumentFont`、`DocumentWidth` 枚举。HTTP 与持久化显式转换稳定小写编码，不按枚举名称或
ordinal 存储。通用偏好不含密码、会话或外部服务凭据，不输出账号归属和内部数据库对象。

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含 `settings_preferences`（原 V9 切片），账号主键与外键确保隔离，数据库 CHECK
再限制三个编码的取值。

`PreferencesFlowTest` 执行真实领域及用例，覆盖默认不落库、部分字段写入、不读取旧快照、错误输入、可信账号与失败传播；
`PreferencesHttpTest` 使用真实 MockMvc 和共享严格 JSON，验证默认 GET、单字段 PATCH、显式 null／未知字段／错误标量拒绝。真实
SQL、并发合并和重启持久化由 app integration 统一验收；快速测试只替换外部存储，不能证明真实数据库行为。

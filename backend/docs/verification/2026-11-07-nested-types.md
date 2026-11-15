# 嵌套类型与职责归属整理

[文档导航](../README.md) · [编码规范](../coding-conventions.md#51-类型归属与嵌套类型)

本次围绕“实现类不收纳公开 DTO，独立职责拥有自己的对象”检查生产源码。不是按嵌套类型数量清零，也不把遍历帧暴露成公开模型。

## 实际整理

| 范围                  | 结果                                                                                                                                              |
|-----------------------|---------------------------------------------------------------------------------------------------------------------------------------------------|
| 知识库 HTTP           | 文档保存、历史、标签、页面树、个人导航、Markdown 预览及回收站的14个请求/响应移入对应功能的 dto 子包                                               |
| 身份、设置与应用配置  | 8个请求/响应移出 Controller，保留密码与设备凭据脱敏，以及偏好 PATCH 的缺省/显式 null 行为                                                         |
| 收集、发布与交换 HTTP | 请求/响应按功能移入 dto 包，保留字段存在性标记、默认值和严格 JSON 输入；发布修订校验归 DTO 边界，不反向调用 Controller                            |
| 发布应用结果          | SourceView、PublicMedia 独立为应用 DTO；公开博客视图移除纯命名空间包装，形成有业务名的顶层类型；媒体字节继续防御复制                              |
| 正文读取              | ContentReadService 负责可信文档读取与编排；ContentReadCursorCodec 维护完整游标协议；ContentReadProjector 处理定位、大纲、文本/Markdown 与安全分页 |
| 应用协作结果          | CompiledContentEdit、ImportReservation 移入所属功能的应用 DTO 包                                                                                  |
| 联合备份格式          | 清单、文件摘要、对象条目及数据库核对元数据移入 maintenance.archive.model，数据库检查与归档实现使用同一明确模型                                    |

保留的嵌套类型包括：投影器的 LocatedBlock/OutlineEntry、编辑器的遍历帧与暂存状态、接口专属结果族、sealed
编辑操作变体，以及与父值对象紧密关联的组成项。它们具有局部算法或明确契约归属。Mapper 的专属查询行类型继续随 Mapper
定义，没有额外创建通用 DTO 容器。

编码规范和 AGENTS.md 已写入归属规则；现有 ArchitectureTest 增加持续检查，拒绝具体 Controller、Service、Compiler
内的公开嵌套类型，允许私有算法状态和接口契约族。

## 验证

- 正文读取现有功能组重构前后31/31通过；旧新实现并排差分54页响应、30个游标原始 token 与解码 JSON 完全一致。覆盖各视图、整篇/子树、空正文、emoji
  和精确块读取。
- 架构规则反例验证通过：具体 Controller 中的公开嵌套 DTO 被拒绝，私有算法状态与接口契约族被允许。日志：
  `/tmp/donts-nested-rule-negative.log`。

正式执行命令：

```sh
./mvnw -B -ntp clean spotless:apply verify -Pintegration \
  -Dit.test=ContentOperationsIT,BackendHttpIT,DeviceAuthorizationIT,NavigationPreferencesIT,CaptureIT,CaptureWorkflowIT,PublishingIT,PublishingTagsIT,WorkspaceExchangeIT,MaintenanceIT
```

2026-11-07 13:49:13 +08结束，`BUILD SUCCESS`。先 clean 清除已移动类型的旧编译产物，再从当前源码构建；全部模块的格式和Checkstyle门禁通过。

| 验证         | 当前结果                                                       |
|--------------|----------------------------------------------------------------|
| 全量快速测试 | 58组358项，失败/错误/跳过均0，包括10条架构约束                 |
| 真实集成     | 10组43项，失败/错误/跳过均0                                    |
| 文档链接检查 | `python3 scripts/check_docs.py`，70份Markdown、0个失效本地链接 |
| 空白检查     | 两仓 `git diff --check` 通过                                   |

正式日志：`/tmp/donts-nested-types-verify.log`
。真实集成使用本次JAR与Testcontainers专用PostgreSQL、Redis、SeaweedFS，覆盖正文分页与编辑、历史/页面树/归属、设备授权、偏好、收集与整理、发布及标签、工作区交换和联合备份恢复。未重跑浏览器/原生客户端、正式镜像或生产验收；本轮不修改这些界面或公开协议。

源码类型移动保留公开 JSON、游标和归档字段，没有新增旧接口兼容层。本次未提交、推送或部署。

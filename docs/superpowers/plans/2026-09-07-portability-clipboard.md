# 内容导出与应用内剪贴板实施计划

> 使用 subagent-driven-development 分工实现、独立复核；用户已授权完成后提交、推送和部署。

目标：工作区可下载 Markdown 与附件 ZIP；同工作区跨页面复制保留图片、附件和内部链接。

设计沿用 2026-09-05-workspace-portability.md 的只读快照导出方案和既有编辑器扩展。正文 JSON 是权威数据；导出不修改内容、历史、标签、修订或资源。剪贴板只携带持久化内容标识，不含签名 URL、凭据或上传中状态。外部 HTML 继续安全降级。

## Task 1: 导出 API
- 在 exports 模块增加只读 repeatable-read 工作区快照，复用 AssetService 和 Markdown codec。
- GET /api/v1/exports/workspace，application/zip、no-store、附件文件名；同步生成有 256 MiB 未压缩总量上限的 ZIP。
- README 索引、documents/<UUID>.md、去重附件、manifest 元数据及转换告警；相对内链、附件路径可直接阅读。
- 校验资源大小及哈希，跨工作区隔离；缺资源、版本未知或超限显式失败。无凭据、签名、历史内容泄漏。
- 先写失败单元/HTTP/真实数据库测试，再实现、生成 OpenAPI、运行针对性验证。

## Task 2: 导出 Web 入口
- 工作区账号菜单增加“导出 Markdown 与附件”，使用生成 API client 和统一鉴权请求。
- 当前文档先 flush 并确认服务器已保存；草稿待恢复、冲突、上传中、保存失败阻止导出并说明原因。
- 请求防重、错误可重试、退出或卸载取消、临时 Blob URL 释放；窄屏可用。
- 先写失败组件/客户端测试，再实现；真实 Chromium/WebKit 下载验证正文最新修改、链接与附件字节。

## Task 3: 应用内结构化复制粘贴
- 在既有 clipboard extension 提供版本化的结构化 Slice 载荷并保留通用 HTML/text fallback。
- 仅接受同源同工作区、有效版本与内容 schema 的载荷；异源/工作区和无效载荷走已有安全降级。
- 复制/剪切后跨页粘贴保留 image/attachment assetId 和 internalLink target；插入块生成新 blockId，不修改源内容。
- 保留局部选区 Slice、普通文本粘贴、代码块纯文本、中文组合输入保护、undo/redo 和只读边界。
- 先写失败测试再实现，双浏览器真实系统剪贴板验证。

## Task 4: 集成与交付
- 更新 README、运维/测试说明；复核整体差异与安全边界。
- 无缓存 test/check/build、artifact、backup、tooling；专用 PostgreSQL 和双浏览器验证相关行为。
- 只提交本次变更，快进 main、推送触发既有 production workflow；跟踪 verify/deploy 及公网健康结果。

预检：旧导出计划测试 src 路径改为 tests 目录；旧禁止推送限制由本轮明确授权覆盖。API 与 Web 共享公开契约，先固定路径后生成类型。剪贴板与导出 API 无共享实现文件；Web shell 与 DocumentPage 归导出 Web 任务，DocumentEditor 与 clipboard extension 归剪贴板任务。

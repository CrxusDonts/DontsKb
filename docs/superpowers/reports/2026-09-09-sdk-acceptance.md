# SDK 首版验收记录

2026-09-09，独立工作树 `codex/sdk`，基于 `d5b03a8a`。未包含 main 未提交的 UI 修改，未合并、推送、部署或发布 npm。

## 交付

新增 private `@dontskb/sdk`，提供 Node.js / ESM 入口、文档/搜索、会话协调、prepare/preview/commit/resume、journal 与 local/S3 附件流程。公开契约派生自 api-client；api-client 的相对引用补 `.js`，使 NodeNext 类型消费者可解析，不改变 HTTP 契约。根产物检查纳入 SDK。

复核修正了完整 API 地址和会话身份绑定、共享 store 退出隔离、存储等待超时、晚响应失效、跨重试保留未知结果、journal 总时限，以及预先取消造成 Node 未处理 Promise 拒绝的问题。最后一项在独立 Node 产物进程复现并修复，不能仅靠模拟 fetch 测试证明。

## 验证结果

- 全量单元测试无缓存通过：API 370、Web 509、editor 224、api-client 5；SDK 最终增补后 51 项通过。
- 全量类型检查通过；最终 SDK 改动另行重跑源码及测试类型检查。
- 全量强制构建通过；最后 SDK 修复重新构建。
- `test:artifact:built`：API 4 项、SDK 独立 Node 1 项及 NodeNext 消费者类型检查通过。
- `test:backup` 23 项、`test:tooling` 38 项通过。
- 独立代码审查复核通过；`git diff --check` 通过。

初次同时启动 test/check/build 的高并发检查有一个既有 DocumentController 用例意外返回 403；该文件独立 32 项与随后按默认并发执行的全量 API 370 项均通过。未复现确切原因，也未为此修改后端或降低断言。Web 测试有现有 React act 提示，Web 构建有 bundle 大小提示。

## 真实存储验收

最后构建产物分别运行独立 PostgreSQL + local 和 PostgreSQL + MinIO：

- 搜索、读取块、上传新图片、替换段落与图片，预览不写入。
- 丢弃一次已经成功提交的响应，再以原键原载荷自动重试。
- 退出原实例，重新登录的新实例从文件恢复同一 envelope。
- 两种存储最终 revision 均为 2，持久提交回执均为 1。历史为 initial/revision 1、before-change/revision 1、change/revision 2，没有重复变更快照。
- MinIO 额外验证上传下载字节一致、匿名对象请求、条件 PUT 成功响应丢失后 412 安全完成、图表 preview 失败后复用 source。

使用随机测试数据库与私有临时目录，未访问生产 R2 或日常数据库。自己启动的 API 已退出，临时 MinIO 已删除；测试数据库与私有诊断目录保留。复现命令见 [SDK 集成验证](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/packages/sdk/tests/integration/README.md)。

## 保留边界

Web 会话、草稿、自动保存和 UI 不迁移；本轮未重跑浏览器、中文输入法或 Web 草稿交互专项。没有内置多进程 SessionStore 实现；调用者必须提供持久写和进程间锁。图表任务仅在内存中恢复，不能跨进程重新签发未完成的 S3 grant；资源仍受服务端孤立资源宽限策略约束。真实 R2、生产部署和 npm 发布不在本轮验收范围。

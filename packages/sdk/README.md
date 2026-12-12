# TypeScript SDK（`@dontskb/sdk`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [@dontskb/api-client](../api-client/README.md) · [CLI 说明](../../docs/cli.md)

> 面向浏览器和 Node.js（`>=22.22`）的 DontsApp 通用 SDK。它在 `@dontskb/api-client` 之上封装了设备授权、会话存储、知识库读写与块级编辑、收集箱、私有附件和工作区导入导出，供 CLI、浏览器扩展以及你自己的自动化脚本调用。

## 常用命令

在仓库根目录执行：

```bash
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/sdk check
corepack pnpm --filter @dontskb/sdk test
corepack pnpm --filter @dontskb/sdk test:artifact
```

## 基本用法与模块范围

```ts
import { createClient } from '@dontskb/sdk';

const kb = createClient({ baseUrl: 'http://localhost:8080' });

// 方式一：账号密码登录（密码只放请求体，不进 URL）
await kb.auth.login({ username: 'owner', password });

// 方式二：设备授权（只向用户展示 verificationUriComplete 和 userCode，不要输出 deviceCode）
const grant = await kb.auth.device.start('我的脚本');
const user = await kb.auth.device.awaitApproval(grant, { signal });

// 读取并按最新修订号保存文档
const doc = await kb.documents.get(documentId);
await kb.documents.save(doc.id, {
  baseRevision: doc.revision,
  title: doc.title,
  content: doc.content,
});
```

SDK 提供的封装按领域划分：

- `auth`：账号登录、设备授权（`start`、`pollOnce`、`awaitApproval`）与登出撤销。
- `documents` / `content` / `edits`：文档增删改查、目录树、软删恢复、历史检查点与回滚、Markdown 交换、文档关系，以及有界阅读、单块读取和结构化编辑的预览提交。
- `captures`：收集箱能力，涵盖幂等创建、接收浏览器扩展直传的 `clientSnapshot`、游标分页与随机漫步浏览、置顶归档、双源标签、追记时间线、刷新网页快照、重跑 AI 理解与一键转正。
- `assets` / `exchange`：私有附件上传、元数据查询、原字节下载，以及工作区导入预览/确认和单页或子树 ZIP 导出。
- 通用逃生舱：尚未单独封装的公开接口（例如标签、导航、账号偏好、博客发布和工作区活动）可以通过 `kb.call(api => ...)` 调用，享受完整的 OpenAPI 类型推导和响应解包；需要访问底层带鉴权客户端时使用 `kb.api`。

## 把提交回执与预览对应起来

给定已读文章的 `documentId` 和编辑计划 `plan`，先查看变化范围，再用同一份计划和预览提交。

```ts
const preview = await client.edits.preview(documentId, plan);
// 核对 preview.title、changedBlockIds、changedBlockCount 和 warnings 后提交。
const receipt = await client.edits.commit(documentId, { plan, preview });
```

`commit` 的 SDK 入参从 `{ plan, digest }` 改为 `{ plan, preview }`。SDK 从预览中取出摘要，HTTP 请求体仍为 `{ plan, digest }`。预览与操作不符时在本地返回 `invalid_input`。提交后如果回执的文章、操作号、修订、结果哈希或变化清单不符，SDK 抛出 `unknown_outcome`。保留原计划与原预览，按同一操作号核对或重试。若 `replayed` 为真，拿到的是首次保存时的回执。

## 核心约定与边界

- 30 天滑动会话：后端签发 30 天滑动续期的 opaque Bearer，没有 JWT 或独立刷新接口；请求返回 `401` 时 SDK 会立刻清除本地令牌，不再尝试刷新。设备授权轮询遵守 5 秒下限及 `pending`/`slow_down`/`Retry-After`，退出操作会丢弃迟到的授权结果。
- 持久化会话存储：默认会话只保存在内存中。如果需要跨重启保留，请传入自定义的 `SessionStore`，使用独立命名空间（记录含 `java-opaque-v1` 标识、服务 origin、opaque token、过期时间与用户信息，不存密码）、`0600` 文件权限或扩展受信任存储、原子写入和排他锁。origin 不一致的会话不会被复用或覆盖，日志中严禁打印令牌或 `deviceCode`。
- 写请求与附件边界：SDK 不会自动重发写请求。创建文档或将收集卡片转正时，只有首次分别携带 `operationId` 或 `clientOperationId` 才能在结果未知时原样重试。转正重试须保留原卡片、标题、父页面与位置参数，返回首次创建回执。未传操作号时先核对目标。收集创建和导入确认也应复用原操作号与输入。正文保存必须携带最新 `baseRevision`。私有附件原字节只能通过同源鉴权接口获取，请求不带 Cookie 并拒绝重定向；异常通过 `SdkError` 返回 `status` 和 `code`，不拼接正文或凭据。
- 个人 Agent 边界：个人 AI Agent 由 `backend/` Java 服务端统一运行并按账号模型配置开启，本 SDK 专注知识库和收集箱协议，不内嵌 Agent 运行时。

## 相关文档

- [CLI 完整说明](../../docs/cli.md)
- [收集 API 契约](../../docs/captures-api.md)
- [文档变更 API](../../docs/content-changes-api.md)
- [附件 API](../../docs/assets-api.md)

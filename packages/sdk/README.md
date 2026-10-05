# @dontskb/sdk

面向 Node.js >=22.22 的 TypeScript / ESM 客户端，供仓库内脚本、`dontskb` CLI 和外部 Agent 使用。包为 private，无需发布 npm。运行时构建只包含 HTTP 客户端与 SDK，不加载 React、编辑器、NestJS 或数据库。

## 使用

在工作区消费者中添加 `"@dontskb/sdk": "workspace:*"`，执行 `corepack pnpm install`，然后 `corepack pnpm --filter @dontskb/sdk build`。包入口读取 `dist`；修改 SDK 后需要重新构建。

```ts
import { createDontsKbClient } from '@dontskb/sdk';

const kb = createDontsKbClient({
  baseUrl: process.env.KB_URL!, // 例如 https://kb.ddonts.com，不附加 /api/v1
  timeoutMs: 30_000,
});
await kb.auth.login({ email: process.env.KB_EMAIL!, password: process.env.KB_PASSWORD! });
const hits = await kb.search.query({ q: '部署', limit: 20 });
const saved = await kb.captures.create({
  clientOperationId: crypto.randomUUID(),
  rawText: 'https://example.com/article',
  sourceUrl: 'https://example.com/article',
  source: 'cli',
  note: '稍后阅读',
});
const capture = await kb.captures.get(saved.captureId);
const document = await kb.documents.get(documentId);
const blocks = await kb.documents.blocks(document.id);
const prepared = await kb.changes.prepare({
  documentId: document.id,
  baseRevision: document.revision,
  operations: [{ type: 'replaceBlockContent', blockId, content: [{ type: 'text', text: '新的段落内容' }] }],
});
const preview = await kb.changes.preview(prepared);
// 调用者决定是否提交，可展示 preview.summary（旧回执可能没有 summary）。
const result = await kb.changes.commit(prepared);
```

文档标识和 blockId 由读取结果取得，内容形状复用生成契约，最终内容校验与授权由服务端负责。SDK 保留日期字符串、cursor、修订号及服务器响应结构。完整可运行示例见 [examples/edit-title.mjs](examples/edit-title.mjs)。

## 方法与边界

- `auth.login / me / identity / logout`：登录、验证身份、读取已知身份和退出。
- `documents.get / tree / blocks / create / move / trash / restore / listVersions / getVersion`：文档与历史访问；创建、移动和回收站操作不会自动重试。
- `search.query`：搜索与分页。
- `captures.create / list / get / update / trash / restore`：创建、浏览和维护收集卡片；列表支持 cursor、来源、类型和回收站筛选。
- `changes.prepare / restore / preview / commit / resume`：冻结请求、校验已保存请求、预览与幂等提交。
- `assets.upload / download / createDiagramUpload`：上传、下载字节及可继续的图表资源准备。

Web 的会话、跨标签页协调、IndexedDB 草稿、自动保存和编辑器生命周期继续由 Web 管理。CLI 在独立的 `apps/cli` 中组合 SDK、文件输入、设备授权和本地凭据；SDK 本身不包含命令解析、Agent 运行时、离线编辑器校验、权限扩展或磁盘凭据管理。

## 可恢复提交

`prepare` 是异步本地操作，不需要网络往返：优先使用内存身份，否则读取持久会话记录（与刷新所用的身份一致），因此新进程可直接准备或重放已保存的变更。返回值复制并冻结请求，绑定完整 baseUrl、用户、工作区、文档、修订、请求版本、一次生成的幂等键和摘要。

将 `PreparedChange` 序列化保存后，可使用 `changes.resume(JSON.parse(saved))` 重放。摘要用于检测误修改，不是安全签名；请求可能包含正文，应按知识库数据保护保存位置。摘要不包含凭据，但 SDK 不会替调用者清洗自行写入正文的敏感内容。

可注入 `journal: { save(prepared), markSucceeded(prepared, result) }`：SDK 在总时限内等待 save；失败、超时或取消时不发送。远端成功而 markSucceeded 失败会抛 `ChangeJournalError`，其中 `outcome === 'succeeded'` 且 `result` 保留成功回执。此时可修复本地 journal，或继续使用原请求重放，不能换新键再做一次修改。

`resume` 不会修改 baseRevision 或生成新键。重放回执可能对应旧修订，不能当作当前快照；需要当前状态时重新 `documents.get`。冲突需由调用者重新读取和决定如何处理。

## 会话存储

默认凭据只在内存。需要持久化时注入 `SessionStore`：`read / write / clear / withExclusiveLock`。刷新凭据属于机密；访问 token 和密码不应写盘。每份 store 绑定完整服务地址与验证后的身份。

`withExclusiveLock` 必须覆盖读取、刷新和写入；多个进程共享 store 时必须提供真正的进程间锁。`write` 必须原子且持久，成功后才可返回。SDK 不内置文件存储，也不把普通进程内 Promise 锁宣称为多进程锁。

刷新前先持久化 recovery marker。响应丢失、崩溃或新凭据保存失败后，停止重用旧刷新凭据，返回 `session_recovery_required`，需重新登录。单个等待者取消不取消共享刷新。退出立即取消本实例在途操作；远端撤销失败仍会报错。若刷新响应丢失，新凭据不可知，无法用它主动撤销远端会话，该会话按服务器期限过期。

## 重试与错误

每次业务调用默认总时限 30 秒，可传 `signal` 取消。读取、搜索和预览最多额外尝试两次；卡片创建使用调用方提供的 `clientOperationId` 并以同一载荷幂等重试，调用方重放时也必须保留同一操作 ID 和载荷；卡片更新、移入回收站和恢复不自动重试。changes 只用原键和原载荷重试。所有重试都尊重 Retry-After 秒数或 HTTP 日期，并受总时限限制。401 最多协调刷新并重试一次；403 不刷新。

按 `SdkError.kind` 分支，勿匹配 message：

| kind | 调用者处理 |
| --- | --- |
| `revision_conflict` / `idempotency_conflict` | 检查冲突，重新读取；不自动覆盖 |
| `unknown_outcome` | 写入可能已成功；changes 用原 PreparedChange resume，其他写入先查询核实；reason 可说明末次失败原因 |
| `session_required` / `session_recovery_required` | 验证身份或重新登录 |
| `timeout` / `abort` / `transport` | 读取未完成；按用户意愿重试 |
| `http` | 检查 status/code/operationIndex/blockId/issues |
| `journal` | 查看 ChangeJournalError.outcome，区分未发送和已成功 |
| `invalid_input` | 修正参数、目标身份或已保存请求 |

错误不会附带原始 fetch 异常、请求头或完整响应体。自定义 fetch 可接触凭据，属于可信依赖，调用者不要在其中记录 Authorization 或签名 URL。

## 附件

```ts
const asset = await kb.assets.upload({ filename: 'image.png', mimeType: 'image/png', bytes });
const downloaded = await kb.assets.download(asset.id); // Uint8Array
const task = kb.assets.createDiagramUpload({ source: sourceFile, preview: previewFile });
const pair = await task.run();
// source 成功而 preview 失败时，再执行同一个 task.run() 会复用 source。
```

首版接收 Uint8Array 或 Blob，不接收不可重放的 stream。local multipart 与申请 S3 grant 没有幂等键，结果未知时不盲目重传；已知 grant 的条件 PUT 和完成请求可有界重试。对象存储请求使用独立字节 fetch、omit credentials 和禁止重定向，不携带应用认证。URL 只留在内存。

图表任务仅在当前实例、当前会话内保留成功资源。跨进程恢复任意未完成 PUT 尚无重新签发 grant 的服务端接口，因此不承诺该能力。准备任务也不会为附件建立服务端保留引用；超过 24 小时孤立资源宽限的离线任务需重新核实资源仍存在。资源都就绪后用 changes 的 replaceImage/replaceDiagram 或块操作发布。

## 验证

```bash
corepack pnpm --filter @dontskb/sdk test
corepack pnpm --filter @dontskb/sdk check
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/sdk test:artifact
```

产物验证包含 NodeNext 类型消费者及独立目录的真实 Node 导入。真实 API、PostgreSQL 和 MinIO 的隔离执行方式见 [tests/integration/README.md](tests/integration/README.md)。

## 浏览器收集入口

`@dontskb/sdk/browser` 导出 `createCaptureClient`，共享同一 HTTP 契约、会话与 `captures` 方法，但不加载 Node 专用的同步文档变更日志。浏览器入口通过 `esbuild --platform=browser` 单独打包。

事件驱动宿主可调用 `client.auth.device.pollOnce(grant, { signal })`，每次只请求一次；`AUTHORIZATION_PENDING` / `SLOW_DOWN` 错误由宿主持久调度，宿主负责原始授权的到期时间，不能重建相对期限延长授权。CLI 继续使用 `awaitApproval`。

`SessionStore` 可选实现 `readAccess/writeAccess/clearAccess`，仅用于可信易失存储（扩展 `storage.session`）。普通 session record 仍禁止持久化访问令牌。缓存与当前 refresh record 绑定、在相同 exclusive lock 下读写，过期或被 401 拒绝的 access 不会复用；没有这些方法的宿主行为保持不变。

## HTML 块构造

`htmlBlock({ asset, title, caption?, height?, externalResources? })` 从已确认的 `text/html` 资产构造版本 8 的 `htmlEmbed`，默认说明为空、高度 420、外部资源开启；校验 5 MiB 资产和展示字段边界，不执行源码。构造器不分配 blockId，插入意图仍由服务器编译分配身份。独立页面创建可在传入 `documents.create` 的正式正文中分配稳定 blockId，并提供 `operationId`；调用者必须保留相同初始请求以恢复未知结果。CLI 的 `html create / resume` 已包含文件持久化与身份隔离。

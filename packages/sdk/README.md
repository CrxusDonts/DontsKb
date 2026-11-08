# @dontskb/sdk

根入口 `@dontskb/sdk` 与 `@dontskb/sdk/java` 都导出同一套 Java 客户端。凭据为最长 12 小时的不透明 Bearer，没有 JWT、刷新凭据或 workspaceId。SDK 不认领旧 Nest 会话；CLI 与扩展也使用独立 Java 存储。旧根入口实现、JWT/refresh transport、browser 协议入口与测试已删除；`/java` 路径保留现有客户端导入稳定性，不是第二套后端协议。

```ts
import { createJavaClient } from '@dontskb/sdk/java';

const kb = createJavaClient({ baseUrl: 'http://localhost:8080' });
// 密码只通过请求体发送；也可使用下面的设备授权。
await kb.auth.login({ username: 'alice', password });
const document = await kb.documents.get(documentId);
await kb.documents.save(document.id, {
  baseRevision: document.revision,
  title: document.title,
  content: document.content,
});
```

设备授权：

```ts
const grant = await kb.auth.device.start('我的 CLI');
// 向用户显示 verificationUriComplete 和 userCode，绝不显示 deviceCode。
const user = await kb.auth.device.awaitApproval(grant, { signal });
```

SDK 按五秒下限轮询，尊重 pending、slow_down、共享限流的 Retry-After。拒绝、过期、已消费会明确失败。事件驱动宿主可使用 pollOnce，并持久化自己的截止时间和下一次轮询时刻。退出会阻断迟到的授权结果；401 清除对应令牌，不向旧刷新接口重试。

默认会话仅存于内存。需要重启后继续使用时，提供 `JavaSessionStore`：独立命名空间、0600 文件或可信扩展存储、原子写入，以及跨进程/实例共享的排他锁。记录包含协议标识 java-opaque-v1、服务地址、opaque token、到期时间和真实 user，不包含密码。服务地址不匹配的会话不会被使用或覆盖。日志不得输出记录、token 或 deviceCode。

已封装正文创建/get/save、文档树与移动、软删除/恢复、修订历史/检查点/恢复、Markdown 交换、关系、独立附件绑定、收集 CRUD/归档/关联/批量与生成文档预览确认、全局搜索、私有附件上传/下载、工作区导入导出。剩余公开能力（标签、导航、偏好、发布等）可使用 `kb.call(api => api...)`，参数与返回值由 Java 权威 OpenAPI 生成类型约束并统一解包。`kb.api` 为带 Bearer 的原始 typed client，二进制接口保留媒体协议。

写请求不自动重试。创建正文与收集请冻结 operationId/clientOperationId 后重试；保存必须带最近真实 baseRevision。错误通过 SdkError 返回 status/code，不拼接正文、密码和凭据。私有字节只通过同源鉴权接口，省略 Cookie 并拒绝重定向。

Java入口已提供content.read/block与edits.preview/commit，支持有界读取、原生块、语义计划、候选摘要和持久幂等。CLI的prepare/preview/commit与媒体准备复用此协议；个人 Agent 由 Java 服务端模块负责，生产开关仍关闭，SDK 不嵌入运行时。旧compile/changes协议不兼容，不回退旧服务。

```sh
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/sdk check
corepack pnpm --filter @dontskb/sdk test
corepack pnpm --filter @dontskb/sdk test:artifact
```

# 后端 API 类型客户端（`@dontskb/api-client`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [Java 公开契约](../../backend/docs/contracts.md) · [OpenAPI 规范](../../backend/backend-app/src/main/resources/static/openapi.yaml)

> 从同仓 Java 后端静态 OpenAPI 3.1 契约生成的强类型 HTTP 客户端包。它基于 `openapi-fetch` 提供统一的请求构造、业务响应解包和私有附件上传，Web、SDK、CLI 与浏览器扩展共用这一套传输契约。

## 常用命令

在仓库根目录执行：

```bash
# 从 Java 后端权威 OpenAPI 重新生成镜像和 TypeScript 类型声明
corepack pnpm --filter @dontskb/api-client backend:generate \
  --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"

# 类型检查与单元测试
corepack pnpm --filter @dontskb/api-client check
corepack pnpm --filter @dontskb/api-client test
```

## 导出入口与基本用法

核心导出包括 `createBackendClient`、`backendData`、`parseBackendEnvelope`、`BackendApiError`、`uploadBackendAsset`，以及由 OpenAPI 生成的类型 `BackendPaths`、`BackendComponents`、`BackendOperations`。

```ts
import { backendData, createBackendClient } from '@dontskb/api-client';

const client = createBackendClient({
  baseUrl: 'http://127.0.0.1:8080',
  headers: { Authorization: `Bearer ${token}` },
});

const user = backendData(await client.GET('/api/v1/auth/me'));
```

## 核心约定与边界

- 契约以服务端为准：`backend/backend-app/src/main/resources/static/openapi.yaml` 是唯一契约源。每当 Java 公开接口发生变化，都要重新运行 `backend:generate`，并把更新后的 `backend-openapi.yaml` 与 `src/backend-schema.d.ts` 一并提交，不要手改生成文件。
- 业务信封与二进制例外：普通 JSON 接口统一返回 `{ code, desc, data }`，`backendData` 会同时检查 HTTP 状态码和业务码，失败时抛出 `BackendApiError`。下载私有附件原字节属于二进制例外，直接读取流，不走 `backendData`。
- 单一传输层：全仓 TypeScript 客户端和 Agent 前端均复用本包，避免各自维护请求封装导致契约漂移。

## 相关文档

- [Java 后端公开契约](../../backend/docs/contracts.md)
- [客户端与后端边界](../../docs/client-backend-boundary.md)
- [@dontskb/sdk](../sdk/README.md)

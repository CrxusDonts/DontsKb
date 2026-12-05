# DontsTool 知识库插件

[首页](../README.md) / [文档中心](README.md) / 多端与设计系统

Web 在 `/tool` 路由提供紧凑的独立插件视图（`apps/web/src/features/tool-plugin/`），专门给外部宿主窗口（如 macOS 工具条）嵌入使用。它复用主应用的文章编辑会话、收集工作台和认证客户端，铺设 Native `quiet` 大气背景与 `kb-reading-sheet` 阅读纸面，去掉完整工作区侧栏以节省小窗空间。Flutter 端也在 `apps/flutter_client/lib/features/tool/tool_workspace.dart` 提供对等视图。

普通浏览器同样可以访问 `/tool`。搜索结果、列表与正文内部链接默认在当前窗口内打开文章，返回搜索时保留原关键词；仅在点击「新窗口打开」（或按 `⌘/Ctrl` 点击列表项）时发送原生开窗消息，缺少原生桥接时以新标签页打开。文章窗口只保留返回搜索、新窗口打开、标题、保存状态、编辑区与可折叠版本历史。

## 入口路由与认证边界

| URL | 行为 |
| --- | --- |
| `/tool?mode=search&q=关键词` | 搜索文档；空关键词展示页面树列表，并可直接新建文章 |
| `/tool?mode=editor&documentId=ID&blockId=BLOCK` | 直接编辑指定文章，可选定位至目标 `blockId` |
| `/tool?mode=inbox` | 紧凑收集箱工作台（视图/类型切换、瀑布流/时间流与阅读详情），站内文章链接在当前窗打开 |
| `/tool?mode=capture` | 快速收集弹窗，复用本机草稿、附件上传与未知写入结果重试 |

`documentId`、`q` 与 `blockId` 均可省略。URL 中绝不传递认证令牌或待收集原文。认证统一沿用 Java 后端签发的不透明 Bearer 会话（默认 30 天有效期，剩余不足 15 天自动滑动续期；无 JWT 或刷新令牌接口），Web 使用绑定当前 origin 的会话存储；多个 `WKWebView` 窗口由原生宿主共享同一 `WKWebsiteDataStore`。

## WKWebView 原生桥接协议 v1

Web 通过 `window.webkit.messageHandlers.dontsTool.postMessage` 向宿主发送固定结构的事件。原生宿主必须校验来源 origin 与 main frame，仅接受下列白名单消息：

```ts
{ type: 'ready', version: 1 }
{ type: 'title', title: string }
{ type: 'appearance', scheme: 'light' | 'dark' }
{ type: 'openDocument', documentId: string, title?: string, blockId?: string }
{ type: 'authChanged' }
```

- `ready` 表示 `window.dontsToolPlugin.request` 已就绪（包含未登录状态）。
- `authChanged` 不携带凭据；宿主可据此重载隐藏的搜索桥接页以同步登录状态，不应因此重载其他打开中的编辑器窗口。
- `appearance` 在 `ready` 后与主题切换时报告实际 `light` / `dark` 外观，供宿主同步原生窗口标题栏明暗模式。

原生宿主通过 main-frame JavaScript 调用异步 RPC：

```ts
await window.dontsToolPlugin.request({ type: 'search', query: string })
// 返回 { authenticated: boolean, items: [{ id, title, excerpt? }] }，最多 8 条

await window.dontsToolPlugin.request({ type: 'prepareClose', lock?: boolean })
// 返回 { canClose: boolean }

await window.dontsToolPlugin.request({ type: 'resumeInteraction' })
// 返回 { resumed: true }

await window.dontsToolPlugin.request({ type: 'prefillCapture', text: string })
// 返回 { applied: boolean }
```

### 关闭保护与预填收集约束

- **搜索隔离**：`search` 只返回当前账号的公开文档展示字段；请求期间若退出登录，过期响应会被丢弃并返回空结果。网络失败拒绝 Promise，宿主提示重试。
- **多窗口退出锁定**：应用退出检查多个窗口时传入 `lock: true`；仅当全部离页守卫放行后，Web 才锁定当前文档输入。若任一窗口阻止退出，宿主必须对其余已检查窗口调用 `resumeInteraction` 恢复交互，并使旧关闭事务失效。
- **窗口销毁前提**：销毁窗口前必须等待 `prepareClose` 返回 `canClose: true`，该流程会执行文章保存冲刷、收集上传/草稿及待确认预填文本保护。宿主不得以超时或 RPC 异常作为允许销毁窗口的依据。
- **收集预填（`prefillCapture`）**：仅接受不超过 20,000 个 UTF-16 码元的非空文本；未登录或已有未确认预填文本时返回 `applied: false`，宿主应保留文本并在登录完成后的 `ready` / `authChanged` 重试。返回 `applied: true` 仅将文本置入页面待确认队列，需由用户点击确认追加到收集草稿，不会覆盖已有输入或自动提交。

## 验证范围与上限边界

- **Web 单元测试**：`apps/web/tests/unit/features/tool-plugin/protocol.test.ts`、`tool-bridge.test.tsx` 与 `tool-page.test.tsx`，覆盖协议白名单、未登录搜索、多窗口关闭锁定与恢复、外观事件、预填队列与离页守卫。
- **Flutter 单元测试**：`apps/flutter_client/test/features/tool/tool_workspace_test.dart`。
- **真机与宿主边界**：单元测试与浏览器自动化不替代物理中文输入法、真实 macOS `WKWebView` 宿主及多窗口 `WKWebsiteDataStore` 联调验收。

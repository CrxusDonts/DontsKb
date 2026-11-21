# DontsTool 知识库插件

Web 在 `/tool` 提供紧凑独立窗口，复用现有文章编辑控制器、收集工作台、收集草稿与认证客户端。此入口不挂载完整工作区侧栏。普通浏览器也可以打开。搜索结果、列表与正文内部链接默认在当前 `/tool` 窗口打开文章；返回搜索会保留原关键词。只有明确点击“新窗口打开”（列表也支持 Command/Ctrl 点击）才发送 Native 开窗事件，没有 Native bridge 时打开新的紧凑浏览器标签。文章窗口只保留返回搜索、新窗口打开、标题、保存状态与编辑操作，不重复显示首页导航或 DontsKb 品牌。

## 入口

| URL | 行为 |
| --- | --- |
| `/tool?mode=search&q=关键词` | 搜索文章；空关键词列出文章，可以新建 |
| `/tool?mode=editor&documentId=ID&blockId=BLOCK` | 直接编辑文章，可定位块 |
| `/tool?mode=inbox` | 收集箱工作台（视图/类型快速切换、瀑布流/时间流与灯箱详情），支持当前窗口展开卡片与站内文章跳转 |
| `/tool?mode=capture` | 快速收集，复用本机草稿、上传与未知写入结果重试 |

`documentId`、`q` 和 `blockId` 均可省略。URL 中不传递 access token、refresh token 或待收集原文。登录沿用现有登录表单，并返回工具入口。Bearer JWT 仍只驻留内存，刷新凭据沿用同源 Web 存储；多个 WKWebView 由 Native 使用同一个 WKWebsiteDataStore。

## Native bridge v1

Web 通过 `window.webkit.messageHandlers.dontsTool.postMessage` 发送以下对象。Native 必须检查来源 origin 和 main frame，仅接受固定事件及字段。插件不使用 Tauri bridge。

```ts
{ type: 'ready', version: 1 }
{ type: 'title', title: string }
{ type: 'appearance', scheme: 'light' | 'dark' }
{ type: 'openDocument', documentId: string, title?: string, blockId?: string }
{ type: 'authChanged' }
```

`ready` 表示 `window.dontsToolPlugin.request` 已安装，包括未登录状态。`authChanged` 不包含凭据；宿主可重载隐藏搜索桥接页，让它采用新的登录边界。不要因此重载其他打开的编辑器。可选 `appearance` 在 `ready` 后报告实际 `html[data-theme]`，并在该主题 token 变化时再次发送；Native 将对应窗口的 appearance 设为 light/dark，使标题栏与 Web 使用同一明暗模式。事件不改变 v1 握手，也不包含凭据。

宿主通过 main-frame JavaScript 调用以下异步 RPC：

```ts
await window.dontsToolPlugin.request({ type: 'search', query: string })
// { authenticated: boolean, items: [{ id, title, excerpt? }] }，最多 8 条

await window.dontsToolPlugin.request({ type: 'prepareClose' })
// 应用退出时可加 lock: true
// { canClose: boolean }

await window.dontsToolPlugin.request({ type: 'resumeInteraction' })
// { resumed: true }

await window.dontsToolPlugin.request({ type: 'prefillCapture', text: string })
// { applied: boolean }
```

搜索只返回公开的文章展示字段；退出登录或搜索期间身份变更会清除过期结果。搜索 RPC 的网络失败会拒绝 Promise，宿主应展示错误并允许重试。

应用退出检查多个窗口时，传入 `lock: true`；只有所有 guard 同意后，Web 才会在返回前锁定整个 document，避免已检查窗口继续输入。任一窗口拒绝退出，宿主必须对所有已检查窗口调用 `resumeInteraction` 恢复交互。单窗口关闭或重新加载可以省略 `lock`。检查期间工具表面和已打开的收集弹窗暂时锁定，新建的离开确认对话框仍可交互。`resumeInteraction` 会使尚未完成的旧关闭事务失效，迟到的 guard 结果不会重新锁定页面；同一事务的重复关闭请求共享检查。

销毁窗口前必须等待 `prepareClose` 的 `canClose: true`。它执行现有文章 flush/checkpoint、收集上传/草稿及工作台未知操作保护；任何拒绝、异常或异步确认期间新挂载的 guard 都阻止关闭。收集确认对话框中的“继续收集”保留窗口和草稿。宿主不得以超时或 RPC 错误作为允许销毁的依据。

`prefillCapture` 只接受不超过 20,000 个 UTF-16 码元的非空文本；已存在待确认文本或未登录时返回 `applied: false`。宿主应保留文本，在登录完成后的 `ready`/`authChanged` 再尝试。`applied: true` 表示文本进入当前页面的待确认队列；用户必须点击“追加到收集内容”才会追加到草稿，不覆盖已有文字，不自动提交。关闭窗口或主动退出登录时，尚未进入草稿的队列均会询问是否放弃。所有服务端写入继续使用现有幂等操作与未知结果核实机制。当前窗口中的文章跳转同样保留文章草稿、收集操作和待确认文本的离开保护；拒绝离开时保留原编辑器。已由正文链接确认的放弃操作不会在路由层重复询问。

## 验证与上线边界

隔离 E2E 在 Vite 上拦截全部 `/api/**` 请求，使用虚构凭据和内存回执，不连接日常数据库或生产 API。`tests/e2e/tool-plugin.spec.ts` 覆盖未登录桥接、默认同窗和显式新窗、返回搜索保留关键词、文章无完整导航、草稿拒绝链接跳转与单次明确放弃、待确认文本保护、紧凑编辑器焦点/标题正文保存/关闭 flush、收集预填与关闭拒绝，以及收集卡片停留工具入口；另在 900×640 的 light/dark 模式保存搜索和编辑器截图。桥接单元测试验证初始与主题变化的 appearance 事件。离线、冲突与本地存储失败会直接显示保存说明，区分已持久化草稿和仍需保持窗口打开的修改。原有编辑器与收集测试继续验证冲突、上传、草稿和未知写入结果重试。

本地实现不会使生产域名立即提供 `/tool`。宿主连接线上知识库前，需要单独授权提交、推送与部署这份 DontsKb Web 变更，并验证对应部署 SHA 与实际桥接行为。WebKit 自动化不代表物理中文输入法、真实 WKWebView 或多窗口 WKWebsiteDataStore 验收。

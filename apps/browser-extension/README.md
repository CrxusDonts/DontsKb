# 浏览器扩展（`@dontskb/browser-extension`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [收集卡片](../../docs/capture-cards.md)

> 面向 Chromium 浏览器的 Manifest V3 收集扩展（最低 Chrome 120，当前版本 `0.1.6`）。完成设备授权后，你可以一键把当前网页的正文快照、选中文字、备注和标签收入自托管的 DontsApp 收集箱；网络不稳定时内容会暂存在本地队列，待恢复后继续发送。

## 常用命令

从干净检出首次执行时，先构建 `@dontskb/sdk`：

```bash
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/browser-extension build
corepack pnpm --filter @dontskb/browser-extension check
corepack pnpm --filter @dontskb/browser-extension test
corepack pnpm --filter @dontskb/browser-extension test:artifact
corepack pnpm --filter @dontskb/browser-extension test:e2e
```

## 安装、更新与本地加载

### 安装正式包（v0.1.6）

1. 从 [0.1.6 正式版](https://github.com/CrxusDonts/DontsKb/releases/tag/browser-extension-v0.1.6)（或 GitHub **Actions → Distribute browser extension**）下载扩展 ZIP 和同名 `.sha256` 文件，在下载目录核对校验和：

```bash
# macOS
shasum -a 256 -c dontskb-browser-extension-v0.1.6.zip.sha256
# Linux
sha256sum -c dontskb-browser-extension-v0.1.6.zip.sha256
```

2. 把 ZIP 解压到一个不会被系统清理的固定目录，确认 `manifest.json` 直接位于该目录根部。
3. 打开 `chrome://extensions`，开启右上角 **开发者模式**，点击 **加载已解压的扩展程序** 并选择该目录（本地开发时选择 `apps/browser-extension/dist`）。
4. 点开 **DontsApp 收集箱**，填写自托管实例的 HTTPS 首页 origin（例如 `https://kb.example.com`，不要带 `/api`），同意站点访问权限后在弹出的页面完成设备授权。

### 手动更新

下载新版本 ZIP 并校验通过后，直接覆盖解压到原来的固定目录，再在 `chrome://extensions` 点击 **重新加载**。不要删除重装或更换目录，这样才能保留扩展身份、已有会话和未发出的收集队列。如果浏览器在更新后收回了站点权限，打开弹窗点击 **重新允许访问** 即可。

## 安全设计与边界

- 权限按需申请：Manifest 仅声明 `activeTab`、`contextMenus`、`scripting`、`storage`、`alarms` 与可选站点权限，不包含 `<all_urls>`、静态站点权限或常驻 content script。点击连接时，扩展只向浏览器申请你所填服务器的精确 `origin/*`。
- 地址与同源要求：正式环境要求 API 与设备授权页位于同一 HTTPS origin；本地开发允许 `localhost` 或 loopback HTTP，其余明文 HTTP 地址会被直接拒绝。
- 会话与离线队列：后台 Service Worker 独占 `@dontskb/sdk` 客户端，并将 `storage.local` 限制为 `TRUSTED_CONTEXTS`。30 天滑动续期的 opaque 设备会话（无独立刷新凭据、不写入 `storage.sync`）与待发队列都存在 `dontskb.java.v1.*` 命名空间下，且队列严格绑定服务器与账号。所有状态读写与发送由 Chrome Web Locks 串行化；队列最多保留 200 条记录，遇到未知网络结果最多自动重试 3 次，退出登录时会撤销服务端会话并保留尚未发送的收集内容。
- 网页快照边界：只有在你主动打开弹窗或触发右键选区菜单时，扩展才读取当前页面公开可见 DOM 的元信息与主文 Markdown（上限 100,000 字符），连同作者、封面 URL、初始追记和标签一并提交给后端收集箱。导航栏、页眉页脚、侧栏、表单输入、脚本、SVG、Cookie 与页面存储都不会被采集。
- 图标与测试边界：16/32/48/128 PNG 图标与工作区 Native 品牌图标保持一致。Playwright E2E 在受控内存 HTTP fixture 下覆盖弹窗、Service Worker 和快照队列，工具栏点击与系统右键手势仍需在桌面浏览器人工核验。

## 相关文档

- [收集卡片使用与设计](../../docs/capture-cards.md)
- [收集 API 契约](../../docs/captures-api.md)
- [@dontskb/sdk](../../packages/sdk/README.md)
- [测试与环境说明](../../docs/testing-and-environments.md)

# 桌面端加载远端 Web Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

实施状态：已在当前会话实现并完成本地验证；实际路径、必要调整和未验收边界见[验收报告](../reports/2026-10-11-desktop-remote-web.md)。以下保留执行前的原始步骤清单。

**Goal:** 客户端直接加载线上工作区，普通前端迭代随 Web 部署生效，保留原生能力和保存保护。

**Architecture:** 一个线上 Web 构建通过 `isTauri()` 选择平台，原生壳加载构建时固定的服务 origin。壳只内嵌最小启动/失败页，通过精确来源的 capability 和版本化桥接提供原生能力。前端更新在下次打开或主动安全刷新时生效。

**Tech Stack:** Tauri 2.11.5、Rust 1.97.1、React 19、Vite 8.2.2、TypeScript、Caddy 2.10.2、Vitest、Playwright。

**Spec:** [桌面端远端 Web 设计](../specs/2026-10-11-desktop-remote-web-design.md)。执行前阅读本计划与设计。

## Global Constraints

- 使用 `corepack pnpm`，Node >=22.22，macOS 最低 14.4，前端编译目标 `safari17.4`。
- 默认 origin 为 `https://kb.ddonts.com`；同一个 `DONTSKB_DESKTOP_API_ORIGIN` 决定 API、线上页面及远端 capability，Release 仅允许裸 HTTPS origin。
- **不做迁移**：旧本地 origin 下的草稿、附件和偏好不导出、不复制、不删除；保留现有 Keychain 按服务 origin 读取行为。
- JWT 仅驻留内存；刷新凭据留在 Keychain；不回退浏览器凭据存储；非 API 请求不附加应用 Authorization，原生 HTTP 不跟随重定向。
- 不引入 Service Worker、后台强制刷新、第二份线上桌面前端或完整离线冷启动能力。
- 原生壳保留签名整包更新。此计划不执行发布、生产部署、标签或版本号提升；首次壳版本号由发布阶段统一决定。
- 开始执行前重新检查状态、相关差异和附属 AGENTS.md。当前存在博客发布修改；不覆盖、不暂存或格式化这些修改。隔离工作区在执行阶段按 using-git-worktrees 技能处理，不在写计划时创建。
- 当前未授权 Git 提交。每个任务结束检查本次差异；仅用户后续明确授权提交时才做独立中文 Conventional Commit，禁止 `git add .`。
- 原生、浏览器和物理输入法证据分别记录；隔离夹具不使用日常数据库、真实凭据、认证 trace/HAR。保持已有服务和本地产物。

## Review Focus

1. 同一域名的不同端口、子域名、userinfo URL、跨源重定向或嵌入页面不能获得原生权限：任务 1/2 验证导航策略与真实 IPC 拒绝。
2. 网络启动超时后迟到回调不能影响已经就绪或正在编辑的页面：任务 2 验证加载代次与握手状态。
3. 桥接字段缺失、未来协议和 Keychain 拒绝不能静默降级成普通浏览器登录：任务 3 验证启动顺序。
4. 发布删掉旧动态 chunk，且草稿写入失败/上传尚未完成时，用户点击刷新必须先经过保存守卫：任务 4 验证取消、失败和重复点击。
5. 服务器回退和客户端缓存不能把旧入口当最新版、把不存在的 JS 当 HTML，或阻断附件 Blob/嵌入：任务 5/6 使用真实 HTTP 和浏览器验证。

## 文件职责与执行顺序

| 单元 | 主要文件 | 职责 |
| --- | --- | --- |
| 原生契约 | `src-tauri/src/policy.rs`、新 `remote_web.rs` | URL 策略、桥接配置、capability 构造、加载状态 |
| 原生接线 | `src-tauri/src/main.rs`、`build.rs`、capabilities | 命令 ACL、导航、启动及失败处理 |
| 最小壳页面 | 新 `apps/desktop/shell/` | 启动、失败说明、重试和壳升级入口，无业务 UI |
| 前端启动 | `apps/web/src/main.tsx`、新 `platform/bootstrap.ts`、`desktop.ts` | 运行时平台选择、桥接版本检查 |
| 前端刷新 | `desktop-lifecycle.ts`、新 `preload-recovery.ts` | 复用保存守卫，处理失效动态资源 |
| 线上服务 | `apps/web/Caddyfile`、`vite.config.ts` | CSP、入口缓存、静态资源路由和 Safari 目标 |
| 交付接线 | desktop scripts、两份 workflow、`docs/desktop.md` | 打包最小壳及当前操作说明 |

路径表中的 `src-tauri` 均为 `apps/desktop/src-tauri`。任务顺序为 1 → 2 → 3 → 4 → 5 → 6；前五项局部验证后进行第六项的交叉验收。

---

### Task 1: 定义来源策略、原生桥接与权限

**Files:** Modify `apps/desktop/src-tauri/src/policy.rs`, `main.rs`, `build.rs`, `capabilities/main.json`, `capabilities/local-development.json`; Create `apps/desktop/src-tauri/src/remote_web.rs`。测试写在 Rust 对应模块的 `#[cfg(test)]` 中。

**Interfaces:**
- 保留 `policy::api_origin(value: &str, allow_loopback: bool)` 对 API 的现有约束。
- 新增 `RemoteWebConfig::new(api_origin: &str, debug: bool) -> Result<RemoteWebConfig, &'static str>`；字段 `api_origin: String`, `page_origin: String`, `bridge_version: u32`。Release 的 page origin 等于 API origin；显式 Debug 本地 API `http://localhost:3000` 对应 Web `http://localhost:5173`，避免把 API 端口当页面入口。
- 新增 `trusted_page(url: &Url, config: &RemoteWebConfig) -> bool` 和 `remote_capability(config: &RemoteWebConfig) -> tauri::ipc::CapabilityBuilder`；版本常量 `BRIDGE_VERSION: u32 = 1`。固定依赖的 `CapabilityBuilder` 实现 `RuntimeCapability`，可直接传给 `app.add_capability`；不要传 `serde_json::Value`。
- `desktop_config` 响应新增 `bridgeVersion: 1`，保留 `apiOrigin`, `updatesEnabled`, `allowLocalHttp`。

- [ ] **1. 写失败测试：**

```rust
let config = RemoteWebConfig::new("https://kb.ddonts.com", false).unwrap();
assert!(trusted_page(&Url::parse("https://kb.ddonts.com/documents/abc").unwrap(), &config));
for denied in ["https://kb.ddonts.com:444/", "https://sub.kb.ddonts.com/", "https://user@kb.ddonts.com/", "http://kb.ddonts.com/", "https://other.test/"] {
    assert!(!trusted_page(&Url::parse(denied).unwrap(), &config));
}
assert!(RemoteWebConfig::new("http://localhost:3000", false).is_err());
assert_eq!(RemoteWebConfig::new("http://localhost:3000", true).unwrap().page_origin, "http://localhost:5173");
assert_eq!(config.bridge_version, 1);
```

另外用 `RuntimeCapability::build()` 检查 capability 的 `remote.urls` 只有 page origin 的精确 URL pattern、`windows` 只有 `main`、`local` 为 false；不能出现站点通配符或本地启动命令。Debug localhost:5173 的远端 capability 才加入既有 loopback API/MinIO 的 HTTP 请求 scopes，Release 只保留 HTTPS scopes。
- [ ] **2. 运行确认失败：** `corepack pnpm --filter @dontskb/desktop desktop:test`，新接口未定义导致失败；确认不是环境问题。
- [ ] **3. 实现契约：** `remote_web.rs` 负责上述纯策略；在 setup 创建主窗口前用 `app.add_capability(...)` 添加由已验证 page origin 构造的 capability。不生成永久配置文件或复制 env 内容。
- [ ] **4. 接入命令 ACL：** `build.rs` 使用 `tauri_build::AppManifest::commands` 列出 `desktop_config`, `read_refresh`, `write_refresh`, `desktop_ready`, `complete_close`, `complete_restart`, `save_file`, `open_external`, `check_update`，以及任务 2 的 `load_workspace`, `shell_status`。按生成的 permission identifier 分配权限：远端不含后两个本地命令；静态 main capability 仅允许 `load_workspace`, `shell_status`, `check_update`, `complete_restart` 及监听更新事件所需权限。所有业务命令验证 main label 与来源；只有更新/重启明确接受本地 shell 来源，并要求现有 update_installed 状态。插件权限由 ACL 校验调用来源；跨源或 sandbox opaque-origin iframe 不获授权。
- [ ] **5. 放行导航：** 正式工作区仅同 page origin；其他合法 HTTP(S) 外链交系统浏览器；userinfo/危险协议直接拒绝。新窗口继续拒绝创建，并处理外链。本地 shell 仅允许 `tauri://localhost/index.html`；开发 shell 仅 localhost:1420，Debug 工作区仅已配置 localhost:5173。
- [ ] **6. 验证并审阅：** `desktop:test` 与 `desktop:check` 均成功；检查生成 ACL/Schema 差异只反映本次 commands；在后续任务 6 中补真实跨源 IPC/iframe/重定向证据。按全局提交边界处理任务差异。

### Task 2: 用最小本地壳启动远端工作区

**Files:** Create `apps/desktop/shell/index.html`, `main.ts`, `style.css`, `vite.config.ts`, `tsconfig.json`; Modify `apps/desktop/package.json`, `pnpm-lock.yaml`, `src-tauri/tauri.conf.json`, `src-tauri/tauri.local.conf.json`, `src-tauri/src/remote_web.rs`, `src-tauri/src/main.rs`。

**Interfaces:**
- `load_workspace(window, app, state) -> Result<(), String>`：只接受本地 main shell 的调用；导航到任务 1 的 page origin。
- `shell_status(window, state) -> Result<ShellStatus, String>`：只接受本地壳；返回 `phase: 'starting' | 'failed'`, `message: String`，无凭据、草稿或任意文件信息。
- `LoadSession` 提供 `begin() -> u64`, `attached(generation: u64)`, `ready(generation: u64)`, `should_fallback(generation: u64) -> bool`。首次受信任 `desktop_config` 调用标记 attached；`desktop_ready` 单独标记 ready。

- [ ] **1. 写加载状态失败测试：** `begin` 返回递增 generation；过期 generation 的 attached/ready/timeout 不影响新会话；attached 后 startup timeout 不再回退本地页面；ready 后所有旧 timeout 无效。未 attached 的 30 秒超时可以回退，失败页不自动循环重试。
- [ ] **2. 运行：** `corepack pnpm --filter @dontskb/desktop desktop:test`，确认新状态测试失败。
- [ ] **3. 实现加载状态与回退：** 启动时显示 shell 并尝试一次远端加载；本地失败页的重试由用户触发。只在当前 generation 未完成首次配置握手时执行 30 秒回退，避免 Keychain 提示等待或已经显示工作区时被 timeout 替换。全页加载开始更新 generation/就绪状态，SPA 路由切换不重置。窗口关闭前复用现有退出状态机，未就绪阶段允许退出。
- [ ] **4. 构建壳页面：** desktop 包新增直接依赖 `@tauri-apps/api: 2.11.1`，开发依赖 `vite: 8.2.2`；脚本 `shell:dev`、`shell:build`、`shell:check`。Vite root 为 shell、输出 `apps/desktop/dist-shell`、目标 `safari17.4`；Tauri before commands 改成 shell 脚本，`frontendDist` 为 `../dist-shell`。不再构建/嵌入 Web 工作区；shell 使用公共 `invoke` 接口，不依赖 `__TAURI_INTERNALS__` 私有函数。
- [ ] **5. 失败页交互：** 文案“暂时无法打开 DontsKb”，给出“重试”“检查更新”及连接失败说明；更新由本地 `check_update` 最小授权处理，监听现有 `desktop:restart-requested` 事件后调用 `complete_restart`，仅适用于无编辑会话的 shell。保留签名校验和 update_installed 检查。shell 不读取 Keychain。Debug 本地工作区复用现有 `pnpm dev` 的 5173，shell 自己占 1420，文档说明两个前提。
- [ ] **6. 验证：** `corepack pnpm --filter @dontskb/desktop shell:check`、`shell:build`、`desktop:test`、`desktop:check` 均成功；确认 `dist-shell` 只有启动资源，不含 React/Tiptap 工作区。`corepack pnpm install --lockfile-only` 仅更新新增直接依赖，不升级无关包。按全局提交边界检查差异。

### Task 3: 同一线上 Web 构建运行时初始化桌面平台

**Files:** Create `apps/web/src/platform/bootstrap.ts`, `apps/web/tests/unit/platform/bootstrap.test.ts`, `desktop-bootstrap.test.ts`; Modify `apps/web/src/main.tsx`, `platform/desktop.ts`, `vite.config.ts`, `tests/unit/config/vite-config.test.ts`。

**Interfaces:**
- `bootstrapPlatform(): Promise<(() => Promise<void>) | undefined>` 使用官方 `isTauri()`，浏览器返回 undefined，Tauri 动态加载并调用 `initializeDesktop()`。
- `DesktopBridgeConfig` 类型包含任务 1 的四个字段；`assertCompatibleBridge(config: unknown): asserts config is DesktopBridgeConfig` 接受协议 1 且字段类型正确，否则抛出带“请更新客户端后重试”的错误。
- `initializeDesktop()` 保留 ready 回调接口；新握手校验必须在 `read_refresh`、配置认证平台和导入应用模块之前完成。

- [ ] **1. 写失败测试：** mock 官方 `isTauri` 和桌面模块，断言浏览器没有 native invoke；Tauri 先取得配置、校验、读 Keychain，再配置平台。缺失 `bridgeVersion`、版本 0/2、字段类型错误、Keychain 拒绝均拒绝启动，`read_refresh` 不应在配置错误后发生，认证凭据不得写入 localStorage。
- [ ] **2. 运行：** `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform/bootstrap.test.ts tests/unit/platform/desktop-bootstrap.test.ts tests/unit/config/vite-config.test.ts`；确认对应行为失败。
- [ ] **3. 实现运行时选择：** 移除全部 `__DESKTOP__` 声明/编译分支，main 在应用 import 前完成平台初始化，保留渲染后两次 requestAnimationFrame 的 ready 通知。桥接/认证启动错误显示重试；协议不兼容提供通过 `check_update` 更新壳的按钮，不降级成 web 平台。
- [ ] **4. 调整 Vite：** 普通线上 build 显式 target `safari17.4`；移除依赖 desktop mode 的构建判断。现有开发 API proxy 不改变。配置测试断言 production/development 均没有 `__DESKTOP__`、production target 正确。
- [ ] **5. 验证：** 运行 `vitest run tests/unit/platform tests/unit/features/auth tests/unit/config/vite-config.test.ts`、`corepack pnpm --filter @dontskb/web check`、`corepack pnpm --filter @dontskb/web build`。结果全部通过，普通 dist 含可动态加载的桌面平台，普通浏览器启动仍无原生调用。按全局提交边界检查差异。

### Task 4: 发布后动态资源失效时安全重新加载

**Files:** Modify `apps/web/src/platform/desktop-lifecycle.ts`, `desktop.ts`, `main.tsx`, `tests/unit/platform/desktop-lifecycle.test.ts`; Create `platform/preload-recovery.ts`, `tests/unit/platform/preload-recovery.test.ts`；扩展 `apps/web/tests/e2e/fixtures/departure.tsx` 和 `departure-fixture.spec.ts`。

**Interfaces:**
- `createDesktopLifecycle` 新增可选依赖 `reload: () => Promise<void>`，返回 `reload(): Promise<void>`；close/restart/reload 共用 guard 快照、freeze、pending 状态。只在 guards 通过后调用 `window.location.reload()`，刷新不要求 update_installed。
- `requestDesktopReload(): Promise<void>` 通过初始化时登记的 lifecycle 发起安全刷新；未登记时拒绝执行，不能直接 reload。
- `installPreloadRecovery(deps: { requestReload: () => Promise<void> }): () => void` 仅由 desktop 平台安装；监听 `vite:preloadError`，展示非阻断提示“界面资源已更新，重新加载后继续。”及按钮“保存并重新加载”。

- [ ] **1. 写失败测试：** guard 为 false 时 reload 未调用；guard 抛错/新 guard 在等待中加入时不刷新；重复点击共用 pending；等待时冻结输入，取消后恢复。preloadError 只提示不刷新，主动点击才调用 requestReload，清理函数移除监听和提示；浏览器不安装原生恢复处理。
- [ ] **2. 运行：** `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform/desktop-lifecycle.test.ts tests/unit/platform/preload-recovery.test.ts`，确认新增用例失败。
- [ ] **3. 实现：** 扩展现有 lifecycle 的结束动作，不复制另一套保存守卫。资源失败不清空 React root、不清理草稿、不自动导航；错误通知使用当前状态栏布局与可访问按钮。启动前的 render import 失败仍走 main 的启动错误页。
- [ ] **4. 浏览器夹具：** 增加模拟失效资源及安全刷新入口，沿用真实编辑器/IndexedDB 故障/上传等待控制；断言取消刷新保留输入和 URL，成功刷新前草稿持久化，发布通知不打断中文文本编辑。认证 trace/HAR 保持关闭。
- [ ] **5. 验证：** 定向 Vitest 通过；执行隔离 Vite 5194 后运行 `E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5194 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/departure-fixture.spec.ts --grep 'desktop|reload|resource'`，Chromium/WebKit 通过。只启动/停止本次夹具进程，既有服务不动。

### Task 5: 配置线上 HTML 缓存、静态资源与 CSP

**Files:** Modify `apps/web/Caddyfile`, `apps/web/tests/e2e/desktop-csp.spec.ts`; Create `tests/tooling/web-remote-serving.test.mjs`, `apps/desktop/scripts/remote-serving-smoke.mjs`。

**Interfaces:**
- 静态服务 `/assets/*` 使用独立 handle，缺失文件返回 404；存在的内容哈希资源返回 `Cache-Control: public, max-age=31536000, immutable`。
- 工作区入口和 SPA fallback 返回 `Cache-Control: no-cache`，保持 ETag/Last-Modified 校验；不缓存成 immutable。
- 远端 HTML CSP 由 Caddy header 提供，基于现有 Release CSP 保留 self 脚本、样式、Blob、HTTPS 图片/媒体、IPC、worker 与 diagrams.net frame 能力。Debug CSP 不写入 Release 服务。

- [ ] **1. 配置测试与 HTTP 探针：** tooling 测试检查路由顺序和 CSP；smoke 脚本消费 CLI 参数 `baseURL`，用 fetch 检查 `/`、`/documents/probe`、`/assets/missing.js`、从入口 HTML 解析出的真实 JS 资源。断言前两者为 HTML/no-cache，missing 为 404 且不是 HTML fallback，真实 JS 为正确 MIME/immutable，入口有 CSP。
- [ ] **2. 运行红灯：** `node --test tests/tooling/web-remote-serving.test.mjs`；在只承载本次 dist 的隔离 Caddy 上运行 `node apps/desktop/scripts/remote-serving-smoke.mjs http://127.0.0.1:5195`，确认旧配置不能通过预期。

隔离服务的具体命令（先确认 5195 空闲；保持执行 session，验收后停止本次进程）：

```bash
docker run --rm -p 127.0.0.1:5195:80 --mount "type=bind,source=$PWD/apps/web/dist,target=/srv,readonly" --mount "type=bind,source=$PWD/apps/web/Caddyfile,target=/etc/caddy/Caddyfile,readonly" caddy:2.10.2-alpine
```

- [ ] **3. 实现 Caddy：** 用独立静态资源 handle 和最后的 SPA handle，避免 `try_files` 改写缺失 JS。CSP 保留当前允许的交换图表与附件行为，不扩展脚本源为任意 HTTPS。
- [ ] **4. CSP 浏览器证据：** desktop-csp 测试同时验证 shipped Caddy 的远端 CSP 和本地 shell CSP；用真实浏览器读 Blob、加载测试 worker，并确认不允许的外部 script 被阻止。不要继续只检查 tauri.conf 的本地 CSP 后宣称远端验证通过。
- [ ] **5. 验证：** tooling、隔离 HTTP smoke 与 `E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/desktop-csp.spec.ts` 全部成功。可用已有 Caddy 二进制或本次专用 Docker 容器；端口先确认空闲，不挂生产/日常卷，不重启 Docker Desktop。无运行环境时记录具体缺项，不能用文本测试替代真实服务证据。

### Task 6: 接入打包流程、真实壳验证和文档

**Files:** Modify `.github/workflows/build-desktop.yml`, `.github/workflows/release-desktop.yml`, `docs/desktop.md`, `docs/development.md`；Create `apps/desktop/scripts/remote-web-fixture.mjs`, `apps/desktop/tests/fixtures/remote-web/index.html`, `main.ts`, `tests/tooling/desktop-remote-build.test.mjs`, `docs/superpowers/reports/2026-10-11-desktop-remote-web.md`。fixture 的 main.ts 位于同一 remote-web 目录。如文档导航需要，局部修改 `docs/README.md`。

**Interfaces:**
- 隔离 fixture 的 CLI 为 `node apps/desktop/scripts/remote-web-fixture.mjs --port 5173`，启动失败时不占用替代端口；支持版本 A/B 切换、延迟/失败页面、跨源重定向及未授权 iframe。fixture 使用公共 `@tauri-apps/api`，由 Vite programmatic build 输出到本次独立临时目录，再由 Node HTTP server 提供，不能进入 shell 发行产物。无真实登录凭据/业务 DB。Tauri 真机 IPC 必须用真实桥接，不能将 mock 通过写成权限验收。
- fixture 通过自身 stdin 接受 `A`, `B`, `offline`, `online` 控制页面版本和加载失败；不添加可从业务页面访问的管理 HTTP 接口。默认 A，切 B 后不主动向已经打开的页面发送更新事件。
- 报告分别记录 Web/壳 SHA、命令、结果、壳架构、远端版本 A/B、权限拒绝和未执行项；不记录业务 token 或 Keychain 值。

- [ ] **1. 写构建接线测试：** tooling 测试确认 Tauri 指向 dist-shell，两份 workflow 验证普通 Web build 与 shell:check/build，不再使用 `--mode desktop --outDir dist-desktop`；现有签名公钥、Universal 架构、更新清单、Release 完整上传规则不改变。
- [ ] **2. 运行确认失败：** `node --test tests/tooling/desktop-remote-build.test.mjs`。
- [ ] **3. 更新 workflow：** shared client 验证改为普通 Web 构建、任务 3 的定向测试、shell 检查及原有 Rust/更新清单测试；不触发任何远端 workflow，不改已有发布版本与公开资源。
- [ ] **4. 用同一 Debug 壳验证：** 使用现有 Dev 身份与本地配置，构建 `desktop:local:build`；只在用户未运行这个 Dev app 时启动。fixture A 初始化真实桥接、显示版本标记及无凭据数据；切到 B 后当前页面保持 A，下次安全刷新/退出重开为 B，原生 app 二进制不变。覆盖未授权 origin/iframe IPC 拒绝、重定向外链、断网启动失败/重试、迟到回调、菜单/快捷键、模拟附件原生保存取消、正常退出。fixture 不执行 `read_refresh`，避免触碰真实 Keychain；Keychain 实际登录作为后续明确验收项。
- [ ] **5. 同步现行文档：** desktop 文档改为远端加载，说明服务依赖、同构建浏览器/桌面平台、缓存生效时机、桥接兼容、无数据迁移、旧 origin 草稿不可见、壳升级和本地两进程前提。开发指南只加入相应入口，保留其他任务正在修改的内容。
- [ ] **6. 最终验证：** 局部测试通过后执行一次组合检查：Web platform/auth/config 定向测试及 check/build；shell:check/build；Rust locked check/test；本次两个 tooling 文件及 `node --test apps/desktop/scripts/update-manifest.test.mjs`；任务 4/5 的浏览器证据与真实壳证据。不扩大到数据库集成或无关博客测试，已通过检查仅在新改动影响它时重跑。
- [ ] **7. 差异审查：** `git diff --check`，核对本次文件与原有博客差异；报告实际执行结果。Intel、物理中文输入法、生产 Keychain 登录、正式签名两版本升级未执行时明确列出，不称已完成生产交付。

## 发布阶段的顺序（当前不执行）

上线须先部署支持运行时检测和桥接协议 1 的 Web，再发布第一版远端加载壳。新壳下载安装后才能切换加载方式；旧壳继续使用内嵌工作区，后端兼容性按现有 API 契约保持。上线后普通兼容前端改动只部署 Web；原生功能或破坏性桥接变化继续发壳包。任何生产交付以授权的指定 SHA、Actions、部署 SHA、服务健康和公网 readiness 加代表性行为共同确认。

## 实施方式

建议在当前会话由主 agent 按顺序执行：原生配置、启动状态与前端桥接相互依赖，集中实现更容易控制接口和验证成本。用户也可选择分任务子 agent 实施与独立审查；在用户选择执行方式并评审本计划之前不开始产品代码修改。原始 checkbox 不作为当前验收状态；以验收报告中的实际结果为准。

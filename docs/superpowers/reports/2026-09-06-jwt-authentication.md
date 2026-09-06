# JWT 认证与持久登录发布报告

后续更新：用户确认无历史数据并授权重启/清理后，开发迁移已收敛为新初始基线，旧测试环境已删除，完整 Docker 另行通过验收。以下保留 JWT 阶段的历史结果；当前环境见[开发环境重置报告](2026-09-06-development-environment-reset.md)。

状态：实现、独立审查、真实服务验收和本地 `main` 集成均已完成。功能提交 `bfca1b91` 已从 `40fbcbb4` 快进合并，合并后的无缓存测试、类型、构建、产物、备份逻辑与配置检查全部通过；未推送远端。Docker 容器运行仍未验证。

## 已交付边界

- API 以 HS256、15 分钟访问 JWT 认证业务请求；JWT 只留在客户端内存。每次访问仍检查数据库会话，因此退出可立即使旧 JWT 返回 401。
- 浏览器只在 `dontskb:auth:refresh:v1` 保存 opaque 刷新凭据和固定 30 天到期时间。刷新凭据轮换、摘要入库、可撤销且不延长会话期限；旧凭据重放会撤销整条会话。
- 公开入口是 `/api/v1/auth/login|refresh|logout|me`；旧 Better Auth 公开 Cookie 路由已移除，Cookie-only 请求不能授权，注册保持关闭。认证响应为 `Cache-Control: no-store`。
- 业务客户端与受保护图片/附件共用 authenticated fetch。资源请求携带 Authorization、不携带 Cookie，Blob URL 会清理；附件使用语义按钮触发实际浏览器下载并保留文件名和字节。
- `BETTER_AUTH_SECRET` 与 `JWT_SECRET` 必须分开且至少 32 字节。前者只保留既有密码/bootstrap 兼容边界，后者签名访问 JWT。
- OpenAPI 的访问方案明确为 `bearerFormat: JWT`，刷新/退出方案明确为 `bearerFormat: opaque`，并有生成产物契约测试保护。

## 浏览器真实服务验收

两套服务均使用生产构建模式、Node 22、原生 PostgreSQL 17、独立数据库和资源目录；测试凭据只从未提交的隔离环境读取。Playwright 未启动或重置服务，JWT 未写入控制台日志或报告。

| 引擎 | 环境 | 最终结果 |
| --- | --- | --- |
| Chromium | `http://localhost:5184`；`dontskb_jwt_chromium_retry5_20260906`；独立 `chromium-retry5-assets` | 8/8，1.6 分钟，退出码 0 |
| WebKit | `http://localhost:5185`；`dontskb_jwt_webkit_retry1_20260906`；独立 `webkit-retry1-assets` | 8/8，1.8 分钟，退出码 0 |

最终套件覆盖正常编辑/保存/重载、500 段且超过 100 KiB 的中文文档、离线草稿与冲突副本、页面树/标签/链接/反向链接/搜索、浏览器 Back/Forward 离开检查点，以及当前/历史/恢复后受保护图片和附件。图片响应逐字节比较并检查 Bearer、无 Cookie；附件还比较下载文件名和完整字节。

持久登录用例先确认 storage state 的 Cookie 数组为空，localStorage 只有刷新凭据二元组且不含访问 JWT；随后关闭原 context，只复制 origins 并显式使用空 Cookie 创建新 context。新 context 对私有文档完成真实 refresh 200。退出后页面立即隐藏私有标题和编辑器、清除持久凭据，旧访问 JWT 调用 `/auth/me` 返回 401；再次以退出后的 origins 和空 Cookie 重开仍显示登录页。这里按实际 UI 断言私有内容与凭据消失，不要求退出瞬间跳到某个 URL。

共享登录辅助保留生产节流：只对真实 429 读取 `Retry-After`，最多重试两次，总等待预算 125 秒，并以 Playwright step 展示；401、5xx 和业务写入均不重试。先前真实运行已验证 429/`Retry-After` 分支；最终 line reporter 摘要不展开嵌套 step 或逐项 HTTP 状态，因此不能只凭最终耗时把某一项断言为触发或未触发 429。直接 API 调用从同源受保护业务请求临时观察内存 Bearer，再通过测试专用原生 Node fetch client 逐请求显式设置；client 只接受固定同源 `/api/` 目标、不发送 Cookie、拒绝重定向，并把 transport/JSON 错误替换为静态诊断。没有新增产品 token/global 测试入口。

此外，控制器以独立持久浏览器 profile 实际终止并重启 Chromium/WebKit 进程，均验证重开保持登录、刷新轮换但不滑动 30 天期限、退出后再次重启仍退出。API 进程重启也验证了访问与刷新继续有效；生产 API bundle SHA-256 为 `f8565a020734da2060f0789b857f84ca0f62725da4b0354a91759c79bdb1a639`。

## 失败证据与修正时间线

早期运行保留而未覆盖：导航完成后 Playwright 无法再读登录响应正文，辅助改为从第一个同源受保护业务请求观察临时 Bearer；空页面树的 `<ul>` 会按 CSS 隐藏，登录成功等待改为可见的创建按钮。快速 `goto('/')` 后立即 `reload()` 曾中断已经在服务端完成的刷新轮换，客户端没有收到新凭据，旧凭据再用触发重放撤销；这是设计中的安全边界，正常重开测试先等待恢复完成，并不承诺任意时机强制中断刷新都保持登录。

统一 authenticated fetch 使用流式 `Request` 后，Playwright 的 `postData` 不可读但 PATCH 实际返回 200；保存等待因此改为验证 200 响应中的标题、正文或 revision，而不是弱化持久化结果。随后真实 Chromium 暴露 browser Back 没有创建离开检查点：B 已保存到 revision 3 且含唯一正文，10 秒内没有 `POST /documents/B/versions`，不是版本读取过早。独立修复 `1655f2fc` 在创建 TanStack history 前注册 router-scoped native dispatcher；针对 native Window popstate 顺序的 RED/GREEN、53 个相关测试、check/build、实际 Chromium Back/Forward 与取消/接受 Forward 探针均通过。最终两个引擎的完整检查点用例通过。

第一次修复后 Chromium 全套为 7/8：恢复后的主编辑器附件按钮在 1280 px 抽屉布局下被已打开的 Page context 遮挡，真实点击等待耗尽。测试按用户可见操作折叠面板后仍执行真实语义按钮点击、download 事件、Authorization 和字节断言；单项 1/1（6.5 秒），随后在全新 retry4 环境完成 8/8。资源响应、download、click 与离开检查点均使用明确的 10 秒局部等待，没有 force click 或 CSS 隐藏。

## 完整验证证据

历史修复后，控制器运行 `corepack pnpm exec turbo run test check build --force`：14/14 任务、0 缓存、17.143 秒；API 212、Web 244、editor 57、api-client 4，共 517 个常规测试通过，所有 check/build 通过。Task 3 修改 E2E TypeScript 后又运行 Web：35 文件/244 测试通过，`tsc --noEmit` 通过。

`openapi:generate` 成功生成 JSON 与 TypeScript schema；聚焦元数据契约 1/1 通过。原生 PostgreSQL integration 为 10 文件/31 测试，认证集成为 1 文件/12 测试。生产 Node 产物 2/2，备份逻辑 7/7，工具/Compose 配置 16/16。真实备份恢复通过迁移 `0000`–`0009`：2 个文档、1 链接、1 标签、2 搜索行、1 资源/引用、2 历史版本及 2 个文件与源端精确一致，第二次向非空目标恢复被拒绝。

常规全量输出不是 pristine：当前记录的 React `act(...)` 警告基线包含文档移动/导航以及 `SessionRoot` 等认证组件测试；构建仍提示主 JS chunk 超过 500 kB（约 1,310.76 kB minified / 401.29 kB gzip）；Vitest 还给出 jsdom 环境性能建议。测试虽通过但输出不干净，这些提示没有被屏蔽；本报告不凭现有日志断言它们全部早于 JWT 分支，后续出现的新 warning 仍需单独核对。

Task 3 审查随后发现默认 `trace: 'retain-on-failure'` 会把网络请求完整头写入失败 trace，与“不持久化 JWT”冲突。配置现对 Chromium、WebKit 和 `all` 选择统一解析为 `trace: 'off'`，且不提供 trace/HAR opt-in；失败诊断改为 `screenshot: 'only-on-failure'`、无凭据错误上下文和脱敏 method/path/status。配置回归先以实际值 `retain-on-failure` 对期望 `off` 得到 7/8 RED，再以 8/8 GREEN 证明两引擎关闭 trace 并保留失败截图。该诊断产物设置不改变已通过的业务 E2E 行为，因此未重跑数据库/浏览器全套。

最终审查又确认：即使 trace 已关闭，把 localStorage、Cookie 或 Authorization 原值直接交给 Playwright `expect`，断言失败消息仍可能展开访问或刷新凭据；安装中的 Playwright APIRequest 在闭端口连接失败时也会把传入的 Bearer 写进自身 step 错误，外层 catch 无法可靠抹除。E2E 现统一通过测试专用安全断言检查零 Cookie、刷新存储精确字段、有效到期时间、origins 中无访问 JWT、退出清理和 Bearer/no-Cookie 请求；断言只接收布尔结果与静态诊断，畸形 JSON 也不会把原值带入解析错误。所有直接认证 API 调用已移出 Playwright transport，改用上述原生 client，页面内真实请求仍负责资源与认证头验收。

聚焦回归使用安装中的 Playwright `expect` 和合成 access/refresh/cookie 标记，覆盖合法状态及七类强制断言失败；初次因 helper 尚不存在而 RED，修正后 8/8 GREEN。原生 client 回归通过本机临时 HTTP server 验证 JSON、multipart、Bearer/no-Cookie、状态和 JSON 响应，并覆盖跨源/非 API 目标、重定向、畸形 JSON 与真实闭端口失败；有效 RED 为 client helper 缺失，修正后 6/6 GREEN。两组聚焦合计 14/14，Web check 通过。随后把 access JWT 哨兵放入 origin 字段，确认旧 helper 以“refresh storage 缺失”错误失败，再恢复为对完整 origins 安全序列化后只断言布尔结果；14/14 与 Web check 再次通过，JSON 序列化异常同样只报告静态错误。

控制器在全新独立数据库和资源目录上验证 native transport 完整调用链：Chromium 8/8（1.6 分钟）和 WebKit 8/8（1.8 分钟）均退出 0，日志分别为 `chromium-safe-diagnostics.log`、`webkit-safe-diagnostics.log`。并行强制 `test/check/build` 为 14/14 任务、0 缓存、22.763 秒；API 212、Web 258、editor 57、api-client 4，共 531 个测试通过，所有 check/build 通过，日志为 `full-verify-safe-diagnostics.log`。完整 origins 扫描是其后的断言范围恢复，只改变测试失败判定，未改变 transport 或业务步骤，因此先重跑聚焦 14/14 和 Web check，随后固定提交及合并后均执行无缓存全量检查。该修正未改产品协议；最终独立复审判定两项凭据诊断问题均已解决，无新增 Critical/Important，允许本地合并。

## 本地 main 集成与最终复验

`codex/test-environment-hygiene` 的功能提交 `bfca1b91` 已快进合并到本地 `main`，没有 pull、push 或远端操作。保留开发工作区、其他编辑器工作区、专用数据库和附件。重复生产 Compose/证书配置及无效中间态测试的删除可从 Git 历史恢复，未删除业务数据。

主工作区原有 README 重写单独保存后恢复；冲突按用户新版章节、图表和 ER 图为基础，仅同步 JWT、HTTP Docker、迁移与测试路径。README 仍是未提交修改，不混入功能或收尾提交。原稿备份在 `/private/tmp/dontskb-main-jwt-merge.wJF2jQ/README.before-merge.md`，保留 stash `68b5d56b5e29d015767a861b15688fa3040f184d`；旧未跟踪测试盘点文档移至同目录 `testing-and-environments.untracked-original.md`，可恢复。原 `.pnpm-store/` 保留在原处。

在实际主工作区先执行 Node 22 / pnpm 11.25.0 的 frozen-lockfile 安装，然后运行：

| 合并后验证 | 结果 |
| --- | --- |
| `turbo run test check build --force` | 14/14 任务、0 缓存、22.964 秒；API 212 + Web 258 + editor 57 + client 4 = 531 测试 |
| `test:artifact` | 2/2；实际 Node 产物启动及缺失 JWT 配置拒绝 |
| `test:backup` | 7/7 |
| `test:tooling` | 17/17，包含 Compose 配置及测试目录边界 |

以上命令整体退出码为 0，日志保留在 `/private/tmp/dontskb-jwt-acceptance.Iu6bXn/main-{install,verify,artifact,backup,tooling}.log`。真实 PostgreSQL、双浏览器和备份恢复使用前述隔离环境验收，不把合并后快测冒充外部服务重跑。合并未改变已验收的产品代码；最后收尾仅更新发布状态和保留说明。

## 保留限制

- Docker `/_ping` 在 3 秒内超时；本次只验证 Compose 静态配置，没有容器引擎、镜像构建或完整 Caddy 栈运行声明，也未重启 Docker。
- Chromium/WebKit 自动化和持久进程探针不等于物理 Safari、真实中文输入法或人工长时间写作体验；这些仍需人工验收。
- 375 px 手机宽度下“退出登录”文字会换行；实际操作返回 204 且无横向溢出，独立审查允许作为非阻断外观问题延后。前述 act/chunk/jsdom 警告基线同样保留，未屏蔽或宣称输出完全干净。
- localStorage 中刷新凭据可被同源 XSS 读取，必须继续维持富文本、链接、上传和 CSP/注入边界。多 API 实例还需要共享登录限流状态。
- 若服务端已经轮换刷新凭据但响应永久丢失，客户端重用旧凭据会按设计撤销会话并要求重新登录；不能恢复旧 token 绕过重放保护。
- 专用数据库、资源目录、可用失败日志与工具记录均按诊断要求保留；修正前的 Playwright trace 可能含 Authorization，必须视为敏感文件且不能分享。默认 `test-results` 会被后续运行覆盖，最早两轮只有会话/工具证据，并非每一次失败 trace 都单独归档。没有删除、重置或覆盖日常数据。分支独立审查、本地 main 冲突处理与合并后验证门禁均已完成；本次不代表尚未完成的第四阶段编辑体验已交付。

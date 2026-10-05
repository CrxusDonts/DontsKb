# HTML 功能实施验收记录

日期：2026-10-05。工作树 `/Users/donts/.codex/worktrees/html-content/DontsKb`，分支 `codex/html-content`，基点 `f7042391ee452aaa58642650f3162c3b3e971919`。实现阶段保持未提交；随后用户已授权在验证完成后提交、合并到 `main` 并推送。推送会触发既有自动部署工作流，线上状态应以对应 Actions、deployed-commit 与 readiness 为准。

## 已实现

文件上传与代码粘贴共用对话框；侧栏独立保存为普通页面，正文通过菜单、`/html` 或拖入插入。提供交互预览、只读源码、暂停/重启、展开、下载、替换和高度调整。沿用暖白、墨色和灰绿工作区，移动端切换代码/预览。

版本 8 的 `htmlEmbed` 引用私有不可变资产，Markdown/ZIP 和 CLI 使用共同契约。账号隔离的本地草稿、跨窗口 CAS、上传检查点和创建幂等支持失败恢复。双层 sandbox 与精确声明源限制 HTML 运行范围。

## 本轮实际执行

| 验证 | 结果 |
| --- | --- |
| Editor 单元测试与类型检查 | 27 文件、310 项通过；类型检查通过 |
| API 单元/HTTP 测试与类型检查 | 85 文件、788 项通过；类型检查通过 |
| CLI 测试与 CLI/SDK 类型检查 | 15 文件、153 项通过；类型检查通过 |
| 最终完整 Web 测试 | 111 文件、848 项通过 |
| 最终 Web 构建 | 类型检查和生产构建通过；已有大 chunk 提示 |
| Chromium/WebKit HTML 浏览器测试 | 每浏览器 7 项，共 14 项通过 |
| 全仓 lint / format / 弃用符号 / diff 检查 | 通过；弃用检查覆盖 357 个源文件 |
| 桌面与移动端视觉检查 | 检查 1280×800、390×844 及暗色放大截图 |
| 视觉与键盘补充矩阵 | 两引擎 × 375/768/1440/844 横屏 × 双主题 × 根字号 100%/200%，32 组通过；检查页面横向溢出、模态键盘边界、Escape 与工具栏焦点恢复 |
| 真实 PostgreSQL 16.14 集成 | 28 文件、134 项通过；独立 S3 环境 1 文件、9 项明确跳过 |
| 全仓交付补验 | 所有类型与构建、API/SDK 产物、23 项备份保护和 66 项工具测试通过 |

浏览器用例使用真实编辑器和隔离的认证/资产夹具，覆盖插入、交互、撤销/重做、只读、Escape 草稿恢复、未知创建响应重试，以及 CDN、父 DOM/storage 隔离、导航限制、SVG 与基础设施源策略。夹具不访问真实账户、对象存储或数据库。

最终日志位于本机 `/private/tmp/dontskb-html-web-final.log`、`/private/tmp/dontskb-html-web-build-final.log`、`/private/tmp/dontskb-html-browser-final.log`；截图为 `/private/tmp/dontskb-html-desktop.png`、`/private/tmp/dontskb-html-mobile.png`。

## 补充验证与运行边界

Docker daemon 不可用时，使用临时目录 `/private/tmp/dontskb-html-pg16-20261005` 内经过 npm integrity 校验的 PostgreSQL 16.14 测试二进制，仅监听 `127.0.0.1:55436`，新建 `html_integration` 空库并显式设置专用 `TEST_DATABASE_URL`。空库迁移与重跑、并发创建幂等、HTML 元数据与历史引用保护均通过；未使用日常或生产数据库。独立 S3 生命周期用例未配置专用对象存储，9 项跳过，不能视为真实对象存储验收。

只读生产 R2 OPTIONS 预检确认普通上传头返回 204，新增 `Content-Disposition` 返回 403。已增加 HTML 恢复路径：传输 TypeError 后先完成核对，成功则复用该资产；400/404 明确未完成时改走已有鉴权 multipart，未知错误保留检查点，取消停止。对应回归先失败再通过；未修改生产 CORS，也未写入生产测试对象。

未进行物理中文输入法验收。视觉补验中的 200% 是根字号放大，不能代替物理浏览器缩放或屏幕阅读器人工验收。原生对话框允许 Tab 进入浏览器自身 UI，页面其他控件保持模态隔离。

发布需要应用新增迁移 `0016_document_creation_idempotency.sql`，若要保持浏览器 HTML 直传，对象存储 CORS 须允许 `Content-Disposition`；已有规则未开放时自动使用上述服务器上传恢复路径；详见 [附件 API](../../assets-api.md)。外部资源默认开启，但动态新增未声明来源、外部 CSS 内未声明来源可能受阻。sandbox 不提供 CPU/内存配额，恶意死循环仍可能影响浏览器。源码原始下载不受预览兼容性影响。

补充日志：`/private/tmp/dontskb-html-delivery-verify.log`（全仓单元测试）、`/private/tmp/dontskb-html-delivery-integration-final.log`、`/private/tmp/dontskb-html-delivery-web-final.log`、`/private/tmp/dontskb-html-delivery-tooling.log`、`/private/tmp/dontskb-html-visual-matrix-final.log`。完整验证发现的创建响应类型断言和初始表名断言已同步，并分别通过复验。

## 静态文件发布边界

首次上线功能核对发现：部署脚本使用 `umask 077`，新检出的 `public/html-runtime-host.html` 经 Vite 原样复制后在 Web 镜像中仍是 root-owned `600`。非 root Caddy 无法读取，`try_files` 返回 SPA 首页，基础 health 无法发现。Web 镜像最终阶段对 `/srv` 统一增加文件读权限及目录遍历权限（`chmod -R a+rX`），保留 root 所有权与 `USER caddy`。交付需额外比较公网 `/html-runtime-host.html` 与仓库宿主文件字节，确认真正提供运行宿主。

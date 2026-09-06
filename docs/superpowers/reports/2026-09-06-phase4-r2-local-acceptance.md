# Phase4 与私有 R2 附件：本地验收

2026-09-06。实现与最终修复代码为 `040f8b8e`。本报告面向代码/本地运行验收；未推送、部署或配置真实 R2。

## 交付内容

- Phase4：链接、代码、提示块和高亮控件；连续块选择、移动、缩进和撤销；独立 Markdown 转换及结构化剪贴板。保留存活块 ID、修订并发检查与历史只读边界。
- 私有附件：后端鉴权并签发 PUT，浏览器直接上传；完成接口校验实际字节、内容类型、大小与 SHA-256，再激活附件。读取经后端鉴权申请短期 GET，浏览器直接读取，过期失败可重新申请一次。
- S3 请求不带应用 JWT/Cookie，签名仅驻内存。PUT 绑定 Content-Type 与 If-None-Match，避免覆写。当前采用 R2 的 S3 endpoint，不把签名 URL 换成自定义域名。
- local 存储继续可用；新增 0001 上传意图增量迁移。未自动搬迁现有本地附件，也未重建日常数据库。
- S3 与本地附件备份/空目标恢复；过期未完成上传的显式 dry-run/execute 清理 CLI。恢复校验哈希、拒绝非空目标，失败保留现场；不删除 active/history 附件。

## 验证结果

最终修复将 WebKit 工具栏选区、Markdown code 与其他 marks 组合、Chromium 测试选区同步、任务项排版、嵌套列表端点和 OpenAPI size 类型问题闭合。独立复核确认 3 Important、4 Minor 全部解决，无新增问题。

- 最终代码 uncached test/check/build：14/14 tasks，677 tests；类型检查与构建通过。针对性 Node58/58，双浏览器8/8及强化后的内部复制1/1分别通过。
- 最终生产 Node API 产物4/4；最终 API 镜像非 root 启动并实际发送 SDK S3 签名请求；迁移镜像在 network none 下以非 root 运行固定版本工具1/1。
- 最终 fresh local Chromium19/19、WebKit19/19，分别4.9/4.6分钟；各2项S3专用用例按环境跳过，S3采用独立专项验证。两个引擎分别使用新建测试数据库，顺序运行，保留真实登录限流。
- 最终500普通段落性能：Apple M4/24GiB/macOS26.6.2，Chromium1280×800，1次预热+3轮；每轮80输入/80选区/120滚动样本。输入p95=22.9/21.8/20.2ms，选区=41.0/41.4/38.4ms，滚动帧间隔=26.0/19.2/13.4ms，均通过50/50/33ms门槛。测量时无其他构建、测试或浏览器并行。
- main从7419fe76快进集成040f8b8e，依赖按固定锁文件重新安装；main目录再次执行uncached test/check/build，14/14 tasks、677 tests通过（32.18秒）。日常API3000和Web5173健康检查均200。

未受最终编辑器/Swagger修复影响的验证保留 `0d1d70a2` 证据，不冒充再次运行：真实 PostgreSQL 业务38、认证13（独立测试库），备份12、工具18；本地 S3 直传/私有读取每引擎2/2；真实 PG+S3 备份、空目标恢复、清理竞争/重试与旧本地归档恢复。S3 过期用例使用真实过期签名产生403，再经真实后端重签并读取；该定向夹具不等于等待生产 TTL 自然倒计时。

## 保留的边界

- 尚无真实 R2 Bucket/凭据，当前 S3 证据来自 MinIO。部署前仍需验证 R2 endpoint、CORS、签名头和凭据权限。
- 自动化 Chromium/WebKit 与 composition guard 不等于物理中文输入法或实际 Safari 应用验收。
- 自有图片/附件/内部链接的 HTML 复制尚不能完整还原原 atom，可降级为可读文本；相对 Markdown 链接导入也会降级。独立可下载工作区导出仍未交付。
- React act、Dexie teardown 与大 bundle 警告仍保留，没有压制日志。性能测量只是指定场景的 event-to-next-rAF，不等于实际绘制时延。

设计与配置入口：[R2 设计](../specs/2026-09-06-r2-direct-assets-design.md)、[附件 API](../../assets-api.md)、[运维手册](../../operations.md)、[测试环境](../../testing-and-environments.md)。

## 本地集成与工作区

main已包含全部已验收实现。原Phase1等已确认可清理的旧工作区已完成归档校验和清理；当前仅保留主工作区及`codex/phase-4-editor-quality`开发worktree（目录名仍为`.worktrees/phase-2-knowledge-organization`）。后者包含私有联调环境、测试证据和运行服务，继续保留，未强制删除。没有远端推送或真实R2部署。

本机main验证首次遇到Turbo子进程命中Homebrew的pnpm11.10.0，而仓库固定11.25.0；不是测试断言失败。本轮使用忽略提交的`.superpowers/runtime/bin/pnpm`转发到Corepack，局部PATH生效后重跑通过，没有修改全局设置或放宽版本检查。当前开发服务由同一局部入口启动：

```bash
PATH="$PWD/.superpowers/runtime/bin:$PATH" corepack pnpm dev
```

该入口是本机环境处理，不是仓库部署依赖。现有本地附件与日常数据库数据保持不动；真实R2配置、增量迁移和后续数据迁移按运维手册执行。

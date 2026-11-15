# Java 博客模板交付实施计划

> **For agentic workers:** 使用 superpowers:subagent-driven-development 按已授权的 Terra 并行分工实施；步骤以可验证交付为准，不提交。

**Goal:** Java 直接复用数据库中的受控正文 HTML，套模板返回完整博客页面，移除内容发布触发的 Python/Astro 整站构建。

**Architecture:** 公开页面 Controller 调用现有 PublicBlogService，模板负责页面结构和 SEO；正文只输出已存储的受控投影。Vite 仅在软件构建时生成浏览器资源与 manifest，Java 读取打包产物，不启动前端工具链。公开快照变更提交后直接可读，不等待整站上线作业。

**Tech Stack:** Java 25 / Spring MVC / 低维护服务端模板、Vite / TypeScript 浏览器资源。

**Spec:** 本会话用户最新要求与[博客功能文档](../../personal-blog.md)。旧静态迁移报告只保留为历史。

## Global Constraints

- 保留两仓库所有无关未提交修改、本地产物和其他会话服务；不修改 Agent、凭据或模型配置。
- 不提交、推送、合并、部署；不改写已有迁移或删除已有数据库、容器、附件。
- 数据库验证仅使用本轮新建隔离数据库及显式 TEST_DATABASE_URL；资源和服务只清理本轮所有者。
- URL、完整正文首屏、SEO、响应式与主题、阅读交互和预览 origin/window/nonce 协议保持。
- OpenAPI 先改服务端，再用正式命令生成客户端镜像及类型。

## Review Focus

- 撤回/未发布、私有预览与附件不能通过页面、缓存或静态资源绕过授权。
- 模板字段转义，只有受控正文允许 HTML 输出；标题/canonical/分页参数不能注入。
- manifest 的脚本/CSS 路径、MIME、缓存与 JAR/Docker 打包必须真实验证。
- 同一应用的公开 HTML 与受保护 API 认证过滤器边界、HTML 错误状态与 CSP。
- 发布后立即读到新快照；不存在队列、Python、Astro 构建和旧自动回退依赖。

## Tasks

- [x] Java 模板代理：先写失败的真实 MVC/模板测试；实现完整路由与现有业务服务复用，移除 blog 模块的构建队列消费者与业务耦合；验证权限、分页、SEO、预览及错误页。
- [x] 浏览器资源代理：保留样式和交互，将 Astro 页面工程收敛为 Vite 资源工程；输出 `/blog-assets/` 哈希资源与 `.vite/manifest.json`，移除无消费者页面和构建脚本；运行检查、测试与构建。
- [x] 运行清理代理：先让代理测试证明新链路缺口，Caddy/Vite 直接代理 Java，保留美化的离线兜底；删除发布时 Python 构建脚本，更新隔离启动、Compose、Docker 与非历史文档。
- [x] 根代理：先补发布成功立即可查看、无构建轮询的失败测试，再移除 Web 构建状态 UI/API；同步 OpenAPI 生成物；配置 Java 静态资源打包、缓存、匿名访问边界及相关测试。
- [x] 集成：构建全新隔离 JAR，运行相关 Java/Web/资源/脚本测试；真实独立 Java + DB/S3，浏览器验证发布/更新/撤回、预览、桌面/移动/深浅色及所有阅读交互，保存截图。
- [x] 复核与交付：独立审查，相关文档链接、生成差异和两仓库 diff --check；记录实际命令、结果及任何并行工作造成的阻断。不提交、不部署。

## Decisions

- 发布不再生成/激活整站目录；不新增持久化缓存表。已有公开快照的正文 HTML 继续存于数据库。
- 当前没有整页渲染性能基准，先使用模板自身缓存，不承诺固定延迟或无开销；避免为假设规模新增缓存失效系统。
- Vite 资源随软件构建交付，与文章发布完全分离；模板读取 classpath static/blog-assets/.vite/manifest.json。
- 已存在的 V65 构建表迁移保持原样，运行代码停止读写；不以本任务名义 DROP 任何已有表或重写迁移历史。

# 2026-11-15 前端 App 回归检查

本次针对博客页面交付及同期大幅迭代后的 Web App 检查。工作区存在其他会话的未提交修改，检查的是当时工作区，不能等同于某个已提交版本的发行验收。没有提交、推送、部署，没有修改 Agent 产品逻辑、真实模型配置、日常数据库或 `.env`。

## 确定性检查

Node 22.23.1，固定 corepack pnpm 11.25.0。日志位于客户端 `.local/app-acceptance-20261115-check-93652/`。

| 实际命令 | 结果 |
| --- | --- |
| `corepack pnpm check` | 10/10 Turbo 任务通过，零缓存命中 |
| `corepack pnpm --filter @dontskb/web test` | 最终 227 文件、1647 测试通过 |
| `corepack pnpm --filter @dontskb/web test tests/unit/features/personal-agent/approval/proposal-scope.test.tsx` | 修正过时断言后 12/12 通过 |
| `corepack pnpm --filter @dontskb/editor --filter @dontskb/shared --filter @dontskb/ui --filter @dontskb/blog test` | editor 311、blog 34 通过；shared 无测试文件，UI 无 test 脚本 |
| `corepack pnpm --filter @dontskb/web build:bundle --outDir "$PWD/.local/app-acceptance-20261115-check-93652/web-dist"` | 构建通过，5398 模块；存在大 chunk 和配置导入警告 |
| `corepack pnpm --filter @dontskb/cli build` | 通过 |
| `corepack pnpm --filter @dontskb/browser-extension build` | 通过 |
| `corepack pnpm test:artifact:built` | SDK 3/3 通过 |
| `corepack pnpm test:tooling` | 51/51 通过，包含专用 Caddy 容器转发检查 |

后四项日志位于 `.local/app-full-check-20261115/`。CLI、扩展已有构建目录先备份到该目录的 `build-output-backup/`；SDK 原产物备份为前述检查目录的 `sdk-dist-before.tar`。

Web 首轮 1646/1647 通过，唯一失败是测试仍期待审批完成后的内联链接名为“打开文章”；实际组件显示文章标题“文章”，仍正确链接到 `/documents/saved`。仅调整该测试的精确可访问名称断言，保留链接、未决操作清理和执行次数断言，然后重跑单文件及完整 Web 测试通过。未修改 Agent 实现。

## 浏览器与真实后端

UI fixture 使用独立 Vite 55860 和空 envDir，代理指向无服务的本地端口，不连接日常后端。Chromium、WebKit 单 worker、无重试：主批次 101 通过、1 个浏览器专属跳过；收集面板补充 2 通过。覆盖页面创建、导航、草稿恢复、编辑器焦点与合成 composition、博客管理、设置及桌面/窄屏、明暗主题。详情和截图：客户端 `.local/app-ui-fixtures-20261115/report.md`、`screenshots/`。这些使用夹具，不能代替真实后端验收。

Agent 历史场景在后端独立源码目录运行 `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario history --skip-jdbc`，退出 0。真实 Java HTTP、独立 PostgreSQL/Redis/S3、SSE、审批回执、跨用户隔离、历史定位、桌面/移动视口、明暗主题及本轮 JVM 重启恢复通过。模型/MCP 为合成端点，`--skip-jdbc` 表示没有重跑 JUnit；不是实模型验收。浏览器仅延迟真实快照响应，没有伪造业务响应。证据位于服务端 `.local/agent-app-check-private/.local/agent-tests/abf46bafb5b9/`，截图在 `screenshots/`。

通用 App 使用后端正式 `test_client.py` 的私有副本入口运行：在服务端执行 `python3 .local/app-acceptance-driver/run.py`。该薄包装仅选择私有源码目录中的正式入口，并将本轮专用数据库显式传入 `TEST_DATABASE_URL`，没有替代 API 或伪造业务数据。实际运行仍由正式入口创建中间件、冻结 JAR、启动 Java/Vite、调用客户端验收脚本及清理资源。

第五轮 `4fa0e0fbac55` 退出 0，29/29 业务组通过，观察到 80 种 method/path 和 14 条直传请求。覆盖：真实 UI 登录；创建、标题/正文自动保存和 reload；CAS 冲突、搜索和历史；收集及转页面；私网 URL 预览拒绝；发布前 iframe 预览、确认与 Java 博客页面；S3 跨域直传、无 Bearer 字节请求、未授权 Origin 拒绝、确认失败后重试与不可变字节；离线编辑重试保存；设备授权撤销；构建后的 CLI；导入预览不写入、确认与隔离 HTML iframe；ZIP 导出；页面移动、收藏、标签、阅读偏好、内部链接与反链、历史恢复、回收站；标题及合并单元格语义；真实 MV3 扩展授权及收集。该轮专用容器和进程已清理。

本轮更新 `apps/web/scripts/client-acceptance.mjs`、`apps/web/scripts/knowledge-acceptance.mjs` 中过时的界面选择器和旧只读态假设，保留持久化、权限、CAS、附件和恢复断言。公开文章验收改为 Java 页面，退役接口检查继续禁止 workspace/refresh。截图增加无已填密码框检查。两个脚本的 Node 语法和 Biome 检查通过。

早期失败保留在对应私有运行目录：`a8f5f55ee17e`、`227473ddebab` 使用旧新建入口/标题断言；`714e82504278` 将客户端内部格式 10 错当 Java wire 版本，现已按实际契约保持 `schemaVersion: 4`；`f3ca68c08ab9` 是文档标题 heading/编辑态差异；`1bbbf4b023d1` 是“尚未同步”状态不再是按钮，重试入口为“重试保存”；`6c76450f95ce` 是知识库子脚本旧选择器。没有将这些失败计为通过，也没有删除实际保存检查来让测试通过。

截图复核发现第五轮 `public-reader.png` 过早捕获了博客原有 300ms 入场动画的透明阶段。标题及正文已经在 HTML 中，但 Playwright `toBeVisible` 不校验 opacity。验收增加对标题/正文及祖先 opacity 为 1、入场动画结束的等待，不禁用动画、不修改产品。

第六轮 `15db18329c6e` 的博客截图正常，但后续 Playwright 在读取上传确认响应体时报 `Network.getResponseBody: No data found for resource with given identifier`，8 组通过后中断。未确认该瞬时浏览器协议错误的具体原因，未吞错、替换成功回执或调整产品。原始失败日志保留，不将此轮计为完整通过。

**最终第七轮 `03bb169b00ad` 退出 0，29/29 组全部通过**，使用与第六轮相同执行逻辑；标题、摘要和正文截图经人工复核均可见。最终浏览器报告位于服务端 `.local/app-checks/source-01/.local/client-tests/03bb169b00ad/browser-report.json`；完整包装器日志位于客户端 `.local/app-acceptance-20261115-check-93652/client-wrapper-run7.log`。截图六张位于最终证据目录的 `screenshots/`：

- `app-after-login.png`
- `document-desktop.png`
- `document-mobile.png`
- `capture-workbench.png`
- `public-reader.png`
- `publication-result.png`

## 隔离与构建产物事件

后端当前源码复制到服务端 `.local/app-checks/source-01/`，排除 `.git`、`.local`、target、`.env*` 等；执行 `./mvnw -q -pl backend-app -am -Dmaven.test.skip=true -Dblog.assets.directory=/Users/donts/Desktop/DontsKb/.local/blog-templates-v2/assets-02 package` 通过。这是编译打包，不是 Java 测试通过。冻结 JAR SHA-256 为 `1c8b03ec67338a67da0d2fd7b1aa23f6b18bdd78b039c6466ab64238dcb04991`。

真实验收使用当前专用运行器创建的临时 PostgreSQL/Redis/S3、临时账号和独立端口；测试数据库显式传入 `TEST_DATABASE_URL`，不回退日常连接。截图前检查不存在已填密码框，不启用 trace/HAR。只清理本轮资源，不停止其他会话服务。

一次 Web 构建错误地使用额外的 `--`，使 Vite 忽略 `--outDir` 并更新了既有 `apps/web/dist`。该目录事先没有完整备份，无法证明或恢复其此前内容；不声称已还原。随后正确使用独立输出目录完成构建。此事影响本地构建产物，没有更改源码或业务数据。原始日志保留在 `web-build.log`。

## 验收边界

没有运行原生桌面壳、Android/iOS 真机、物理中文输入法、屏幕阅读器、真实供应商模型或生产部署验收；手机视口和合成输入事件不代表这些能力通过。没有将本次部分检查描述为完整 `pnpm verify`。

两仓库 `git diff --check` 通过。`corepack pnpm check:docs` 检查 312 个 Markdown 文件，本地失效链接为 0；日志位于 `.local/app-full-check-20261115/docs-check.log`。

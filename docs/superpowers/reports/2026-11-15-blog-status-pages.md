# 博客状态页视觉整理（2026-11-15）

用户反馈的页面是公开博客 503 兜底页。本次只整理 404/503 视觉与恢复入口，沿用现有博客蓝灰色、字体与主题，不改变发布、撤回、附件或门禁语义。

## 实现

- [独立状态页](../../../apps/web/blog-error-page.ts)：内嵌 CSS/SVG，桌面与移动布局、系统/已保存主题、键盘焦点、减少动态效果偏好；无网络字体和外部资源请求。
- [开发中间件](../../../apps/web/blog-proxy.ts) 直接复用；[同步脚本](../../../apps/web/scripts/sync-blog-errors.mjs) 将相同 HTML 生成到 [Caddyfile](../../../apps/web/Caddyfile) 的两个 snippet。生产运行仅由 Caddy 返回错误页，Node 仅参与配置生成/检查。
- 503 提供“重新加载”和“返回站点”；404 只提供返回站点。保留 404/503、`no-store`、`nosniff`，增加 `noindex, nofollow`。
- [Caddy 工具测试](../../../tests/tooling/web-remote-serving.test.mjs) 检查生成片段同步状态，继续验证生产配置、门禁、JSON 搜索及资源行为。

## 本次验证

- `corepack pnpm --filter @dontskb/web check`：通过。
- `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/app/public-blog-proxy.test.ts`：3 项通过。
- `node --test tests/tooling/web-remote-serving.test.mjs`：两个实际 Caddy 容器测试通过；仅清理本轮创建的容器与镜像。
- `corepack pnpm exec biome lint` / `biome format`，限定本轮四个 JS/TS 文件：通过。
- `node apps/web/scripts/sync-blog-errors.mjs --check`：通过。
- `corepack pnpm check:docs`、两仓库 `git diff --check`：通过。
- `node .local/blog-status-evidence/acceptance.mjs`：真实 Chromium 访问实际生产 Caddyfile；12 组检查通过。验证 1440/390 宽度、深浅色、无横向溢出、保存主题优先、键盘焦点、重新加载保留 query、返回原站点、缺失静态文件 404、上游断连 503、禁用 JavaScript，以及错误页零外部资源请求。

截图与 JSON 报告位于客户端 `.local/blog-status-evidence/`，共六张截图：`503-1440-light.png`、`503-390-light.png`、`503-390-dark.png`、`404-1440-light.png`、`404-390-dark.png`、`503-390-dark-no-js.png`。浏览器使用隔离的 HTTP 门禁夹具，本次没有重跑真实 Java/数据库发布全链路，也没有物理手机验收。

本次没有新增依赖，没有修改后端，没有提交、推送或部署；既有并行修改与本地产物保留。

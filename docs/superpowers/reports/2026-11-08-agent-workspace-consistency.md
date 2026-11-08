# Agent、知识库与设置一致性修复

日期：2026-11-08。对应[实施清单](../plans/2026-11-08-agent-workspace-consistency.md)，依据用户七处浏览器标注实施。此次范围为客户端外壳、会话列表与设置接入；没有修改服务端、HTTP 契约、迁移或生产开关，没有提交、推送或部署。既有附件上传、CLI 与生成协议差异属于并行工作，保留原样。

## 实际行为

| 标注 | 修复 |
| --- | --- |
| 1、2：切换业务时像两个系统 | `WorkspaceAppFrame` 共用一级导航，知识库保留页面树，Agent 保留会话列表；桌面窄栏，窄屏收集箱→Agent→知识库→设置底栏。没有重复的收集箱一级入口。 |
| 3：含义不清的“个人 Agent”文字按钮 | 首页和收集箱通过一级导航进入 Agent；文章保留明确命名“与 Agent 讨论这篇文章”的情境图标。 |
| 4：空库却提示无匹配项且没有操作 | 会话列表内区分读取中、失败、空库、搜索无结果、状态筛选无结果；首次使用隐藏无效搜索和筛选，搜索无结果可清除，筛选无结果可查看全部，失败可重试。 |
| 5：常驻显示最近 50 | 删除常驻实现上限文字；接口范围仍为最近 50 个本人会话，没有伪造分页或全库搜索。 |
| 6、7：设置菜单套弹窗且风格割裂 | 直接进入现有系统设置的 Agent 分类，个人记忆、服务连接、收集授权在同一页内切换，复用共享组件、设置布局和 tokens；不再弹三按钮菜单。 |

`MemorySettingsPanel`、`ConnectionSettingsPanel`、`CapturePermissions` 增加 `presentation=page`，复用原读取、授权、幂等及未知结果处理；默认 dialog 仍保留供兼容调用与既有单测。已访问的 Agent 标签保持挂载，避免标签切换丢掉未发送表单。授权页只从本人会话目录中选择目标。

设置 URL 支持分类、Agent 标签、来源会话与本地返回路径；分类和标签白名单校验，外部返回地址与敏感参数不透传。关闭的现代/旧 AI 分类深链接回退通用，不重新启用旧请求。路由控制分类时，只有导航成功才更新页面；取消博客离开确认时保持原分类和未决流程。文章侧栏设置经 `WorkspaceShell → ContextAgentSidebar → AgentCenter` 回调，复用原保存/离开检查点及阅读锚点，拒绝离开不卸载正文。

生产 `backendCapabilities.agent=false`、`legacyAgentEnabled=false` 保持原值。本地既有 DEV 预览进程保留；无真实模型配置时继续显示不可用，不伪造回答。

## 红→绿与验证记录

私有本轮命令日志及手工浏览器截图：`/Users/donts/Desktop/DontsKb-server/.local/client-ui-consistency/20261108-ve8xq3lo`。文件名与实际结果如下。

- `red-shell.log`：5 个会话/导航目标缺陷红测；`red-settings.log`：2 个系统设置接入目标缺陷红测。
- `red-workspace.log`：知识库缺少共享主导航红测。
- `red-review.log`：文章设置 checkpoint 2 项、博客深链接 1 项红测；`red-routed-category.log`：路由未成功却切分类红测。
- `red-legacy-deeplink.log`：关闭旧 AI 时深链接仍展示旧分类红测。
- `green-focused-final.log`：32 文件、156 测试通过；后续旧 AI 深链修复 `green-review.log`：5 测试通过。
- `navigation-tests.log`：分类往返、返回路径校验与离开保护共 15 测试通过。
- `web-tests.log`：首轮全量 184 文件、1175 测试通过；`web-tests-final.log` 最终全量 186 文件、1195 测试通过。
- `web-build-final.log`：TypeScript 与生产构建通过，有原有大 chunk 提醒。
- `python-tests.log`：服务端脚本 28 测试通过；`docs-server.log`：97 篇 Markdown、0 断链；客户端本轮 4 篇 Markdown 链接核对通过。

定向命令：

```sh
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent tests/unit/features/settings tests/unit/features/workspace
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
```

隔离验收在同级服务端运行：

```sh
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc
python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

`test_client.py` 已通过，证据 `/Users/donts/Desktop/DontsKb-server/.local/client-tests/5aff1af92c41`，真实浏览器覆盖登录、保存/冲突、收集箱、偏好、附件、发布、CLI 与扩展。此次使用并行任务已经验证并释放的当前 JAR；`--skip-jdbc` 表示不重跑 JUnit JDBC 测试，HTTP/PG/Redis/S3/SSE 与浏览器仍真实执行，不把历史 JUnit 作为本轮重跑。

Agent 专项最终通过，证据 `/Users/donts/Desktop/DontsKb-server/.local/agent-tests/490b97ff4cb7`，包括真实持久化任务、认证 SSE、文章/收集回执、设备授权、个人记忆、MCP 查询与受控写入、未知结果核实、明暗/长内容/composer/恢复浏览器流程。模型与 MCP 端明确为合成服务。`agent-acceptance-verified.log` 保存命令结果。

Agent 专项早期两次分别停在旧“个人 Agent”定位与移动端收起的设置分类导航上。只调整入口和可见性定位，保留正式回执、授权、冲突和未知结果业务断言；没有拦截请求或用静态页面代替验收。

作用域 `corepack pnpm exec biome check <本轮23个代码文件>` 通过；两仓库 `git diff --check` 通过。服务端最终有并行 README 修改，未触碰。前端公开协议原有并行差异保留，本轮没有契约生成。

手工 IAB 使用既有本地 owner 登录，检查知识库↔Agent↔设置、桌面 1082×984 与移动 390×844，截图 `knowledge-desktop.jpg`、`agent-desktop.jpg`、`agent-mobile.jpg`、`settings-agent-desktop.jpg`、`settings-connections-mobile.jpg`。未修改用户正文、授权、记忆或连接数据。

## 验证边界

- 隔离验收模型与 MCP 端点明确为合成协议服务；真实模型供应商与真实外部 MCP 尚未验收。
- 自动浏览器覆盖不等于真实手机、软键盘、物理中文输入法、原生壳或屏幕阅读器验收。
- 此次完成七项系统一致性问题，不等于全部设计能力或所有跨端体验已完成。
- 未提交、推送、合并或部署；当前服务与既有未提交工作继续保留。

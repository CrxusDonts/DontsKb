# Agent 第三批实施记录

对应[实施计划](../plans/2026-11-15-agent-tools-execution-interaction.md)的候选收口、精确核对、会话异步状态及外壳切片。当前工作树仍在并行实施工作集、多模型和情境输入；本报告不将某个切片通过外推为全部方案完成。生产开关未改，未提交、推送或部署。

本文保留第三批检查点及当时的未完成边界；后续结果读取、流恢复、模型切换组合和性能复测见[第四批实施记录](2026-11-15-agent-tools-fourth-slices.md)。

## 本批已接入的行为

候选和作品核对从已持久化的精确版本载荷生成，包含真实改变及删除的块。小正文返回冻结的前后内容；大正文返回有界摘录、权威总数和明确省略范围，不重新读取后来变更的文章冒充原基准。首次准备、修正及审批仍受 owner、task、目标修订、版本和摘要约束。

候选与作品增加有原因的放弃状态；已进入审批、正式绑定或未知上传的操作继续沿原流程处理。V57 增量保存收口状态和独立 outcome。未达成目标的解释不会写成成功 answer/result。模型遗漏审批和未完整交付代码作品各有一次纠正机会，仍共享实际执行上限；混合发生时不会彼此提前耗掉机会。

会话运行时按每次账号、来源或会话切换建立代际。旧动作迟到不能改写新界面的错误、连接或忙碌状态；A→B→A 也不会让旧 A 请求重新成为当前请求。切换首帧同步遮蔽旧状态；未知操作仍保留原 operationId。

Agent 对话懒加载移到工作区外壳内部，保留导航、标题和输入区占位，使用现有 token 骨架动效并尊重减少动态效果。普通鼠标点击任务不再给整段内容描边，键盘与明确定位仍有可见反馈。任务详情显示冻结的实际执行上限；当前轮请求次数和任务累计用时分开表达。

## 实际验证与失败记录

证据根目录：客户端 `.local/agent-tools-execution-20261115/`。

| 验证 | 实际结果与边界 |
| --- | --- |
| Task2 精确核对 | helper5项通过；真实 V2 工具输出先因误报未变块、遗漏删除而红，接入后绿；历史版本与 owner/goal 测试通过 |
| Task3 混合纠正 | 两种先后顺序均先红后绿，独立计次且总循环有界；root 复审候选/工具/Harness 共37测试通过 |
| Task11 scope | A→B→A 迟到错误与首帧状态实际红→绿；补同 scope 交错 finally、未知 resume 原操作号重放 |
| Task11/13 定向回归 | 5文件29测试通过，`task-11-13-root-regression.log`；后续 Task13 时长口径独立9项通过 |
| 稳定外壳 | 导航随 Suspense 消失的行为测试先红后绿；加载完成后同一导航节点保留，`task-13-route-red.log` / `task-13-route-green.log` |
| 鼠标与键盘 | Chromium 浅色桌面、深色360px，普通点击整框实际红→绿；键盘焦点保留，`task-13-focus-red.log` / `task-13-focus-final.log` |
| TypeScript | root 切片检查通过，`task-13-check.log`；并行后续源码仍需最终统一检查 |
| Python | 服务端65测试通过，`python-wave3.log` |

Task3 定向复审首轮被 Task14 正在实施的12文件 Spotless 阻断，未宣称该轮通过；随后仅跳过 Spotless 的37项测试通过，Checkstyle未跳过。待 Task14 稳定后再跑完整质量门禁。初次 scoped 格式参数将 glob 当正则而失败，改用正确正则后成功，未批量格式化其他文件。

Task13 独立审查另发现当前轮请求和累计时长混组，补失败测试后把累计用时单列；独立复审9/9通过。Task11 两项 Important 和 Task3 混合纠正 Important 均已有定向修复复审，不以原审查的绿测代替新增反例。

客户端链接检查最初误用不存在的 Python 入口，保留失败日志；改为 `node scripts/check-docs.mjs` 后298文件零断链。服务端 `python3 scripts/check_docs.py` 为169文件零断链。两仓 `git diff --check` 通过于本次检查点，后续并行修改仍需最终检查。

## 真实冷加载浏览器切片

运行本地证据脚本 `task-13-route-live.py`，使用本次自建 PostgreSQL/Redis、Java 和独立账号，实际登录后加载 `/agent`。仅延迟真实静态模块响应，没有替换业务 API；未调用模型。

证据：服务端 `.local/agent-tests/route-61e43875d97c/`，`browser-report.json` 两场景通过。桌面浅色验证 pulse 动效及同一导航节点保留；360px深色验证减少动态效果、主区节点保留和无横向溢出。截图已实际查看：

- `screenshots/route-loading-desktop-light.png`
- `screenshots/route-loading-mobile-dark-reduced.png`

后端使用[第二批已验证构建](2026-11-15-agent-tools-second-slices.md)的 SHA `443a7a5623b1a50d661ffd65113a435e856c63ebb32e898372389dfc146784e2`。这次没有重跑 JDBC，不代表正在修改的 Task14 后端已验收。

## 仍在实施与未验证

单一审阅面板已补跨作用域与终态保护，并以冻结构建再跑真实 HTTP/SSE/浏览器；工作集和多模型目录新增下述当前源码证据，情境输入仍在独立复审。主导航与博客入口已有下述真实链路证据；尚未完成整份方案。较大工具结果投影、流式微批、调度和沙箱租期等其余任务按依赖继续。

审阅界面另以第二批冻结JAR执行完整真实HTTP/SSE/业务回执与浏览器，通过于 `frozen-runtime/.local/agent-tests/88d9294a0e8b/`，明确 skip-jdbc 复用第二批53项测试。首轮 `f7422bfe1b9f` 因任务详情新增两处“模型请求”文字使旧浏览器定位歧义而失败，限定到当前轮请求区域后重跑通过。模型仍为合成传输；跨scope审阅缓存、迟到guard及终态保护补修后，第三次完整 HTTP/SSE/浏览器在 `frozen-runtime/.local/agent-tests/5bf1bda65ebd/` 通过。随后又补了确认丢响应后SSE终态结清原意图，仍需按最终版本复验；不称新源码整体已验收。三次原始 MySQL 任务真实模型验收仍未完成。真实外部 MCP、E2B 续期、真机软键盘、物理中文输入法、原生壳和屏幕阅读器仍未验证。


## 博客管理与统一导航

主导航按同一目录排列 Agent、知识库、收集箱、博客，生产开关关闭时只隐藏 Agent。Web/桌面根路径保持知识库；原生移动裸 `/` 保留原收集箱落点，显式知识库入口为 `/?home=knowledge`。博客管理为受保护 `/publishing`，旧设置链接 replace 转入，公开 `/blog/*` 仍属于阅读端。

Task17 定向11文件99测试、Web构建、两种视口的合成路由 Chromium 通过，详细红绿见本地 `task-17-report.md`。root 另以真实 Java、专用 PostgreSQL/Redis/S3 和本次构建的 Astro 阅读端执行 `task-17-blog-live.py`：旧链接登录、草稿离开取消、保存并离开、浏览器返回、实际预览与发布成功、丢弃真实成功响应后原 operationId 重试、公开阅读端显示已发布资料均通过。故障注入只丢弃真实响应，没有伪造业务结果。

第一轮证据 `frozen-runtime/.local/client-tests/blog-dd5b55a68ea4/`；截图检查发现手机上下两处“博客”标题，新增真实 Chromium 断言先因2个标题而红，最小隐藏手机重复标题后两布局绿。最终真实链路重跑在 `frozen-runtime/.local/client-tests/blog-378733d39f08/` 通过，截图为 `screenshots/blog-desktop-light.png`、`blog-mobile-dark.png`。暗色截图等待真实主题色过渡完成再采集；初轮过渡中的截图保留，不冒充最终可读状态。

此链路复用上述冻结 Java JAR，没有重跑 JDBC，阅读端重新构建；保留 Zod 注释位置和大chunk构建警告。主机、账号、发布内容均为本次隔离资源，没有部署或修改日常账号。原生壳只做应用导航单元验证，没有真机验收。

## 工作集与多模型的当前构建验证

新冻结构建 SHA 为 `b47eedbb239928c0fc058beb13a07cd34472b36fac8128f41360642cdbca5461`，文件位于客户端证据目录的 `wave5-verified-build.jar`。运行 `python3 maven-lock.py python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario history --reasoning-fixture encrypted`，服务端 `ad88b33d8d68/jdbc-acceptance.log` 记录 agent 466项（8跳过）、backend-app 171项（32跳过）、专用数据库集成64项全部通过；没有跳过 Spotless 或 Checkstyle。跳过项是默认测试阶段另由隔离入口执行的集成测试，不算重复通过。

同轮真实 HTTP 已验证：实际读取文章并准备删除提案、拒绝后原文未变、外部更新真实修订、下一任务从冻结工作集取得对象后重新读取新版、跨 owner 访问拒绝。个人记忆作为当前目标前的 USER 数据传入，不再提升为 SYSTEM；工作集引用不授予权限。原有历史验收入口补新目标派发，记忆断言按真实角色同步；两者均有失败测试再修复，Python 全69项通过。

这轮浏览器首次定位提案时只有91.8%可见，原“完全可见”断言保留。补确定性布局变化失败测试后，在目标仍持有焦点且用户尚未主动滚动时校正可见位置；轮滚、触摸、指针和阅读键会交还控制，不重新夺取焦点。修复后以同一冻结构建重跑真实 HTTP/SSE/完整历史浏览器成功，证据 `wave5-runtime/.local/agent-tests/80fbaad86d47/`。本次明确跳过 JDBC，复用上述64项；浅深色、桌面/移动、原提案确认及拒绝、URL/返回定位、排队和运行任务定位均通过，使用合成模型传输。

模型配置页面以同一新冻结构建和另一套本次专用 PostgreSQL/Redis 实测，服务端证据 `profiles-5773abf395d4/`：分别创建 A/B，丢弃 B 真正成功的响应，刷新后重新输入原 Key、沿用原 operationId 核实；选择 B 为默认、修改 B 时留空 Key，A 保持原样。检查无 Key 进入本地存储、无页面异常、360px 深色无横溢。截图 `screenshots/profiles-desktop-light.png` 与 `profiles-mobile-dark.png`；没有向真实模型服务发送请求，配置保存不等于连接验证。

实测前四次 profiles 驱动失败均保留：请求事件读取流式 body 过早、错误期待201（公开契约为200），以及真实 StrictMode 恢复缺陷。后者导致恢复 ref 被开发态 cleanup 清空、生成新操作号和第二个 B；新增 StrictMode 反例实际红→绿，最终实库页面重跑通过。目录多个未决操作、迟到响应清理、operation_conflict 保留也已补对应红绿。

另补中断文案：普通提示按具体原因表达，不再常驻“受阻 / 新预算”；带未达成 outcome 的实际 TaskMessage 原先绕过原因提示，现已接回同一提示且保留真实解释和一个继续入口。52项定向测试与4个 Chromium 场景通过；后追加指针交还控制有独立红绿，完整前端最终回归仍待情境输入收尾。

前两次完整后端运行失败证据为 `0c5cf896337a`（新增 Builder 规范与 submit mock 签名）、`8e60b83c3d19`（旧集成夹具伪 session 被锁后认证拒绝）。保留全部权限断言，将测试改用真实专用会话后64项通过。后续全 HTTP 又发现撤销分类从 session_revoked 变为 unauthenticated；已补定向修复，尚需下一冻结构建重跑，不把上述 b47 构建称为该修复的验收证据。

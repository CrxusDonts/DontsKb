# 收集卡片首轮验收

日期：2026-09-13。分支：`codex/capture-cards`，工作树：`/Users/donts/Desktop/DontsKb/.worktrees/capture-cards`。功能最终基点 `37af50a3`，本报告所在提交补充文档、全量门禁修复与验收测试。本文记录本地实现与实际执行证据，不表示已合并、推送、部署或发布扩展。

## A–D 验收结果

| 阶段 | 实现提交 | 当前结果 | 尚未验证 |
| --- | --- | --- | --- |
| A 卡片闭环 | `0b50953c`–`3240d88e` | 领域/API/幂等/CAS、原文/附件、异步安全预览、Web 草稿/详情/回收恢复均有单元、真实 PG 和浏览器证据 | Web 完整真实账号到数据库的全部交互链路未逐项运行；Web fixture 与真实 PG 分开验证 |
| B 外部 AI 入口 | `529f7f1f`–`007d763d` | 混合搜索、SDK、CLI、Skill 已实现；本轮实际 CLI 产物连接真实 API+隔离 PG，保存链接、字面想法、图片，丢响应后同 operation 重试无重复；Task10 GREEN A–E 压力用例及 Skill 单元/打包验证已通过 | 没有实际手机外部 AI 宿主；转发接收、附件传递及宿主调用 CLI 未验收，不能称手机转发全链路完成 |
| C 浏览器扩展 | `056da259`–`42ae713c` | 真实 Chromium 加载 MV3 worker/popup，设备授权协议、HTTP 保存、关闭恢复、unknown 同请求重试、账号绑定、权限撤销恢复和存储隔离 8 项通过 | popup 作为扩展标签，授权使用本地协议 fixture；物理 toolbar、原生右键菜单、首次权限面板/activeTab 手势仍需桌面人工验收，未发布商店 |
| D 知识复用 | `72a6ed83`–`37af50a3` | 页面关联/取消关联；预览后原子创建页面、内容/投影/历史/关系/回执一致；过期/冲突/并发/回滚与字面 Markdown 回归通过 | 未运行生产环境整理；完整网页正文快照与阅读模式不在本轮范围 |

链接预览的支持网站数量和封面覆盖率不是验收指标。当前自动预览只有有界标题/描述/站点名，远端图片下载未实现；用户上传的图片是实际私有附件。链接保存不等于网页正文归档。

## 本轮执行命令与证据

所有命令均在上述工作树执行，Node `22.23.1`，`corepack pnpm --version` 为 **11.25.0**。日志保存在本机 `/tmp/capture-task14-*.log`；仅日志和明确的无敏感 fixture 截图进入本地证据，不记录凭据/授权头/签名。

| 验证 | 命令/环境 | 结果 |
| --- | --- | --- |
| 格式与差异 | `corepack pnpm format`、`git diff --check` | 通过；格式变化限本计划范围 |
| 全量门禁 | `corepack pnpm verify` | lint/format/deprecation、包级测试、类型、build、API/SDK artifact、备份、工具全部通过 |
| 包级测试 | verify 内 `test:unit` | 9/9 tasks，0 cache；editor 279、SDK 93、extension 33、API 723、api-client 5、CLI 151、Web 705 通过；已有 React act 警告未升级为通过证据 |
| 类型/构建 | verify 内 `check` / `build` | 8/8 类型 tasks 无缓存；7/7 构建 tasks，2 个未变包命中缓存；实际 API/SDK 产物另行启动验证 |
| API / SDK 产物 | verify 内 `test:artifact:built` | API 4、SDK 2 通过，包括 Node API 启动与 browser SDK 无 Node-only 依赖入口 |
| 备份/工具 | verify 内 `test:backup` / `test:tooling` | 23 / 61 通过；安装器真实 shell 测试 5 项包含 staging/publish 失败 |
| 真实 PostgreSQL | 新建迁移 `capture_task14_final` 后，`TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:49354/capture_task14_final corepack pnpm test:integration --no-file-parallelism` | 22 files / 113 passed，S3 lifecycle 的 1 file / 9 tests 因未提供专用对象存储配置跳过；17.05s |
| 队列最终清理修正 | 同入口指定 `tests/integration/modules/captures/infrastructure/capture-preview-jobs.integration.test.ts` | 7 passed；随机专用子库创建/迁移/关闭/删除，670ms |
| Chromium Web | `E2E_BASE_URL=http://127.0.0.1:5188 E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/capture-inbox.spec.ts` | 初轮 21 项通过（39.0s），但其中 200% 视觉断言缺少 computed 字号稳定证据，已被下行 fix round 1 的新矩阵证据替代；其余 11 项行为证据保留 |
| 200% 视觉复验（fix round 1） | 上述 Chromium 命令加 `-g 'visual matrix'` | 10 项通过（11.7s）；每个元素的 computed 字号相对 baseline 翻倍（容差 0.05 CSS px），编辑前后均等待确认，再检查溢出、焦点、44px 和截图 |
| 扩展 E2E | `corepack pnpm --filter @dontskb/browser-extension test:e2e` | 8 passed，40.0s；真实 MV3/本地协议 fixture，见 C 的原生 UI 限制 |
| 扩展产物 | `corepack pnpm --filter @dontskb/browser-extension test:artifact` | 1 passed |
| CLI 进程 | `corepack pnpm --filter @dontskb/cli exec vitest run tests/process` | 9 passed，2.24s；已构建命令、JSON/退出码、SIGINT/阻塞 stdin 等 |
| 本地 CLI→真实 API/DB | `node /tmp/capture-task14-cli-smoke.mjs` | PASS，4 张卡片（link/note/image/lost-response），unknown 退出码 7，同 op 恢复/重复调用回执相同，无额外卡片 |
| 后续受影响检查 | API/Web `check`、format/lint/deprecation/diff、目标 PG 与新增浏览器用例 | 通过；未因文档编辑重复全套应用测试 |

PG 使用既有任务隔离容器 `dontskb-capture-task13-pg`（PostgreSQL 16、仅 loopback 49354），另建数据库，从未访问日常/生产库。队列 suite 自己创建随机数据库，避免全局领取受其他 suite 遗留 fixture 影响。9 个 S3 tests 的跳过不是通过；本轮图片真实路径为 local storage。没有执行 `test:auth` 独立完整套件、S3/R2 真字节回归、`test:docker` 或完整恢复演练；本次备份实现未变，沿用全库备份并运行既有 23 个备份边界测试。

实际 CLI 冒烟脚本每次创建随机 `capture_cli_*` 隔离数据库、独立临时配置/附件目录，随机生成测试身份密码和认证密钥，仅通过原生 HTTP 登录获得临时授权；没有打印或持久化访问 JWT。已构建 Node API 监听 3198，本地丢响应代理监听 3199。CLI 调用真实公开 API：图片先上传再引用，文字含 `$()` 和反引号仍逐字保留；代理让服务器成功写入后断开创建响应，再保留 operation/input 重试，列表最终恰好四条。回执给出可定位卡片 URL，详情验证原文和实际 asset ID。API/代理在脚本 finally 中关闭；测试配置目录仅本机 0700/0600 保存，未提交。

这证明 CLI/Skill 所需的可执行协议；没有通过真实手机 AI 接收转发，因此不称为手机端 AI 验收。Skill 的 A–E GREEN 是 Task10 独立代理压力证据，本轮 full verify 重跑实际 Skill 合约测试；没有冒充本轮再次接入外部宿主。

## 视觉与交互

Chromium（Google Chrome for Testing 151.0.7922.34）由 Playwright 1.62.1 提供，实际 app 地址 `http://127.0.0.1:5188`；fixture 内容均非敏感。本节仅使用 fix round 1 新截图与字号 JSON，位于本机 `/tmp/capture-task14-visual-fix1/`；旧 `/tmp/capture-task14-visual/` 不再作为 200% 视觉验收证据，运行目录原始输出为 `apps/web/test-results/`。trace/HAR/video 关闭。

- **375 / 768 / 1024 / 1440 × light/dark**，以及 **812×375 横屏**：无页面水平溢出；宽屏网格、窄屏详情/返回和编辑均可操作。
- **200% 文本**：先记录每个收集内容元素的 computed font-size baseline，再设置两倍；`expect.poll` 等待所有原始元素达到各自目标（容差 **0.05 CSS px**），备注编辑并保持焦点后再次验证字号。JSON 同时记录 baseline、target 和 afterEditing，不能以样式赋值代替结果。375px 暗色最终实测详情 H1 为 24→48px、label 为 14→28px、input/textarea 为 16→32px。字号稳定后检查无水平溢出、详情按钮至少 44px，再截图。人工重新查看 `matrix-375-dark-text200.png`、`matrix-1440-light-text200.png`、`matrix-812-dark-text200.png` 及 `matrix-1440-light.png`：标题/标签/输入文字均放大，详情可纵向滚动，焦点清楚。顶部应用外壳不在本次文本缩放范围内；不把旧截图当作新证据。
- **新内容/预览**：外部 probe 后只显示刷新提示；已有首卡 bounding box 与位置完全相同，新卡未强插。私有图片延迟返回后实际 `naturalWidth > 0`，自身与相邻卡 bounding box 相同。
- **键盘/焦点/触控**：筛选与列表按钮至少 44px；Enter 打开、返回恢复焦点/筛选/加载页/滚动，转换对话框焦点限制与离开取消经过真实 Chromium；详情 native beforeunload 取消保留备注。
- **减少动态效果**：检测实际动画 keyframes，无 transform 位移动画；允许不移动布局的颜色变化。此检查没有将所有颜色过渡都误判为失败。

原生输入法、真实手机触控/分享面板，以及扩展 browser chrome 原生手势未在本轮人工验证。截图与 Playwright 模拟视口不是实际手机设备。

## 总验收发现与修复

1. **Deprecated gate**：三个新 beforeunload handler 写 `returnValue`，一个测试调用 TanStack `fetchQuery`。对照当前编辑器与依赖源码，改用已有 `preventDefault()` 和 `queryClient.query()`；保留离开保护/取消请求的行为断言，增加 Chromium 原生刷新取消证据，没有禁用门禁或类型检查。
2. **初始迁移清单**：Task13 新增 `capture_document_previews`，完整新库测试的显式表清单遗漏它。实际新库 returned 表证明迁移已成功，补上清单；备份脚本是全库 `pg_dump`，没有备份表白名单，无需改备份流程。
3. **队列测试隔离**：search fixture 保留 link jobs，而 preview claim 是全局任务领取；即使文件串行也会领取其他 fixture 的 job。改为队列 suite 自建/迁移随机专用数据库、finally 关闭和删除自己的库，所有 owner/lease/retry/CAS 断言保留。全量 PG 与最终目标复验通过。
4. **安装器部分安装**：先暂存并校验 CLI 和 Skill 可写目标，准备失败旧 CLI 不变；两个最终路径不能单次原子 rename，极晚 Skill 发布失败明确输出“CLI 已安装、Skill 发布未完成”的 partial-install 和重试指引。注入 staging 阻断与 publish 失败的真实 shell 测试证明行为，不修改 AI 全局目录。

早期视觉脚本将允许的颜色过渡也计为失败，并等待被取消的 reload 直到测试预算耗尽；按“无位移”和原生取消事实修正断言/有界等待后通过。初次浏览器启动受沙箱阻止，按规则获准后以隔离浏览器运行。5186 已有服务不属于本任务启动成功的进程，未强行停止，改用专用 5188 验证最终代码。

## 部署前约束

0010–0013 涉及 schema，部署前走既有停写+数据库/附件联合备份，保留最近三份成功完整备份。当前本地结果不授权生产变更；未来发布仍须按运维流程核对 Actions、deployed SHA、Compose health 与公网 readiness。正文快照、远端封面资产化、手机 AI 宿主和原生扩展手势的剩余边界应独立跟进。

## Review fix round 1

修复视觉测试的证据缺口：原测试仅设置 inline fontSize，没有等待 computed size 和编辑后的稳定值，不能据此断言所有文字确实翻倍。现保存完整 baseline/target/afterEditing，等待每个元素差值不超过 0.05 CSS px，确认焦点、44px 和无水平溢出后才截图；新 10 组矩阵和人工视觉复查替代旧 200% 结论，生产 UI 未改。数据库说明同时更正：全局 preview claim 由 suite 随机专用数据库隔离，需 CREATEDB；串行仅为此次命令选择，不能防止历史 fixture 遗留任务互领。

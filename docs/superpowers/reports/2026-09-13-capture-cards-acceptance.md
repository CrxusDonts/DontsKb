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

## Final review 修复与追加样式验收

本节所在提交处理全分支 review 的四项发现，并纳入用户追加的编辑态切换样式要求。前述 A–D 的真实手机、扩展原生 UI、S3/恢复等未验证边界继续有效。

- **附件生命周期**：孤立资源 retain 集合加入正常/回收站卡片的 content 和 preview 引用；卡片创建先取与清理、页面写入、Agent 相同的工作区事务锁，再检查成员和 active 资源。清理提交 deleting 标记后才能删除字节，后来的创建明确拒绝。真实 PG 控制行锁/工作区锁的先后顺序，分别验证创建先到不会删字节或标记 deleting、清理先到不会新增引用。当前唯一生产卡片附件写入路径是 create；preview role 纳入保留测试，但自动下载封面仍未实现。
- **退出保护**：SessionBoundary 使用独立 token 注册栈，精确注销；busy/unknown 先阻止退出，其余从内到外逐一检查，任一拒绝即停止。关联/整理窗口卸载不会丢失父详情保护。单测覆盖不同卸载顺序、busy 优先；真实浏览器分别关闭两类窗口后编辑，再验证退出取消/确认。
- **失效附件恢复**：真实 Problem Details 的 `404 ASSET_NOT_FOUND` 才被识别为该资产提交的明确拒绝；普通 404 保持 unknown。冻结提交退役并更换 op，保留原 File，全部已完成附件回到可重试状态；关闭后从 IndexedDB 重开仍可重新上传新 ID，或明确仅保存文字和链接。成功后再开没有旧请求。该次修复覆盖纯旧草稿，但混合旧/新附件仍有未解决旧图被隐式略过的缺口；见下节追加修复，不将初次检查当作混合场景的完整证据。
- **外部成员变化**：第一页远端删除/失去筛选匹配、空页触发“内容有更新”；新内容推挤尾部仍提示新内容，只有预览变化则原位补充。probe 不删卡、不重排、不重置加载页；点击刷新才更新。单测还覆盖旧筛选异步 probe 取消；375/1440 顶端与滚动状态保持卡片 bounding box 和 scrollY，提示占位不变化。
- **模式控件**：在源码与真实页面定位 `.workspace-topbar` 中页面模式和正文宽度两组控件，原样式为 999px pill、选中上浮 1px。只将这两组改为语义 token 的圆角矩形分段，选中有边框/表面差异，hover/focus/pressed/locked 可辨，固定字重、不缩放/平移。桌面 44×32px、窄屏/coarse pointer 高度 44px；同顶栏允许自然换行，200% 文字下其他按钮也不会被裁切。侧栏页面/目录与图表源码切换已有矩形样式，不批量重绘；切换业务处理器、快捷键、离开保护、阅读锚点和选区代码未改。

| 最终验证 | 命令/证据 | 结果 |
| --- | --- | --- |
| 完整门禁 | `corepack pnpm verify`；`/tmp/capture-final-verify.log` | PASS：unit 9 tasks、check 8、build 7、API 4/SDK 2 artifact、backup 23、tooling 61；API 723、Web 716。其后补充的草稿兼容断言/导入排序/顶栏换行另跑下列受影响检查 |
| 真实 PostgreSQL | 原专用 `capture_task14_final` 上根 `test:integration --no-file-parallelism`；`/tmp/capture-final-pg.log` | 22 files / 118 passed，S3 9 skipped，22.07s；最终类型化 fixture 的资产 suite 再跑 13 passed / 1.83s |
| Web 目标单测 | `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures tests/unit/features/auth/logout-button.test.tsx` | 10 files / 70 passed，4.76s；`/tmp/capture-final-web-target.log` |
| Chromium 组合 | `E2E_BASE_URL=http://127.0.0.1:5193 E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/capture-inbox.spec.ts tests/e2e/workspace-mode-controls.spec.ts` | 37 passed / 1.1m（卡片 29 + 模式矩阵 8）；`/tmp/capture-final-accepted-e2e.log` |
| 最后恢复/顶端复验 | 新 Vite 5194 上同卡片命令加 `-g 'remote empty\|expired attachment'` | 6 passed / 13.2s；`/tmp/capture-final-recovery-removal-e2e.log`。明确 scrollTo(0,0)，避免加载更多的自动滚动被误称为顶端 |
| 类型/静态 | Web `check`、修改范围 `biome check`、文档相对链接、`git diff --check` | PASS；不关闭类型或删行为断言 |

最终无敏感截图及 computed 字号 JSON 保存 `/tmp/capture-final-visual/`，Chromium 151.0.7922.34 / Playwright 1.62.1。卡片 10 组矩阵沿用逐元素 baseline→2x→编辑后复验（0.05 CSS px）；新模式矩阵覆盖 375/768/1024/1440 双主题、按钮 computed 12→24px、Space/Enter、焦点轮廓、固定按钮占位和 reduced-motion。200% 各自针对收集内容区或两组模式按钮，并非整页浏览器缩放。人工查看新 375 暗色卡片、1440 亮色卡片、375 暗色 200% 模式及 1440 亮色工具栏：文字层级清楚，窄屏顶栏可换行，按钮均在视口内。最新证据替代同名旧图片。

扩大运行既有 `workspace-polish-layout.spec.ts` 时 **7 passed / 2 failed**：离屏首段锚点期待 -42.8125，切换后为 154.1875；Mermaid viewer 中没有 img。以 `git show HEAD:apps/web/src/styles/workspace.css` 旧样式注入真实浏览器确认 999px pill 后，两项现象相同，未修改其断言或生产行为；不能将该扩大套件称为通过，也不据此声称已验证全部编辑器行为。本轮模式矩阵和已有单测中的切换/组合输入/离开保护证据与这两个既有缺口分别记录。

本轮 RED 还发现测试本身的问题：Agent retain 新 fixture 清理需先删自身会话再删工作区，否则复合 FK 正确阻止 cascade；类型检查要求复用 seed 返回的 ActorContext，不能直接强转整份 fixture。旧 `article` 计数包含工作区容器，改为断言所有 `.capture-card`；退出网络撤销异步完成，使用 expect.poll 等待实际调用。上述修正不放宽生产行为断言。没有 push、merge、deploy 或生产/日常数据操作。

## Final fix wave 追加：混合旧附件恢复

Scoped rereview 复现 `assetIds=[legacy-without-file, uploaded-new]` 时，旧附件没有 File，而新附件可重传。原单一 `assetRecoveryRequired` 在新附件重传完成后变 false，普通保存可能只包含新图。新增三项参数化测试先得到 RED（3 failed），未放宽原有保存断言。

现在单独持久化 `unresolvedAssetIds`，以原 asset ID 区分缺少 File 的旧项；普通提交同时检查这个列表，其他上传完成不会清空它。UI 显示每个待处理项，提供明确移除或“选择图片替换”；选择替换时该旧项由指定的新 File 接替，上传失败仍保留 File 并阻止普通保存。直接添加图片不算替换。显式纯文字保存才清空所有附件。该列表参与草稿 fingerprint/CAS，关闭重开、浏览器刷新后继续有效；旧 frozen body 不恢复，明确拒绝后仍使用新 operation ID。

验收包含一个旧项+新File、多个旧项+新File、其他上传完成后仍禁止保存、持久化身份及重开、逐项移除、逐项替换、纯文字提交，以及成功后清理草稿。Chromium 使用真实 IndexedDB 植入历史草稿形状，通过实际 composer 上传新File，经历 ASSET_NOT_FOUND、重传、关闭完成、整页reload，然后替换两项或text-only；新File单独恢复两个原用例同时回归。第一次浏览器脚本在关闭动画/草稿保存尚未完成时就reload，旧状态仍可能被读取；修正为等待可观察的dialog关闭完成后再reload，保持所有持久化/附件/operation断言。

`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures`：9 files / 68 passed（4.71s）。`E2E_BASE_URL=http://127.0.0.1:5195 E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/capture-inbox.spec.ts -g 'mixed legacy|expired attachment'`：4 passed（12.1s），Chrome 151.0.7922.34 / Playwright 1.62.1。Web check、scoped Biome、文档链接及diff检查通过；日志 `/tmp/capture-mixed-legacy-{green,e2e,check,biome}.log`。截图保存在 `/tmp/capture-mixed-legacy-visual/`。范围只涉及Web草稿、恢复UI及测试，不修改API/DB协议，不重复运行无变化的PG或全量门禁。真实手机AI/S3/原生扩展与前述两个既有编辑器缺口不因此视为已验收。

混合旧附件最终截图启用 reduced-motion，避免把打开动画中的半透明帧当作验收；重跑4项通过后重新复制截图并人工查看，旧动画帧不再引用。

## 历史草稿摘要兼容复验

最后 scoped rereview 发现：`unresolvedAssetIds: []` 等新字段进入 comparable 后，历史 savedFingerprint 仍使用旧投影。A 标签成功清理记录，B 标签未编辑却在 checkpoint 时因摘要不等而分叉，可能以新 operation ID 复活冻结请求。仅验证用当前 Store 创建的草稿不能证明历史兼容。

测试辅助按 `2cb19002`、`b4a50b80`、`cc0b3cc8` 的真实历史字段顺序构造 SHA-256，再直接写入旧 snapshot，不调用当前指纹实现。双 Store 与双 composer 三代矩阵先得到 **4 failed / 2 passed**。修复只调整 `get/latest`：savedFingerprint 是从实际持久快照派生的检查点，读取时按当前投影重新计算返回值，不继续信任旧算法留下的 hint；正文、frozen submission、ID、updatedAt 和磁盘记录均不改。读取结果因此绑定同一实际快照，A 删除后 B 原样保存为 no-op；B 真正编辑、新增/解决 unresolved 列表仍改变摘要并分叉新身份。没有数据库版本升级或历史数据重写；测试直接核对底层记录与版本 3 不变，未来 schemaVersion 999 的 get/latest/save/cleanup 仍拒绝且原样保留。

`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures`：**9 files / 74 passed，5.33s**。最后补充原记录/版本不变断言后，store+composer **2 files / 34 passed，3.55s**。Web check、scoped Biome 4 files、文档链接及 diff 检查通过。日志 `/tmp/capture-fingerprint-compat-{red,green,final,check,biome}.log`。本次仅本机草稿派生检查点变化，未重跑无变化的 API/PG/Chromium/全量门禁，也不改变前述环境限制。

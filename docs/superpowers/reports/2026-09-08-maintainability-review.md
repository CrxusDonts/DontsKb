# main 可维护性审查与缺陷修复

审查基于 `c80a2820`，以及本次修复后的工作区。目标是识别会让后续功能越来越难修改的结构问题，而不只统计运行错误。此前三个已复现缺陷见 [main 缺陷审查](2026-09-08-main-review.md)。下面尚未处理的结构项属于维护风险，不等于已经发生数据损坏。

## 本次已处理的根因

| 原有问题 | 修复及结构改善 |
| --- | --- |
| 本地草稿写入失败后，SPA 仍无条件离开 | 新增 `prepareDocumentDeparture`，统一跳页、新建、浏览器前进后退和退出登录的允许/拒绝结果。草稿确已持久化时仍允许离线离开；仅存在内存的编辑必须明确放弃。检查点等待后复查编辑及新上传；创建请求期间禁止继续编辑标题/正文。 |
| 分隔线命令手动替换整个节点，误删已有正文 | 复用 Tiptap `setHorizontalRule()`，删除专用节点替换代码，由原生事务处理插入与撤销。 |
| local 备份只复制目录，不检查数据库需要哪些附件 | local/S3 统一使用 `assertAssetInventory` 对照活动资源清单、大小及 SHA-256；恢复还核对目标字节。local 在校验后才发布暂存附件目录。 |

这些改动分别减少了导航规则分叉、编辑事务的自定义实现和存储驱动间的校验差异；没有增加依赖或重写保存队列。

> 后续已按用户批准方案实施五项结构调整，并整理测试入口，见 [重构与测试分层交付记录](2026-09-08-maintainability-refactor.md)。以下保留审查时的证据与建议。

## 建议优先处理的结构债务

### 1. 正文与投影的对应关系仍由各调用者保证

证据：`apps/api/src/modules/knowledge/application/document-write-port.ts:7` 把正文、链接、搜索块、附件引用作为独立输入，且 `assetReferences` 可选；`apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.ts:164` 缺省为 `[]` 后重建附件引用。创建/更新、导入和历史恢复分别组装这些字段：`apps/api/src/modules/knowledge/application/document-service.ts:43`、`apps/api/src/modules/imports/application/workspace-import-service.ts`、`apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.ts` 的历史恢复分支。

**风险：** 新增写入路径或节点时，漏传投影也能通过类型检查，事务只能保证这些输入一起落库，不能保证投影与正文一致。当前正常调用路径有提取逻辑，本次没有把它报告为已复现的丢失问题。

**最小改法：** 将正文投影集中在唯一写入边界生成，或提供各路径必须使用的准备函数，禁止业务调用者手工组装。至少先取消附件引用的可选默认。保留现有同工作区树锁、CAS、历史写入及单事务，不引入事件总线或异步投影。

**验收：** 创建、更新、导入、历史恢复的同一份含链接/图片/图表/多列正文得到一致投影；资源归属失败仍回滚整个事务。建议作为下一项独立重构，优先于继续加内容类型。

### 2. 页面组件承担了过多编辑会话状态协调

证据：`apps/web/src/features/documents/document-page.tsx:176` 同时维护标题/正文、草稿检查、恢复草稿、冲突和多个 busy 状态；历史恢复（`restoreVersion`）、草稿恢复（`restoreDraft`）、采用服务器版本（`useServerConflict`）以不同顺序协调 React 状态、SaveController 与直接或间接的缓存更新。

**风险：** 每加一种“替换当前内容”的功能，都必须记住同步多个状态来源，容易出现正文、修订号、标题和侧栏缓存不一致。按行数拆成多个文件不会消除这个问题。

**最小改法：** 提取 `useDocumentEditingSession`，由它拥有会话状态及 `restoreHistory`、`restoreDraft`、`acceptServer` 等完整操作。恢复流程用明确的状态联合表达；服务器快照写入文档/树缓存共用一个函数。页面保留布局和交互编排，SaveController 继续负责持久化顺序和 CAS。

**验收：** 历史恢复后立即编辑、存储失败重试、冲突保留副本、未来版本草稿保护和跨页恢复均保持现有行为。不要为了重构引入全局状态框架或第二套保存状态机。

### 3. 导出与删除策略通过展示文案耦合

证据：`apps/web/src/features/documents/document-page.tsx` 的 `exportDisabledReason`、`beforeExport`、`beforeTrash`。删除通过 `exportDisabledReason.replace(/导出/g, '移入回收站')` 复用规则，同时两处重复 flush 后保存状态判断。

**风险：** 修改导出文案会影响删除提示；未来两项操作的限制不同，容易把一种操作的规则误带到另一种操作。结构应表达“为什么受限”，而不是从一句中文推导策略。

**最小改法：** 用有限的阻塞原因联合类型表达草稿未检查、恢复中、上传中、冲突、存储失败等，再由操作映射文案；复用“flush 并要求服务器已保存”的底层检查，保留两项操作自己的准入规则。与“已有安全草稿即可离开”的导航规则保持清晰区别。

**验收：** 导出和回收站各自覆盖 offline、storage-error、conflict、uploading，断言操作有没有执行，而不只断言错误字符串。

### 4. 历史内容格式与当前编辑器行为扩展混合

证据：`packages/editor/src/content-version.ts:19` 用 `createEditorExtensions` 构造所有版本的 schema；`packages/editor/src/tiptap/create-editor-extensions.ts:38` 同时配置节点/属性、Placeholder、查找替换、块命令和 UniqueID。当前版本字面量也在多个位置重复。

**风险：** 修改当前节点定义或升级扩展包，可能同时改变旧版本的校验语义；服务端内容校验还依赖并不需要的交互配置。目前的版本条件和迁移测试提供了保护，但依赖方向仍可以收紧。

**最小改法：** 将纯 schema 组成与浏览器行为扩展分开；统一版本常量。只有发生不兼容变化时才保留对应旧节点定义，不复制六整套编辑器。继续用旧格式 fixtures 和明确迁移验证兼容性。

**验收：** 各支持版本的旧 fixtures、非法属性、未来版本拒绝及投影契约保持稳定；浏览器仍具有完整 UniqueID、撤销和命令行为。

### 5. 标题规则没有唯一归属

证据：`apps/api/src/modules/knowledge/interfaces/http/document.dto.ts:27` 使用 trim/min/max；导入服务单独检查标题长度和空白；`apps/api/src/modules/knowledge/domain/document.ts:106` 的创建及后续修改直接接受 title。

**风险：** HTTP、导入和以后新增的应用入口可能得到不同规则，尤其空白处理与长度检查的先后顺序。领域对象本身不能保证标题满足业务限制。

**最小改法：** 用纯领域函数统一标题归一化与验证，创建/修改共用；HTTP 负责输入形状与错误映射，导入保留逐项错误定位。无需引入 Title 类或通用校验框架。

**验收：** 空白标题、首尾空白、最大长度边界在创建、重命名、导入路径一致，并检查历史恢复是否需要单独的兼容策略。

## 建议保留的设计

- 模块化单体适合目前单用户、单工作区的规模，无需拆微服务。
- SaveController 的本地草稿先行、写入串行化与修订协调是必要复杂度。不要为了减少行数删掉队列或改为直接请求保存。
- 同工作区树变更的事务边界、导入的预检/资源准备/批量提交、不可变历史值得保留。
- slash 命令的有限分支各有不同编辑语义，不必仅为消除 switch 引入可配置插件注册框架。

## 后续顺序

先收紧正文写入和投影的唯一入口；再提取编辑会话操作，并顺手解除导出/删除文案耦合。之后分离 schema 与行为扩展，最后统一标题规则。每步独立提交、保留现有失败路径回归，不把五项合成一次大改。

本次结构审查不等于穷尽所有缺陷；验证范围与环境限制见下方交付记录。

## 验证记录

- `turbo run test check build --force --concurrency=2`：缓存命中为 0；类型检查和构建通过，API 305、editor 160、api-client 5 项测试通过。Web 首轮 457 通过、1 个已有页面移动/搜索导航用例在 5 秒超时。
- 随后串行运行完整 Web suite（`vitest run --maxWorkers=1`）：65 个文件、458 项全部通过，保留原测试超时阈值，没有删改失败断言。Web 类型检查在最终测试夹具落地后再次通过。
- `test:backup`：21 项通过；新增失败路径使用 fake PostgreSQL CLI 验证真实备份/恢复脚本控制流，不等于真实数据库恢复演练。
- `test:artifact`：4 项通过，实际启动构建后的 API；`test:tooling`：30 项通过。
- Root 最终独立运行 Chromium/WebKit：分隔线与离开保护共 30 项通过。覆盖真实键盘输入/撤销、IndexedDB 写入失败、五个离开入口和延迟创建时的编辑禁用。测试使用内存文档/会话替身，无日常数据写入。
- 浏览器夹具早期出现 Chromium 后退/前进失败；隔离默认路由实例、使用 history 工厂并重启测试服务后，独立审查者重复原生 Back/Forward 三轮通过，Root 最终整套复核也通过。未根据未确认的根因额外改写生产导航机制。
- `git diff --check` 通过。独立测试 Vite 已停止。

未执行真实 PostgreSQL 集成/认证、MinIO/R2 联调、容器迁移镜像检查、真实联合恢复和物理中文输入法验收。本轮未改数据库结构、接口或认证协议，未操作日常数据库、部署、提交或推送。验证日志存于忽略提交的 `.superpowers/reviews/main-c80a2820-remediation/`。

# 非Agent基本迁移：总目标与完成审计

后续更新：对外内容操作与CLI已按新协议继续实现，见[内容操作](../features/content-operations.md)
。本页下方旧compile/changes延后说明属于当次范围，不是当前能力边界。

用户目标：继续迁移，至少完成除了Agent以外的基本迁移。本轮代码与本地验收已完成，逐项证据见[验收记录](../verification/2026-11-07-java-migration.md)
；下方保留实施过程和接口冻结记录。无旧数据接管、旧API兼容或生产变更要求，但现有客户端的非Agent基本体验需要真正接入Java。

## 权威参照和边界

源产品参照为DontsKb的当前docs/product.md、docs/user-guide.md、apps/api/src/modules及实际客户端调用，不继承历史计划的完成状态。保留现有Web/Tiptap工作区、草稿/修订/输入保护及桌面/移动共用能力；不另建一个简化编辑器冒充迁移。不连接或改写旧数据库、对象存储或生产；不提交、推送、部署，除非用户另外授权。Agent运行、对话、审批、AI收集enrichment和模型/Tavily/Langfuse配置延后。

## 完成矩阵（代码+实际使用证据均需满足）

- [x] 认证与会话：Java opaque Bearer接入Web；账号scope/持久凭据/注销/跨标签页/桌面移动origin策略一致；扩展等非Agent客户端设备授权与撤销。
- [x] 现编辑器完整正文：native
  Tiptap节点/marks/attrs直接读写，支持任务/表格/提示/折叠/颜色/高亮/内部链接/资源/图表/HTML/布局；稳定blockId、结构/Unicode/预算校验及无损往返。
- [x] 基本写作：真实UI登录、新建、读取、编辑/自动保存、刷新重开、重命名、创建幂等、原子父位置、修订冲突、失败草稿保留。
- [x] 页面组织：树读取/移动/排序、收藏/最近访问、回收/恢复与文档属性、标签全链路。
- [x] 个人偏好：theme、documentFont、documentWidth真实持久化，失败状态与账号隔离。
- [x] 知识关系：内部链接与普通同源页面链接投影、引用与反链、来源块/目标块/上下文；创建/保存/恢复/导入统一事务。
- [x] 搜索：标题/正文/块定位摘要、标签/子树/时间/范围过滤和有界分页；加入收集内容；不以截断结果替代真实分页。
- [x] 私有资源：上传/鉴权字节、PNG等图片、文件、图表源/预览、HTML资源用途校验和历史保护；客户端NodeView实际读取；不引入HTML脚本到主页面。
- [x] 历史：列出/读取/手工检查点/恢复，当前与历史正文完整、恢复生成新修订、错误归属拒绝。
- [x] 收集箱：基础CRUD、类型/来源/备注、资源、创建幂等、CAS、筛选分页、归档/回收恢复、关联与预览后整理/合并/批处理；网页元信息预览不依赖AI。
- [x] 导入导出：多文件Markdown/HTML与工作区ZIP预览、路径/资源预算、附件/标签/层级/链接映射、整批创建原子性、选择页面/后代和附件实际可解包往返。
- [x] 发布：站点配置/文章/标签、预览确认发布/撤回、独立公开快照/授权媒体、匿名博客实际读取/搜索/归档/feed/sitemap；AI填写可排除。
- [x] 客户端与开发入口：Web默认Java API、统一Response解包、类型来源、SPA/代理；桌面/移动/扩展/SDK的非Agent基本调用按实际使用接入；Agent入口明确延后，无假数据或静默成功。
- [x] 交付基建：新后端本地Docker/配置、备份恢复、正式镜像及运行说明/HTTP契约/技术决策；新系统数据库和附件联合验证，不冒充生产交付。
- [x] 最终验收：Mockito功能回归、专用Testcontainers
  PG/Redis/S3、真实浏览器保存/草稿/冲突/资源/导入导出/收集/发布操作及负向归属；服务与自己创建资源清理；当前goal仅在本矩阵逐项有权威证据后complete。

## 已完成范围与验收边界

本矩阵指新Java系统的非Agent基本链路，现有Web、Astro reader、CLI和MV3扩展已有实际Java联调。桌面Rust测试与Android
debug构建通过，但物理输入法、真机、系统钥匙串、原生发布及生产部署不在本轮验收结论内。旧CLI的compile/changes/blocks/bounded/media-prepare等细粒度协议明确不兼容，现有Java入口直接报告不支持，不回退旧服务。Agent、AI整理与模型配置延后；不迁移旧数据。

## 第一轮四条并行实现（实施记录）

1. A独占知识导航/账号偏好：knowledge的navigation-state功能包和settings Maven模块、V9迁移、测试与专题；先提供实际用例测试再实现。root负责parent/app
   POM及共享OpenAPI。冻结路径见任务消息，不改正文与MybatisDocuments。
2. B独占native正文：新domain/content/editor包、DocumentContent的v4 editor分支、资源validator的native用途支持、V10、固定editor
   fixtures/测试和正文专题。保留v1..3已有局部工作解释，正式客户端使用v4原生Tiptap；不逐节点有损翻译。root后续给Markdown适配分离任务，B先不改codec。
3. C独占客户端认证与Java传输：DontsKb packages/api-client新增明确Java契约生成/统一响应解包，以及Web
   auth/accountscope/登录UI/平台会话接入。不要伪造JWT刷新或workspaceId，不以旧生成schema断言新响应。先测试核心存储和请求行为再实现；相关原生origin策略依据实际调用修改。
4. Root：总矩阵、真实运行验收、幂等创建/页面组织事务、关系和搜索接口、模块依赖/静态OpenAPI/源契约；按互斥路径安排后续收集/导入导出/发布三条实际功能，不将它们降级为文档待办而宣称完成。

## Native正文接口冻结

新系统公开外壳 `{schemaVersion:4,editor:{type,attrs,content,text,marks:[{type,attrs}]}}`
；旧局部root为空，v1..3则editor为空。字段不能两套同时有值。EditorNode/EditorMark为纯Java不可变值，attrs按实际节点/mark白名单校验且保留明确null/默认值，不使用任意Map绕过规则。内容语义匹配当前Tiptap
schema10，但新版本号是本系统v4，不意味着接管旧版本数据。HTTP客户端只拆封装，不改getJSON的节点树。

DocumentContent.plainText/assetReferences在v4分派原生投影，旧v1..3照原规则。新EditorAssetReference提供assetId/blockId/用途/对应声明元数据，校验所有归属、图片/HTML/图表源预览用途与必要的filename/mimeType/size一致性；现当前/历史ID引用表继续同事务保护。内部链接与块检索投影基于同一个最终native快照。

客户端保持同一快照的title+content+baseRevision，树移动不伪造正文revision。创建operationId必须有Java真正幂等回执及原子parent位置支持再接自动重试。opaque凭据用新协议账号/origin范围存储，不读取或转换旧刷新凭据；无真实API的功能保持真实未完成状态，不返回假空集合。模块实现由root统一Maven验证；不在共享target并发运行。

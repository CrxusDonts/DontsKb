# 架构

[文档导航](README.md) · [客户端与后端边界](client-backend-boundary.md)

## 唯一业务后端

DontsKb 是完整产品 monorepo，backend/ 是 Java25/SpringMVC 模块化单体。后端八模块为 common、identity、asset、knowledge、capture、blog、agent、backend-app；PostgreSQL/Flyway/MyBatis-Plus 保存权威业务状态，Redis/Redisson 支撑会话与临时协调，S3 保存不可变私有字节。Java 模块、事务和维护细节以backend/docs/architecture.md、backend/docs/operations.md 为准。

```mermaid
flowchart LR
  Clients[Web / Tauri / CLI / 扩展] --> Entry[统一网页入口]
  Entry --> API[Java Spring MVC API]
  Entry --> Reader[Java 博客页面]
  Reader --> API
  API --> PG[(PostgreSQL / Flyway)]
  API --> Redis[(Redis)]
  API --> S3[(私有 S3)]
```

## 客户端职责

- apps/web 保留编辑器、页面树、收集、发布、偏好、设备授权及个人 Agent。`features/shell/app-shell.tsx` 提供侧栏、顶栏、右侧面板与移动抽屉的布局插槽。`shared-shell.tsx` 复用账户菜单、快捷键和 Agent 面板，`shell-commands.ts` 生成公共导航与主题命令。`WorkspaceShell` 装配文档相关功能，`WorkspaceAppFrame` 为独立页面提供外壳；两者不再分别维护公共命令表。`DocumentWorkspaceHost` 保持外壳挂载，文档模块继续负责草稿、保存与离开保护。
- packages/editor 是本地 Tiptap 模型、Markdown 与编辑操作；本地编辑版本与 Java schemaVersion=4 传输封装分离。document-contract 只做明确适配，不建立第二套服务端兼容协议。
- packages/api-client 保存唯一 Java OpenAPI 镜像与生成类型；backend-client 统一业务 envelope，附件原始下载保留二进制。
- packages/sdk 通过根入口 `@dontskb/sdk` 导出 `createClient` 及客户端类型；apps/cli 与浏览器扩展使用同一协议和既有 java-v1 存储命名空间，不认领旧凭据或待发送队列。
- backend/blog/frontend 在打包时构建博客浏览器资源；Java 渲染已发布快照与预览并提供资源，Caddy 代理公开路径时去除应用凭据。原生壳只承接安全存储、文件、桥接和系统集成，不运行后端。无生产消费者的旧 `blog-content` 渲染包已移除。

## Feature 内部组织与公开入口

文件按共同变化的功能归组，组件、控制器、API 与相关类型可以共置，不按扩展名拆成全局目录。

| Feature | 内部功能组 |
| --- | --- |
| editor | clipboard、menus、toolbars、node-views、selection、insertion |
| documents | editing、history、references、tags、creation |
| captures | composing、listing、detail、workflow |
| personal-agent | conversation、runtime、settings、approval，以及 composer、messages、proposals、code |
| workspace | tree、panels、navigation；页面与外壳入口留在根部 |

跨 feature 使用的具体模块列在 `apps/web/feature-boundaries.json`，内部实现不能自动成为新的公开入口。直接模块入口限制跨 feature 耦合，也避免文案等轻量逻辑经由组件文件引入无关运行时依赖。例如 `AgentSelection` 独立于会话组件，收集卡片文案独立于卡片 UI；不使用全量聚合导出。

## 平台与应用装配

`platform` 提供传输、存储、原生生命周期和应用动作通道，不导入 `app` 或业务 feature。启动仍先完成平台初始化，再加载应用；会话客户端因此获得正确的 origin 与安全存储。

桌面与移动回调向 `platform/app-actions.ts` 派发导航、返回和快速收集动作。应用在 React 提交后注册 `app/native-actions.ts` 的处理器；注册前的动作保序等待，导航继续经过原有离开保护。原生分享提交属于收集业务，位于 `captures/composing`。

## 保存、审批与数据

正文、blockId、baseRevision、不可变历史和事务投影由 Java 校验与提交。Web 先持久化本地草稿，再提交；服务器确认只清理相应草稿，未知结果先核实。个人 Agent 的框架执行状态不等于业务提交，正式修改需提案、授权和回执，见 [Agent 运行](agent-runtime.md)。

## 运行与维护

开发入口委托服务端 workspace.py；客户端 compose.yaml 仅构建 Web，显式配置 JAVA_API_UPSTREAM。Java 镜像由服务端 Dockerfile 构建，数据库迁移只归 Flyway。旧 Nest/Pi、Drizzle、旧自动部署和旧备份恢复链已删除；当前没有自动 SSH 生产切换。数据服务、停写联合备份和空目标恢复见 [运维说明](operations.md)。

当前本地文档草稿只读写当前版本的 sessions 表，旧 drafts 表保留但不再参与合并。账号、编辑会话和版本不匹配时保留原始行；未来版本不可被当前保存或确认响应覆盖。收集草稿继续使用原数据库命名空间；现行 owner、指纹和附件结构在事务内复验。打开低于 Dexie v3 的旧库会被拒绝，避免触发已存在的 v3 receipts 删除迁移；当前库照常恢复，不为清理兼容代码另建 namespace。

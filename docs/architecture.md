# 架构

[文档导航](README.md) · [Java-only 边界](java-only.md)

## 唯一业务后端

DontsKb 是客户端 monorepo，同级 DontsKb-server 是 Java25/SpringMVC 模块化单体。后端八模块为 common、identity、asset、knowledge、capture、blog、agent、backend-app；PostgreSQL/Flyway/MyBatis-Plus 保存权威业务状态，Redis/Redisson 支撑会话与临时协调，S3 保存不可变私有字节。Java 模块、事务和维护细节以服务端 docs/architecture.md、docs/operations.md 为准。

```mermaid
flowchart LR
  Clients[Web / Tauri / CLI / 扩展] --> Entry[统一网页入口]
  Entry --> API[Java Spring MVC API]
  Entry --> Reader[Astro reader]
  Reader --> API
  API --> PG[(PostgreSQL / Flyway)]
  API --> Redis[(Redis)]
  API --> S3[(私有 S3)]
```

## 客户端职责

- apps/web 保留编辑器、页面树、收集、发布、偏好、设备授权及个人 Agent。`features/shell/app-shell.tsx` 负责渐变外壳、232px 侧栏、顶栏、340px 共享右侧面板及手机抽屉/底部导航；`WorkspaceAppFrame` 为设置和 Agent 页面提供薄包装。`WorkspaceShell` 保留保存、草稿和离开保护，并把业务内容接入插槽。`Sidebar` 与 `KnowledgeSidebar` 组合业务入口、首页、收藏、页面树和账户菜单；`CommandPalette` 复用搜索数据并承载全局命令。`useShellLayout` 保存侧栏折叠状态和详情栏偏好，Agent 面板不自动恢复；`useShellShortcuts` 处理含组合输入保护的快捷键。
- packages/editor 是本地 Tiptap 模型、Markdown 与编辑操作；本地编辑版本与 Java schemaVersion=4 传输封装分离。document-contract 只做明确适配，不建立第二套服务端兼容协议。
- packages/api-client 保存唯一 Java OpenAPI 镜像与生成类型；backend-client 统一业务 envelope，附件原始下载保留二进制。
- packages/sdk 的根入口与 /java 导出同一个 Java 客户端；apps/cli 与浏览器扩展使用同一协议和既有 java-v1 存储命名空间，不认领旧凭据或待发送队列。
- apps/blog 使用公开快照和独立预览能力；不接收应用 Bearer。原生壳只承接安全存储、文件、桥接和系统集成，不运行后端。

## 保存、审批与数据

正文、blockId、baseRevision、不可变历史和事务投影由 Java 校验与提交。Web 先持久化本地草稿，再提交；服务器确认只清理相应草稿，未知结果先核实。个人 Agent 的框架执行状态不等于业务提交，正式修改需提案、授权和回执；生产开关保持关闭，见 [Agent 运行](agent-runtime.md)。

## 运行与维护

开发入口委托服务端 workspace.py；客户端 compose.yaml 仅构建 Web/Astro，显式配置 JAVA_API_UPSTREAM。Java 镜像由服务端 Dockerfile 构建，数据库迁移只归 Flyway。旧 Nest/Pi、Drizzle、旧自动部署和旧备份恢复链已删除；当前没有自动 SSH 生产切换。数据服务、停写联合备份和空目标恢复见 [运维说明](operations.md)。

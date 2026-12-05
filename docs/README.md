# 文档导航

[返回项目首页](../README.md) · [客户端与后端边界](client-backend-boundary.md)

这里是仓库知识的入口。按任务进入对应专题；需要判断产品范围或体验取舍时阅读[产品与工程共识](product.md)，无需为每次修改通读文档。

## 如何解释仓库知识

当前行为依次以代码与公开契约、下方“当前产品与工程”专题、可执行测试为依据。专题文档描述已经交付的行为，内容变化时应与代码一起更新。

## 当前产品与工程

| 文档 | 适合查阅的内容 |
| --- | --- |
| [产品与工程共识](product.md) | 产品定位、体验原则、核心对象、范围和取舍顺序 |
| [个人博客](personal-blog.md) | 独立 Pure 风格站点、手动发布、媒体授权与可选部署 |
| [使用指南](user-guide.md) | 打开即编辑、命令面板、收集箱、Agent、设置、发布与登录会话 |
| [收藏、搜索筛选与版本对比](navigation-and-history.md) | 常用页面入口、组合搜索及恢复影响预览 |
| [导入与回收站](imports-and-trash.md) | 批量导入、资源映射、页面子树删除与恢复 |
| [收集卡片](capture-cards.md) | 多端收集、瀑布流与阅读灯箱、安全快照、AI 理解、轻追记与一步转正 |
| [内置助手](internal-agent.md) | 模型与搜索设置、历史上下文、提案确认、Langfuse Cloud 和当前边界 |
| [DontsTool 知识库插件](tool-plugin.md) | 紧凑文章编辑、收集箱、快速收集与 WKWebView bridge |
| [Flutter macOS 客户端](../apps/flutter_client/README.md) | 原生 macOS 桌面客户端、编辑器宿主、钥匙串与构建打包 |
| [Android 客户端](android.md) | 折叠屏布局、系统分享、本地草稿、Keystore 与签名 APK |
| [开发指南](development.md) | Java 联调、协议生成、客户端验证与工作树边界 |
| [架构与数据模型](architecture.md) | 唯一 Java 后端、客户端包职责、保存与资源边界 |
| [测试与环境说明](testing-and-environments.md) | 按影响范围选择测试、数据库与浏览器隔离 |
| [Git 提交规范](commit-convention.md) | 中文提交格式、类型、scope、拆分原则与本地 hook |
| [生产运维手册](operations.md) | 显式 Java 上游、停写联合备份与空目标恢复 |
| [内容定义与分层校验](content-contracts.md) | 共享节点规则、局部校验、结构化错误与投影边界 |
| [媒体操作与生命周期](media-operations.md) | 图片/图表替换、净变更摘要、孤立资源保护 |
| [文档变更 API](content-changes-api.md) | 按块读取、预览、原子提交与幂等重试 |
| [收集卡片 API](captures-api.md) | Java 收集引擎 v2：卡片、视图分页、快照、AI 理解、追记、转正与回收站 |
| [附件 API](assets-api.md) | 上传申请、完成校验、私有读取与错误响应 |
| [浏览器扩展](../apps/browser-extension/README.md) | Chromium 开发者模式安装、设备授权、选区收集与队列 |
| [Node.js SDK](../packages/sdk/README.md) | 认证会话、可恢复变更和附件流程 |
| [Native 设计系统](design/design-system.md) | 液态玻璃（方案 A）全端视觉规范、明暗 token、`@dontskb/ui/kit/*`、Flutter 原语与开发画廊（视觉母本见 [DESIGN.md](../DESIGN.md)） |
| [Agent 运行协议](agent-runtime.md) | Java 问答、研究、文章/收集审批、受控 MCP 与记忆，权威任务、SSE、预算与恢复；旧 Pi 路径永久关闭 |
| [CLI 使用指南](cli.md) | 外部 Agent 命令行客户端：设备授权、读取、原子变更、图片/图表/附件与渲染器 |
| [编码代理协作指南](../AGENTS.md) | 实现边界、验证与交付约定 |

## 历史参考

- [内置助手架构审查](internal-agent-architecture-review.md)：早期 Node/Pi 阶段的状态归属、历史存储与连接绑定审查记录（已退役，仅作历史背景）。
- [旧版公共组件说明](components.md) · [旧版工作区表面](ui-surfaces.md)：已被[Native 设计系统](design/design-system.md)取代。

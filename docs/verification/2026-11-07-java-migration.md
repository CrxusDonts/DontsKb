# Java非Agent基本迁移本地验收

日期：2026-11-07。后端目录`DontsKb-server`，客户端目录`DontsKb`
。结果来自本轮实际执行；未提交、推送或部署，未访问旧数据。范围见[迁移矩阵](../plans/2026-11-07-non-agent-migration.md)。

## 已交付形态

Maven十一模块、一个可执行Spring Boot应用。知识库原生Tiptap
v4写入、幂等创建、CAS历史与恢复、树与导航、标签与偏好、全文及收集检索、私有资源、收集整理、普通网页元信息、快照发布、Markdown/HTML/原生ZIP交换均已实现。现有Web与Astro
reader接入Java；SDK、CLI和MV3扩展使用明确的新协议与凭据命名空间。Agent入口关闭，源码保留。

统一业务响应为`{code,desc,data}`
，二进制/XML下载使用显式媒体协议。OpenAPI当前83个路径、210个schema；契约测试检查全部本地引用、operationId唯一及错误码枚举与正式ErrorCode完全一致。客户端vendored
OpenAPI及生成类型已同步。

## 实际执行

| 本轮命令或入口                                                                                                         | 结果与证据                                                                                                                                                                                |
|------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `./mvnw -B -ntp spotless:apply clean verify -Pintegration`                                                             | 十一模块通过，300项快速回归及59项真实集成通过；含正式Dockerfile镜像启动。日志`/tmp/donts-wave5-full.log`                                                                                  |
| `./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=DeviceAuthorizationIT,MaintenanceIT,WorkspaceExchangeIT` | 最终设备注销回归4项及交换4项通过；首次MaintenanceIT因测试附件字段映射失败，修正夹具后按下一行重跑，不将这次命令整体记为成功。日志`/tmp/donts-final-adapters.log`                          |
| `./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=MaintenanceIT`                                           | 306项快速回归及真实维护恢复1项全部通过。日志`/tmp/donts-maintenance-repaired.log`                                                                                                         |
| `./mvnw -B -ntp spotless:apply verify`                                                                                 | 最后仅清理Jsoup Document全路径引用后，306项快速回归及JAR打包再次通过。日志`/tmp/donts-final-package.log`                                                                                  |
| `python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb --skip-blog-build`                          | 本轮reader已构建；真实客户端23组全部通过，无业务API拦截。报告`.local/client-tests/d9d4aa216f0a/browser-report.json`                                                                       |
| `corepack pnpm --filter @dontskb/web test`                                                                             | 172个文件、1134项全部通过。日志`/tmp/donts-java-web-all-repaired.log`；设备标签文案修改后又跑对应8项通过                                                                                  |
| 客户端各包`check`、build及实际产物测试                                                                                 | Web、API client、SDK、CLI、扩展类型检查通过；SDK120项、CLI170项、扩展35项，相关产物测试通过。API client最终9项通过。Astro39项、check与build通过                                           |
| `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --locked`                                                | 桌面Rust12项通过。日志`/tmp/donts-java-desktop-test.log`                                                                                                                                  |
| Android debug实际构建                                                                                                  | Web/Vite、Rust、Gradle成功，APK位于客户端`apps/mobile/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`。日志`/tmp/donts-java-mobile-debug-build2.log` |
| `python3 -m unittest discover -s scripts/tests`                                                                        | Python21项通过，覆盖文档、开发/验收隔离与维护入口                                                                                                                                         |

当前Failsafe报告覆盖17个集成类、61项，失败/错误/跳过均为0。它们来自上述完整执行和受影响部分重跑，
**不是声称最后一次重新运行了全部61项**。Mockito测试按功能组织；数据库事务、Redis会话及S3行为另用自建Testcontainers与实际JAR验证。

最终JAR SHA-256：`79c72dcf4ac7d92badce234b925a9344740812fe6db552368237a05e5180f4d7`
。真实客户端23组使用最后一次无行为变化的import清理之前冻结的JAR；清理后重新通过快速回归并打包。

## 真实客户端23组

1. 登录与认证工作区。
2. 新建、标题Enter焦点、原生正文自动保存和刷新重开。
3. 真实修订冲突、导航、全局检索及历史检查点。
4. 原有收集composer保存并重新加载。
5. 收集合并预览不写入，明确确认后生成原生知识页面。
6. 网页预览worker拒绝私网地址，显式重试仍保留原文与修订。
7. 冻结发布快照通过现有Astro reader匿名读取。
8. 原有发布向导、隔离reader预览及明确确认。
9. 私有S3上传与图片NodeView实际加载鉴权字节。
10. 网络失败保留本地草稿，显式重试后保存与重开。
11. 浏览器批准设备，在设置撤销且保留浏览器会话。
12. 构建后的CLI经真实Web授权、读取原生正文、创建收集、下载私有字节及注销撤销记录。
13. 原有导入对话框预览不写入，然后原子导入Markdown与HTML。
14. 原始HTML经私有字节在嵌套隔离iframe中真实呈现，脚本不污染主页面。
15. 原有导出对话框实际下载含原生manifest与私有附件的ZIP。
16. 页面树菜单真实移动且正文revision不变。
17. 收藏与最近访问持久化。
18. 属性编辑器创建并保存归属标签。
19. 阅读偏好保存至账号并在刷新后恢复。
20. 搜索打开原生页面，内部导航与反链读取真实投影。
21. 历史UI创建检查点并恢复为新的CAS修订。
22. 当前页回收及回收站恢复，保留正文/标签并回到根。
23. 构建后的MV3扩展经真实Web授权并将公开文章收集到Java。

## 维护与隔离

[维护工具](../operations.md)
真实验收联合PostgreSQL和S3备份，恢复到新角色/新库名与空桶，核对当前与历史正文、手工附件、资源字节，并拒绝损坏归档和非空目标。恢复后重新启动JAR与新Redis，旧令牌失效，账号可重新登录。

所有真实测试只使用本次专用容器、账号、进程和随机回环端口，不读取客户端`.env`
、不回退日常数据库，不使用生产或旧配置。客户端脚本退出后已清理自身容器、进程、临时凭据和冻结JAR；保留权限受限的诊断日志和不含凭据的报告。未启用认证trace/HAR。

## 验收边界

- Agent运行/对话/审批、AI收集增强、模型与远程SaaS调用延后。
- 旧CLI细粒度compile/changes/blocks/bounded/media-prepare协议未迁移，Java入口明确报告不支持；基础读写、CAS、Markdown及工作区导入导出已有新协议。
- 不兼容旧API、旧凭据或旧数据库；不接管旧附件。
- Chromium不能证明物理中文输入法、Android真机/折叠姿态、macOS钥匙串和原生安装体验；Android只完成debug构建，未制作或发布正式安装包。
- 本地正式镜像启动不等于远程CI或生产交付；本轮未提交、推送、部署，也未声明公网服务已切换。

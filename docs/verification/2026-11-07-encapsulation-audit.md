# 全工程封装与抽象检查

[文档导航](../README.md) · [执行计划](../plans/2026-11-07-encapsulation-audit.md)

## 范围与判断

覆盖十一个 Maven 模块，按公共接口、领域对象、关键用例、存储/协议适配和架构门禁检查；库存约 330 个生产 Java
文件。三组并行审查分别检查公共基础/身份/附件/偏好、知识、收集/检索/发布/交换，主流程复核问题与跨模块规则。这是结构与关键行为审查，不是对每行代码无缺陷的证明。

业务模块划分与务实 DDD 方向成立。保留具体正文节点、类型化属性及节点自身规则；协议工厂的显式分派、Markdown/HTML 格式适配及简单查询直连
Mapper 具有实际职责，不因文件较长就引入策略注册表、通用 visitor 或空转仓储。公共工具保持真实共用语义，不增加万能
BaseService/CommonUtils。

## 已落实的改善

| 问题                                                 | 调整与收益                                                                                                                                                               |
|------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 登录、设备请求各自实现同样的 Redisson 分钟限流       | 单一 `RedissonIdentityThrottle` 实现两个已有端口；保留既有 key、额度、地址优先顺序与 TTL，不新增转发层                                                                   |
| 设备应用服务反向导入 infrastructure 配置             | 不可变 `DeviceIdentityProperties` 移到实际使用它的 application.device，保留配置绑定与可信 origin 校验                                                                    |
| `polled(now, true)` 可把未经批准的请求直接变成已兑换 | 拆为记录轮询和兑换；`consume` 自身检查批准状态、可信 owner 和有效期，应用层继续协调锁、事务及 Redis 会话                                                                 |
| `Document` 直接构造绕过标题规则                      | 标题规范统一到 compact constructor，工厂和保存复用；不把当前工厂已有保护误报为 HTTP 越权                                                                                 |
| mark 的用户标题不计入正文预算                        | `EditorMark` 声明自身 title 的 UTF-16 长度，整篇统一累计；技术性 href/color/target 等仍不计用户文字预算                                                                  |
| 媒体“显式下载授权”与“强制附件响应”混为一位           | `MediaBinding` 分别保存 `downloadAllowed` / `download` 并封装用途判断；同资源图片/附件可以共存，矛盾授权组合在构造时拒绝                                                 |
| 导入服务手拼字符串状态与结果，领域对象允许矛盾状态   | `ImportState(code, desc)` 与 `ImportOperation` 自身状态转换；终态不可推进，未完成不带成功页面，上传清单不丢失；`ImportReceipt` 统一 JSON 编码边界，不让 Jackson 进入领域 |
| 架构测试只约束部分调用方和目标模块                   | 扩大为全部当前业务模块的公开契约检查，继续明确放行原生正文纯值；增加公共基础不能反向依赖业务/Spring 的约束                                                               |

`MediaBinding.downloadAllowed` 是唯一新增公开字段；服务端 OpenAPI、客户端契约快照和生成类型一起更新。导入状态仍输出原有小写
code，业务 HTTP 状态和响应结构不变。

## 保留的整理候选

- `PublicationSnapshot` 的文章/站点字段组合可以进一步用判别类型和命名工厂表达。当前两个创建用例已经给出正确组合，本轮没有发现外部输入可绕过的调用；这属于后续领域模型整理，不能用一个庞大继承体系替换简单快照。
- `CaptureWorkflowService` 的材料到节点转换可在后续调整材料规则时独立为完整的纯转换职责；目前不因类较长就拆成每个节点一个服务。
- `KnowledgeReferences` 的批量输入与归属检查更接近应用查询职责。当前已经采用明确 SQL 查询边界，后续与引用查询改动一起整理位置；不为移动包再加一层纯委托接口。

## 本次验证

本轮在并行正文清理结束后，使用最终当前源码统一编译、打包和运行。没有复用冻结旧 JAR 作为本轮产物。

| 实际命令                                                                                                                                                           | 结果                                                                                                |
|--------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------|
| `./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=BackendHttpIT,DeviceAuthorizationIT,NativeEditorIT,PublishingIT,WorkspaceExchangeIT,DocumentMediaIT` | BUILD SUCCESS；55组319项快速测试、6组30项真实集成，失败/错误/跳过均为0；2026-11-07 12:52:58 +08完成 |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`      | 成功同步客户端契约快照和生成类型                                                                    |
| `corepack pnpm --filter @dontskb/api-client check`                                                                                                                 | 通过                                                                                                |
| `corepack pnpm --filter @dontskb/web check`                                                                                                                        | 通过                                                                                                |
| `python3 scripts/check_docs.py`                                                                                                                                    | 63份Markdown，0个失效本地链接                                                                       |
| 两仓 `git diff --check`                                                                                                                                            | 通过                                                                                                |

真实集成使用测试自身创建的 PostgreSQL、Redis、SeaweedFS 与本次真实
JAR，覆盖设备兑换/会话、正文/历史/严格schema、媒体、发布冻结与撤回、ZIP导入导出/幂等/事务回滚及公开HTTP。并行审查后的独立复核未发现本轮需修复的剩余回归。

主构建日志：`/tmp/donts-encapsulation-audit-verify.log`。知识规则回归先在当前源码私有编译目录观察到3项预期失败，修改后23/23通过，随后纳入上面的正式319项；对应日志
`/tmp/donts-knowledge-title-budget-red.log` 与 `/tmp/donts-knowledge-title-budget-green.log`
。最终统计取本轮命令实际输出，不累加历史XML或重复测试。

本轮没有重跑全部64项集成、正式Dockerfile镜像构建、24组浏览器脚本或原生安装包验收；没有修改浏览器输入事件流程。此前验收只证明其各自指定阶段，不冒充本轮结果。

本地修改未提交、推送或部署。

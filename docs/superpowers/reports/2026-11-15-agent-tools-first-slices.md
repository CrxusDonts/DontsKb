# Agent 工具、执行与交互：首批实施记录

日期：2026-11-15（Asia/Shanghai）。状态：首批切片已集成验收，整体18项计划仍在实施。依据[设计](../specs/2026-11-15-agent-tools-execution-interaction-design.md)与[实施计划](../plans/2026-11-15-agent-tools-execution-interaction.md)。

## 实际落地

- 能力冻结：V51新增`agent_task_capabilities`。任务准入与连接范围、工具/ASK目录、作品类型、技能固定版本及沙箱能力在同一事务保存；引擎按owner/task读取并约束装配。新通用任务缺快照拒绝，不能按后来配置扩权。迁移前任务显式legacy；现有五种其他任务类型显式沿原Harness，避免改变其契约。
- 提示词：空材料不添加空USER消息；个人与沙箱提示分段，去除重复角色。v2对象schema和版本引用尚未启用，随任务2闭环。
- 流式存储：`StreamFenceRow`替代delta/thinking的重型任务投影，仍先锁会话、再锁任务/运行，校验归属、目标、session摘要、fence及lease。正文、事件、sequence同事务提交，提交后通知。
- 材料与步骤：显式区分加载、空态、首次/分页错误；分页失败保留内容，kit按钮重试；材料单一关闭，尊重减少动效。切换/关闭取消请求并拒绝迟到结果。独立审查发现过外层步骤关闭仍接收详情结果的问题，已以迟到成功/失败两项红绿测试修复并定向复审。

本批未改公开HTTP契约：服务端OpenAPI与会话开始快照一致，无需生成类型。客户端生产`agent=false`、`legacyAgentEnabled=false`保持。未提交、推送、合并或部署；其他并行工作未清理或回退。

## 红绿及审查

本地证据根目录：客户端`.local/agent-tools-execution-20261115/`，完整作者报告、独立审查、命令日志与截图保存在其中。

| 切片 | 目标红因 | 当前验证 |
| --- | --- | --- |
| 能力/提示词 | 空材料消息、重复角色、空技能多挂loader、固定目录不接受裁剪 | 定向41项；另5种任务类型执行5项；独立PG/Redis准入及回滚；独立审查无Important/Critical |
| 流式围栏 | delta原来两次读取重型任务投影 | 定向单测、真实JDBC事务/取消竞争/thinking映射；独立审查无流式代码Important/Critical |
| 性能入口/解析 | 无隔离入口；结束日志标记多算SQL；ShareLock日志未识别 | 入口与解析器先红后绿，Python全套58项通过 |
| 材料 | 失败仍加载、重复关闭、空内容冒充加载、切换/分页迟到结果 | 相关44项，Chromium合成夹具4项、浅深/窄屏/错误恢复/动效 |
| 步骤/详情 | 错误与空态重复、迟到分页/详情及关闭竞态 | 相关62项；竞态修复后定向19项及Chromium2项；定向复审通过 |

## 集成验证

服务端目录运行（外层本次Maven文件锁仅协调并行构建）：

```sh
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --reasoning-fixture encrypted --skip-format-check
```

exit 0，证据：服务端`.local/agent-tests/03cbe6e4ed31/`。没有跳过JDBC或浏览器，包含专用PG/Redis/S3、真实Java、HTTP、authenticated-fetch SSE、审批/回执及浏览器流程。快速agent测试352项（跳过8项外部服务测试），backend-app测试159项（跳过25项其他独立集成测试），Maven BUILD SUCCESS。实际运行的四类Agent IT合计41项：持久化26、MCP3、材料1、外部操作11，全部通过。新增能力存储Testcontainers IT另由定向命令验证，不把未注册到该profile的测试算入41项。

`--skip-format-check`仅隔离现有并行格式差异；本次触碰Java由作者定向Spotless并保留日志。模型传输显式为encrypted合成模式。原summary-only模式因固定版本的非加密thinking重放限制失败，保留旧失败记录，不能将本次成功写成该模式已修复。

客户端已实际运行：

```sh
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
```

材料切片时点全量211文件、1471测试通过，类型检查和构建通过；构建有大chunk警告。之后步骤/详情的定向及浏览器回归见上表，最新改动和第二批设置完成后还需再次全量回归。Biome仅检查/整理本次文件，不批量格式化。两仓文档链接与差异检查按实施进度执行，最终再核对。

真实后端材料移动端截图：服务端`.local/agent-tests/03cbe6e4ed31/screenshots/research-material-mobile.png`。其他状态截图在客户端证据根目录，名称以`material-`和`task-progress-`开头；合成状态截图不冒充后端结果。

## 同构性能实验

两侧各两个任务、每任务2000个16字节片段、目标间隔5ms。只替换四个流式生产源码文件，生产JAR哈希相同于对应前次实验。新一轮WAL及其他指标来自各自同一窗口，原始证据为客户端证据根目录的`perf-wal-baseline/`、`perf-wal-current/`。

| 指标 | 基线 | 轻量围栏 |
| --- | ---: | ---: |
| 提交片段 | 4000 | 4000 |
| SQL语句 | 28028 | 20028 |
| 重型任务投影 | 8003 | 3 |
| COMMIT | 4011 | 4011 |
| 超过50ms锁等待 | 0 | 0 |
| WAL字节 | 7551856 | 7557136 |

WAL是整个本次隔离PG集群窗口，含背景写入和取消；当前组多5280字节，不能宣称WAL改善。没有完整锁等待分布；单样本首提交/取消延迟不能支持趋势结论。原始较早run.json中的SQL计数曾多1条，修正解析器后的数据另存run-corrected.json，不覆盖原始日志。完整哈希、时点及限制见本地task-7-report.md。

## 尚未完成

版本引用/v2工具、统一宽松执行策略、完成收口、工作集/上下文、微批与调度、审批审阅、多模型切换、设置和导航等后续切片按依赖继续。任务7批次DTO/appendDeltas明确随任务8首个调用者实现，避免未使用接口。任务11新outcome等依赖任务3的部分仍未完成。

真实供应商模型、真实外部MCP/E2B、已有数据库原地升级、物理中文输入法、真机软键盘、原生壳及屏幕阅读器未由本轮首批证据证明。后续真实模型验收不能以合成提供方替代。

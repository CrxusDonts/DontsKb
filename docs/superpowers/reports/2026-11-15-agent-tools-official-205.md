# 官方 AgentScope 2.0.5 升级与最终验收

本记录接续[第四批报告](2026-11-15-agent-tools-fourth-slices.md)。用户已明确允许从原先指定2.0.4升级到官方正式2.0.5，继续实现和验收。SDK补丁模块、覆盖类与响应改写层均不恢复；未提交、推送或部署。此报告的冻结构建早于用户追加的“仅保留当前逻辑”清理，开关与兼容路径的旧约束已由后者替代，不能作为当前清理完成证据。

## 正式包与边界核对

根POM唯一`agentscope.version`改为2.0.5；使用[官方正式发布](https://github.com/agentscope-ai/agentscope-java/releases/tag/v2.0.5)及Maven Central原始产物，不用main或预发布。已核对模型、Harness、JDBC和E2B正式sources，OpenAI SDK仍4.52.0，MCP SDK仍0.17.2。来源及SHA存于客户端证据根 `.local/agent-tools-execution-20261115/official205-audit/`。

所用JDBC session-state的session_id/state_key仍255，与V21相同；发布说明中item_key扩容属于未使用的通用KV Store。此次不新增迁移、不改写V21。E2B SDK的delete仍为空，继续由产品控制面按实际实例销毁并核验404。

## 缺字段与保守计量

`official205-missing-behavior-red.log`在正式2.0.4重现缺失/null `cache_write_tokens` 两项异常；`official205-missing-green.log`在2.0.5通过，包含真实本地HTTP流、原工具调用与完成状态。首次测试方法名使用错误导致编译失败，明确不计作行为红。2.0.5原生将不可解析的可选细项默认为0，相关测试记录原生行为，没有冒充业务可信用量。

2.0.5仍将用量long转换为int，无法从转换值区分合法17和4294967313。产品不选择性信任零、正值或负值；按实际官方模型类型在middleware、会话请求模型和完成复核三条路径保留每次输出预留、标用量未知，也不把input/cached转换值用于可信统计。非官方受控模型的原可信结算行为保留，不能由模型自报metadata绕过类型边界。

原真实传输、selected与复核路径分别先重现误结算，再验证不结算预留；覆盖合法0/17、回绕0/正数及负数。定向全规范27项agent、2项后端规范通过，补充正式传输6项通过；专用PG预算 `policy-a2546fce4c6c` 的9项集成及6项相关单测通过。原“溢出必须由SDK抛错”断言按批准方案改为“模型可正常完成但绝不释放或伪报预算”，预算保护未删。

默认每次16384、总输出预留1048576时最多预留64次，实际还受其他请求与期限约束；即使实际消耗少也不返还该预留。该限制已同步专题文档，不在composer加入技术说明。

## 记忆升级适配

第一次2.0.5完整回归 `01c0a6d97373/e9899c55eeff`：557项agent中6失败，均为记忆没有到达模型，原断言保留。正式`MemoryGetTool`改用公开`readMemoryFileUtf8`，原产品只读工作区只覆盖了旧入口；不是模型消息顺序可以放宽。

产品按可信owner与MEMORY.md路径适配新公开工作区方法，仍实时读取PG，记忆作为USER数据放在当前目标前，框架历史不保存副本。新增正式工具的owner、跨owner、空owner和其他路径反例；不删除身份、不回退到无主记忆或提升为SYSTEM。`official205-memory-red.log`及实际HTTP出站反例先失败；`official205-memory-final2.log`18项agent和2项后端规范通过。

## 验收状态

同一最终JAR `official205-verified-build.jar`，SHA `72bacaa2c0c9eb05f4f1e2c2768ae5b2f2a46e2d2e554f5a29dd49b862a5973b`：

- 公开`test_agent.py --scenario experience --reasoning-fixture encrypted`完整退出0，证据服务端`.local/agent-tests/f8759a928600/`。agent558项（8跳过）、backend-app175项（36跳过）、显式专用PG集成77项通过，未跳Spotless/Checkstyle。跳过项不计为通过；原知识模块其他专项未因本次结果外推为已验。
- all `f4c27d287bf4`、history `3d2b403cd2c8`、model-settings `f14c8c256fe5`均通过，三个场景的JAR摘要完全一致；后两场景按runner约定复用首次JDBC结果，不重复声称又跑77项。真实Java/PG/Redis/S3、HTTP、authenticated-fetch SSE、JVM恢复及浏览器使用受控模型/MCP，不能当作外部服务验收。
- `official205-sdk-packaging.json`独立核对20个SDK类各一份，完整官方扩展字节SHA `5d42bf57a1b55e17f28cfd6d7424879fd85bff83629deec83dacd51b0dc1afb2`，没有补丁模块、覆盖类或2.0.4残留。1320份服务端源码/POM/迁移摘要检查无漂移。
- 跨版本审批：`upgrade205/b42266e1eb62/`真实运行旧2.0.4框架生成ASK，保留专用PG/Redis/S3与密钥后重启为上述2.0.5 JAR，确认原digest、单次正式写入、旧A后续请求和新会话B及真实浏览器恢复全部通过。未重跑JDBC；旧构建是c9766339…，其helper兼容补丁不改变旧框架状态格式，不能声称旧模型依赖本身无补丁。
- 当前2.0.5源码的真实E2B/PG/S3受控续期失败恢复 `recovery-4c8715bc9253`1项通过，新旧实例关闭且文件恢复；独立沙箱专用PG/S3 `6d28692a60ad`7项安全测试通过，本次资源与临时env已清理。649.7秒长样本仍只属于旧JAR，不冒称新版本重跑。

官方2.0.5真实MySQL验收保存全部尝试：`aeee30c19789`的第2、3次完整通过真实模型、E2B图形、浏览器批准、唯一正式回执、文章落库和刷新；耗时177.228/98.437秒。第1次验收脚本在展开父层前点击隐藏用量详情而失败，整批仍保留false。独立的`ac0def4df746`耗时526.356秒：模型已到审批，但浏览器确认后模型仍认为缺回执、任务blocked，实际失败，不能算第三次成功。两次成功和一次产品失败均属于本报告冻结JAR，不代表后续清理构建。失败后权威快照取证已补红绿测试，下一轮私密保留模型出站input以区分工具恢复与模型判断问题。

前端最新产品代码已有224文件/1631项全量测试、类型检查和构建通过；详情新增保留额度/未知请求数，先红后绿，不把0显示为已核对消耗；技能来源返回、原操作撤销核实、真实E2B清理另有第四报告所列证据。真实外部MCP/Tavily、两种外部模型提供方切换、物理中文输入法、真机软键盘、原生壳及屏幕阅读器不能由浏览器或合成提供方结果证明。

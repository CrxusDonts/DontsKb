# Agent 第二批实施与验证记录

本记录对应[实施计划](../plans/2026-11-15-agent-tools-execution-interaction.md)的任务2引用主链路、任务4执行策略和任务16设置切片。证据固定在下述构建；其后任务3、14仍在同一工作树实施，不能把该构建验收外推到后续未完成代码。生产开关保持关闭；未提交、推送或部署。

## 已验证的产品切片

### 引用与工具协议

新AGENT任务冻结v2目录，首次创建不接受模型自拟候选身份；后续修正和审批使用服务端签发的精确candidateRef，作品使用artifactRef。MCP args与代码作品manifest接受对象，operations具有type判别字段。v1在途任务继续沿原输入恢复，未放宽工具ACL。

V52保存引用和原始工具输入指纹。同调用重放先核验原输入，再返回权威原结果；新调用仍拒绝过期作品引用，异输入冲突。实际v2链路已完成非法富文本诊断→同候选修正→旧引用审批拒绝→有效审批→单次正式保存及回执。提示词按冻结版本选择，构造期框架日志探测不再隐式启动沙箱。

编辑verification的完整差异摘要仍待补齐，明确标记incomplete；当前不能把引用主链路通过等同整个任务2全部范围完成。

### 执行限制

新任务及显式继续的新轮次冻结60分钟、128次模型请求、512次工具扣减、1048576累计输出token。旧轮次不自动扩额。数据库、Harness和engine读取同一轮次策略，模型输出先预留、已知usage结算、未知保守保留。已有部署和个人配置的low推理强度保留。

设置中的“执行限制”按需展开，保存具有operationId幂等和baseRevision冲突检查，显示部署限制造成的实际值差异。普通输入区不增加额度面板。新增公开GET/PUT `/api/v1/agent/execution-settings`，TaskView可选返回当前轮次策略与实际尝试/扣减/预留用量。服务端OpenAPI修改后已重新生成客户端镜像与类型。

服务端V53新增执行设置、轮次快照、输出预留及修正观察记录；V55移除旧运行列的30/80计数上界，仍由冻结策略限制；V56按数据库时钟结算确定WRITE终态，派发前拒绝退回预留，UNKNOWN及核实继续保守保留。沙箱capabilities返回owner当前有效额度，单实例租期单独管理。

模型事件空闲默认90秒，单次绝对期限默认180秒；2.0.4事件流API不能提供TCP字节空闲证据，两者已在设计中区分。模型profile高级配置和请求边界切换仍属任务14。

步骤显示实际尝试次数，额度统计按扣减次数。真实v2 ASK实测为模型5次、工具扣减4次/尝试5次，确认恢复没有重复扣额；无可信usage的81920输出预留保留，未伪造零费用。继续处理后的当前轮次数明确限定范围，旧任务保留原字段回退。

### 记忆与可复用技能

沿用现有设置页和kit：先展示记忆列表，按需添加或纠正；撤销与清空需确认，未知结果沿原操作核实。技能空态可进入真实作品选择器，详情使用固定版本来源；设置入口不新增代码执行授权。

独立审查发现的未知清空覆盖原操作、撤销成功后列表缺项导致无法核实，以及迟到请求删除新恢复记录，均有行为失败测试及最小修复。当前仍有存储损坏容错、卸载后刷新错误状态两项Minor，记录在本地定向复审报告，未将它们宣称为已解决。

## 实际验证

统一证据目录为客户端 `.local/agent-tools-execution-20261115/`，具体命令、红绿和独立复审见其中 `task-4-report.md`、`task-4-client-report.md`、`task-16-report.md`及对应review报告。

| 命令或场景 | 本次实际结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/web test` | 212文件、1514测试通过，`web-test-wave2-final.log` |
| `corepack pnpm --filter @dontskb/web check` | 通过，`web-check-wave2-final.log` |
| `corepack pnpm --filter @dontskb/web build` | 通过，仍有大chunk提示，`web-build-wave2-final.log` |
| `./mvnw -pl agent,backend-app -am test`（协调锁封装） | Agent401/应用164通过，分别8/29项条件跳过；Checkstyle和Spotless通过 |
| 完整`test_agent.py`（下述命令） | Agent专用JDBC53/53，加真实HTTP/SSE/完整浏览器通过 |
| 4组隔离Chromium组件场景 | 15/15通过，`ui-wave2/chromium.log`；使用合成数据 |
| 真实Java HTTP与Web设置联合检查 | 通过，服务端`.local/agent-tests/preferences-5c7d4ed1dda5/` |
| `python3 -m unittest discover -s scripts/tests`（服务端） | 65测试通过，包含v2验收提供方协议与按冻结额度耗尽的新增测试 |
| `node scripts/check-docs.mjs`（客户端） | 298 Markdown、0断链 |
| `python3 scripts/check_docs.py`（服务端） | 169 Markdown、0断链 |

真实设置联合检查使用本次专用库及账号，没有拦截API：无鉴权401、账号隔离、原操作精确重放、异输入409、并发CAS、字段400，以及UI保留90001ms原值均通过。浏览器实际完成记忆新增、纠正、刷新和撤销，技能空态进入真实选择器；没有调用模型。测试先前缺本地预览开关、以及过早刷新造成的未决操作均保留在失败目录，后者按语义就绪条件修正验收脚本，未修改产品恢复行为。

联合检查JAR SHA-256为`1861fc389715a81b46ee9200009e128421eeb5583001afc08f9d52f03f1e2ce7`。截图位于该目录`screenshots/preferences-light.png`和`preferences-dark-narrow.png`。浅色设置已人工查看；窄屏切主题后的全页截图底部有白区，待任务13核对外壳，不能据此宣称整个深色布局验收完成。

执行设置初次实施未等红测结束即开始实现，违反先红后绿；事实已保留。随后作者移除本人新增实现重写，模块缺失红只证明缺模块；审查发现的两个真实缺陷另有明确行为红→绿证据。记忆/技能迟到清理新增4个行为用例先失败，修复后两文件36测试通过。

完整v2联合验收启动前的独立审查另发现两个边界：作品更新后原调用的精确重放会被当前版本检查提前拒绝；V41运行表仍有模型30次/工具80次CHECK，与新策略冲突。前者已补持久原输入指纹与行为回归，并通过定向复审；后者先在专用数据库复现第31/81次预留失败，再由V55增量迁移解除旧列上界。修复后专用PG9/9通过，同时验证旧无快照轮次仍在第13/33次拒绝。这里是实际数据库预留/记账测试，没有声称进行了31次模型网络派发。

完整验收期间先后发现并修复了v1目录兼容、旧调用对象身份、构造期沙箱访问、Builder/端口架构和旧额度常量；原业务断言保留，验收脚本适配新协议和按需记忆编辑交互。失败样本保存在`befd6d7c909d`、`9e12e1ffa782`、`ffd062708e6b`、`d88f4749b60a`、`45a7e3a1dcf9`、`c2d9b59bf383`，没有删除失败样本美化成功率。

最终完整命令在服务端执行，外层`maven-lock.py`仅串行协调：

```sh
python3 /Users/donts/Desktop/DontsKb/.local/agent-tools-execution-20261115/maven-lock.py \
  python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb \
  --reasoning-fixture encrypted --skip-format-check
```

exit0，证据服务端`.local/agent-tests/dd9b0312ac4f/`，没有skip-jdbc或skip-browser。包含真实PG/Redis/S3、JVM重启、HTTP、authenticated fetch SSE、原审批恢复/拒绝/冲突、实际文章写入、未知MCP结果核实，以及桌面、390px和320px浏览器。模型和MCP提供方仍为受控合成传输，不是外部服务质量验收。runner仅跳过Spotless；同一源码另有不跳格式及Checkstyle的完整快速测试通过。

JAR SHA-256为`443a7a5623b1a50d661ffd65113a435e856c63ebb32e898372389dfc146784e2`，封存于客户端证据目录的`wave2-verified-build.jar`。前端尝试计数另用相同JAR重跑真实HTTP/SSE/浏览器，证据`frozen-runtime/.local/agent-tests/a38372279738/`；该追加运行明确skip-jdbc，复用前述53项结果，没有宣称重新执行数据库测试。浏览器从实际snapshot比较attempts与charges，再检查展开步骤显示的数字；截图为`execution-attempts-mobile.png`。最后“新一轮零次但仍有旧历史”的占位文案仅有单测覆盖。

## 在建与未验证

任务3正在实现独立未达成outcome与discard；任务14正在实现模型目录与请求边界绑定，迁移V54仅有首个持久化切片验证，尚不能宣称完整多模型切换可用。完成后须保证后续请求读取会话最新确认选择，在途调用、原提案和已有额度保持历史事实。

统一审阅面板、外壳/焦点/加载过渡、情境输入区、博客一级入口、工作集和微批等仍按依赖推进。本报告没有真实模型、真实外部MCP、真实E2B续期、真机软键盘、物理中文输入法、原生壳或屏幕阅读器验收证据。三次原始MySQL任务的真实模型验收待相关链路完成后执行。

知识模块既有正文往返专项与原capture格式基线未由本轮改动覆盖；本报告的绿测只适用于列出的命令及Agent隔离场景，不能外推为所有模块专项全绿。

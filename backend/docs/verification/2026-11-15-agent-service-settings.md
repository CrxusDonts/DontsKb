# Agent 页面配置与部署模型分支删除

## 本轮结果

模型只使用个人页面配置，移除了部署默认模型、环境地址/名称/Key/推理参数及工厂回退。统一「设置 → 连接与授权」新增 Tavily/E2B，启用、Key和E2B模板按可信账号保存。页面沿用现有设置容器和UI组件，不添加独立配置入口。

服务Key以AES-GCM加密，AAD绑定owner/provider/不可变版本，响应不回显。保存具备revision CAS及operationId原始回执重放；Key留空保留、明确清除、未知结果原操作重试、冲突保留输入、账号切换丢弃晚响应。每个任务在准入事务锁内冻结服务版本和模板，Tavily研究轮询与E2B恢复沿原版本；停用阻止新调用，清理旧实例仍可用原版本。部署仍负责凭据加密主密钥、独立沙箱状态主密钥和PG/S3等基础设施，页面不管理这些根秘密。

公开接口新增GET/PUT `/api/v1/agent/service-settings/{provider}`；响应包含provider/revision/enabled/credentialConfigured/templateId/credentialStorageReady/available，后者只说明本地配置就绪，不证明供应商连通。OpenAPI同步生成了客户端镜像和类型，没有手工修改生成文件。CLI未提供服务管理命令，本轮不新增CLI产品能力。

V66移除部署模型默认和会话选择：旧选择置为明确null并递增revision，个人配置和历史回执保留，用户可重新选择个人模型。V67新增服务配置头、加密版本、幂等回执及任务服务绑定；迁移前若有无凭据版本的旧活动沙箱会明确拒绝，必须先由原运行版本完成清理，不能用新Key冒充旧凭据。

## 审查与红绿证据

- 部署模型构造的拒绝、空目录JSON显式null、旧部署选择与回执拒绝测试先失败，再删除分支；原模型切片57项定向绿，后续统一Agent全量绿。
- 新服务配置先写测试；初次因缺新类编译失败，后续一度被并行沙箱签名修改阻断。新增“主密钥缺失不应阻断普通能力查询”在完整实现上实际失败（BusinessException），修复后6项服务核心测试全绿。没有把受并行编译阻断的首轮当作行为红证据。
- 启动器删除旧provider注入先红后绿22项；补充删除旧模型变量后，2项再次红，再修复为22项绿。真实验收fixture协议先红3项，再切换为显式TEST_*后9项绿。
- 独立审查发现旧deployment会话不可重新选模型，已通过V66的真实旧数据迁移/保留revision/改选测试修复；旧活动沙箱通过升级前置条件与迁移保护处理。没有重新引入旧模型或全局服务Key兼容层。

原始日志归档在服务端 `.local/agent-service-settings-20261115/`，模型切片红日志另在本机 `/tmp/model-removal-red.log`、`/tmp/model-json-red.log`、`/tmp/model-head-red.log`。

## 实际验证

| 命令/入口 | 实际结果 |
|---|---|
| `./mvnw -q -pl agent -am -Dspotless.check.skip=true test` | 602项，594通过、8项外部服务门禁跳过；0失败/错误 |
| `./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dcheckstyle.skip=true -Dtest=ArchitectureTest,ModuleTopologyTest,OpenApiContractTest,ModelOpenApiContractTest,ModelProfilesHttpTest,ConversationModelHttpTest,ExecutionSettingsHttpTest,SandboxHttpContractTest -Dsurefire.failIfNoSpecifiedTests=false test` | 30项通过 |
| 显式专用PG/Redis下执行 `AgentToolServiceSettingsAcceptanceIT,AgentModelHttpAcceptanceIT` | 3项通过；真实HTTP、加密持久化、账号隔离、CAS、原回执重放、旧任务版本、禁用清理、会话撤销 |
| 专用PG运行 `ModelProfilesPersistenceTest` | 4项通过；旧配置/密文/历史保留，V66/V67实际迁移及旧会话重新选择 |
| `./mvnw -q -pl agent,backend-app -am -DskipTests -Dspotless.check.skip=true -Dcheckstyle.skip=true -Dblog.assets.directory=/Users/donts/Desktop/DontsKb-server/.local/tool-service-blog-assets package` | 当前JAR构建通过；先独立构建了当前博客浏览器资产，未绕过资源完整性门禁 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-format-check` | 6组真实Java/PG/HTTP/SSE流程通过；模型/MCP明确为合成传输，此scenario提前返回，未把它称作浏览器验收 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario service-settings --skip-jdbc --skip-format-check` | 真实Java/PG + Chromium页面保存/刷新/清除通过，零pageerror；浅色/深色/390px截图 |
| `corepack pnpm --filter @dontskb/web test` | 227文件、1644项通过 |
| `corepack pnpm --filter @dontskb/web check`、`corepack pnpm --filter @dontskb/api-client check` | 通过 |
| `corepack pnpm --filter @dontskb/web build` | 通过；现有大chunk警告仍在 |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml` | 已实际生成最终镜像与类型 |
| 限定本次Java文件Spotless apply/check、agent Checkstyle | 通过；不批量格式化其他修改 |
| 新服务UI/脚本/fixture Biome check | 7文件通过；模型切片9个文件lint通过 |
| `python3 scripts/check_docs.py`、两仓库`git diff --check` | 176份服务端文档零断链；差异无空白错误 |

HTTP独立库证据：`.local/tool-service-http-eaef30fe1034/`（测试脚本仅创建/清理本次PG与Redis）。V66数据库执行使用 `scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest` 的本机临时调用器注入 `-Dcheckstyle.skip=true`，其余隔离与finally清理逻辑未更改；日志在上述归档的 `service-v66-migration.log`。

浏览器真实后端证据：`.local/agent-tests/893e692101fe/`，`tool-service-browser-report.json`与`screenshots/tool-service-real-{light,dark,narrow}.png`。UI fixture另外2项Chromium通过、模型fixture2项通过；这些fixture证据与真实后端证据分别记录。服务设置截图也在客户端 `.local/agent-service-settings-20261115/` 保存过fixture版本，不混称为真实后端截图。

## 未全绿的既有项和边界

正常全仓Checkstyle被并行博客代码`BlogHtmlCacheFilter.java:117`圈复杂度22阻断；未修改该文件。上述跨模块JAR/HTTP验证明确跳过该门禁，agent自身Checkstyle通过，未宣称全仓门禁绿。

`python3 -m unittest discover -s scripts/tests`实际运行99项：98通过，既有`test_agent_mysql_acceptance`的“但仍需确认保存”否定检测正则1项失败；本轮仅换真实验收参数名，不扩散修改该断言或验收规则。既有`UnifiedAgentIT`仍包含旧Chat Completions传输fixture，本轮不把它列为Responses全流程验证。

未调用真实模型、Tavily、E2B或外部MCP；Key保存成功不代表供应商认证/模板可用性和额度已验收。未验证物理输入法、真机软键盘、原生壳或屏幕阅读器。V67旧活动沙箱拒绝保护已通过迁移语法与空旧库正向迁移，未构造真实旧远端活动实例进行升级/清理演练。没有修改私有环境文件、日常数据库、已有容器/卷或生产服务；只清理本次创建的临时资源。没有提交、推送或部署。

## 凭据主密钥变量命名调整

按用户要求，环境变量改为`BACKEND_AGENT_CREDENTIAL_MASTER_KEY`，同步application.yaml、部署示例、正式/私有预览启动器、验收脚本与当前文档；旧名称明确剔除，不作为兼容别名。只改环境入口名称，内部加密算法、AAD、v1版本标识与密钥字节不变，不重写密文/迁移或私有环境文件。

本次现跑：22项Python启动器测试通过（先确认旧名称被接受的2项红，再修为绿），py_compile通过，当前JAR构建通过（沿前述Spotless/Checkstyle跳过参数及独立博客资源目录）。`python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario service-settings --skip-jdbc --skip-browser --skip-format-check`使用新变量启动独立Java/PG/Redis/S3后通过真实HTTP加密配置、读取、保留/清除、CAS与回执重放；证据`.local/agent-tests/845a4b8d3d6a/`。此复跑明确不包含浏览器、全量JDBC或真实供应商调用。

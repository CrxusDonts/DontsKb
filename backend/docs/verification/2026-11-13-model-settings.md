# 模型设置与Responses单协议验证（2026-11-13）

设计：[账号模型配置](../superpowers/specs/2026-11-13-model-settings-design.md)；[实施计划](../superpowers/plans/2026-11-13-model-settings.md)；[当前使用与恢复](../features/model-settings.md)。

## 实际可用行为

统一「设置 → 模型服务」可保存本人API基础地址、模型名、API Key与启用状态。保存供新任务使用；已受理任务、审批暂停任务及JVM重启后的恢复保持原配置版本。首次保存需自己的Key，后续留空保持个人旧Key，不会复制部署Key。个人配置停用不自动回退。

执行只保留Responses：移除Chat Completions生产分支及直接模型依赖、旧双协议测试服务；配置中的chat值明确拒绝。旧Chat任务保留审计，但不能继续执行，不做转换或回退。原有Responses翻译器文件保持原样。

Key由独立部署主密钥AES-256-GCM加密，绑定owner及不可变版本，GET/PUT只返回元数据；密码不预填，成功保存后清空，不进入浏览器持久存储、Query/Mutation缓存、任务事件或框架快照。保存只验证格式，不验证真实提供方接受Key与模型。

## 修改范围与契约

- `agent/application/model/ModelSettings`及dto/port：个人配置、CAS、精确操作重放与版本读取；`AgentService`/`AgentEngine`按可信owner选模型。
- `infrastructure/persistence/model/ModelSettingsMapper`、`MybatisModelConfigurationStore`：当前配置头、不可变版本、操作回执；同operation并发只创建一次版本。
- `infrastructure/model/ModelCredentialCipher`、`ModelSettingsProperties`：独立主密钥配置，复用既有GCM原语。
- `AgentModelFactory`按任务lease固定模型/Key，仅Responses；个人端点执行服务端IP/DNS校验，保持超时、真实取消和禁止重定向/代理。
- `V39__agent_model_settings.sql`增量迁移新增配置表，扩展模型凭据引用检查；不改已应用基线。
- `ModelSettingsController`新增`GET/PUT /api/v1/agent/model-settings`；opaque Bearer、可信owner、统一ApiResponse与no-store；OpenAPI明确apiKey仅写入及Responses单协议。
- Web新增`features/settings/model-settings.tsx`、`model-settings-api.ts`，复用统一设置布局及`@dontskb/ui`；模型名和未就绪提示可直接进入配置。冲突与离线重载失败保留输入，显式成功重载才替换。
- 通过正式生成命令同步`packages/api-client/backend-openapi.yaml`、`backend-schema.d.ts`及CLI schema，未手改生成文件。既有富文本/Tavily及其他未提交工作保留。

## 红到绿记录

原始日志位于服务端`.local/model-settings-20261113/`，以下是本轮实际运行，非历史缓存。

| 目标 | 红证据 | 绿证据 |
| --- | --- | --- |
| 个人配置、revision、owner、精确重放、Key保留/脱敏 | `settings-red.log`缺用例类型 | `settings-green.log`、`settings-responses-green.log`，ModelSettingsTest 4项 |
| 独立GCM、owner/version AAD | `cipher-red.log`缺适配 | ModelCredentialsTest 1项；错误AAD不能解密 |
| 实际表与并发持久化 | `store-red.log`缺仓储，`migration-red.log`在V38明确缺表 | V39后`migration-green.log`及最终`migration-final.log`，专用PG 2项，0跳过 |
| Responses默认并拒绝chat | `responses-red.log`实际默认仍为chat | AgentModelFactoryTest 14项，原取消/错误脱敏/推理测试保留 |
| 旧任务固定模型/Key | `pinned-factory-red.log`缺lease入口 | `pinned-factory-green.log`，真实HTTP记录原model/Key |
| 字面私网地址派发前阻止 | `network-red.log`出现意外派发 | ModelNetworkBoundaryTest；测试用拦截器保证回退修复也不会接触元数据服务 |
| HTTP及单协议schema | `api-red.log`缺设置路径及仍双协议 | `api-green.log`、OpenApiContractTest及正式生成 |
| 统一设置与模型入口 | `web-red.log`、`model-link-red.log` | Web设置/分类/搜索/输入框测试通过，最终全量见下 |
| 根基础地址、末尾/responses/拒绝 | `review-url-red.log`两项失败 | `review-url-green.log`；仅模型适配根路径，不放宽MCP策略 |
| 失败重载不使用Query旧缓存覆盖输入 | `review-reload-red.log` | `review-reload-green.log` |
| 实际离线Query不永久停在暂停态 | `offline-reload-red.log`，使用真实onlineManager | `offline-reload-green.log`，networkMode=always且失败保留输入；实际浏览器离线恢复通过 |

一次fresh终审发现2项Important、1项Minor，无Critical。父任务将末尾Responses路径校验按“保存后不能执行”的同类影响并入Important，三项均先红后绿。实际浏览器随后暴露Query离线暂停，追加红绿修复；无本轮延期项，没有重复派发终审。

## 实际验证命令与结果

服务端：

```sh
python3 scripts/test_rich_content.py --test-class ModelSettingsPersistenceTest
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario model-settings --skip-jdbc
python3 .local/model-settings-20261113/run_without_parallel_style.py --client-root /Users/donts/Desktop/DontsKb --skip-browser
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

- 专用PG测试：2项、0失败/错误/跳过；显式TEST_DATABASE_URL由本次临时PG生成，只清理本次资源。最终Surefire文本另存证据目录。
- 设置真实HTTP/浏览器：`.local/agent-tests/bcc5dea066e6/`通过。实际Java JAR、Flyway、PG/Redis/S3、opaque认证、保存/重放/CAS/owner隔离；配置A审批暂停→保存B→真实JVM重启→旧审批继续A→新任务B。模型为本地合成Responses服务，报告明确realModelVerified=false。
- 隔离完整回归：`.local/agent-tests/9f310ee01464/`，Maven统计733项，0失败/错误，15项按环境条件跳过，含37项实际JDBC IT；另有26条HTTP检查通过。原始输出`jdbc-acceptance.log`以BUILD SUCCESS结束。
- 上述临时辅助入口只给原脚本的`./mvnw -Pagent-integration verify`增加`-Dtest=*Test,!ProductionExpressionStyleTest`，没有修改业务断言。未排除该检查的实际运行失败，`style-architecture.log`明确唯一失败在受保护既有`ReasoningTextTranslator.java:28`；**普通完整套件不能宣称全绿**，该文件未改。
- 触碰Java文件使用`java-files.txt`绝对路径正则限定`./mvnw -q -pl agent,backend-app spotless:check -DspotlessFiles=...`通过；不批量格式化其他工作。
- Python脚本测试34项通过。两仓库文档/生成一致性与diff检查的最终结果见`hygiene-final.log`。

客户端：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
node apps/cli/scripts/generate-java-content-schema.mjs
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/cli test
corepack pnpm --filter @dontskb/cli check
corepack pnpm exec biome check <本轮12个脚本/组件/测试文件>
corepack pnpm check:docs
git diff --check
```

- Web最终197文件1393项通过，类型检查与构建通过。输出分别保存在`web-final-after-review.log`、`web-check-after-review.log`、`web-build-after-review.log`；构建有既有大于500KiB包警告。
- CLI 7文件43项通过，源码和测试tsc通过；`cli-final.log`、`cli-check-final.log`。
- Biome检查12文件通过，未格式化无关文件；`biome-after-review.log`。

## 浏览器与本地运行证据

设置专项证据目录的`model-settings-report.json`、`model-settings-browser-report.json`保留机器断言。`screenshots/`包含desktop-light、desktop-dark、mobile-light、mobile-dark、conflict、reload-offline共6张PNG；已目视核对桌面浅色、窄屏深色和离线保留输入页面，沿统一设置风格，没有协议选择器。

本地日常预览已重启前后端及reader，Java `/health/ready`、Web、reader健康均200；实际已登录浏览器打开`http://localhost:5173/settings?section=models&returnTo=/agent`，看到Responses固定协议、部署默认地址/模型元数据、空Key框且可保存。没有把测试个人配置或部署Key导入日常库，没有触发日常真实模型请求。

Java继续加载原`agent-model.env`，文件未覆盖。独立持久主密钥文件`.local/agent-model-secrets/master-v1.key`权限0600、目录0700，由既有私有预览启动器仅传给Java；该文件是恢复数据，不能当测试产物清理，需单独安全备份。生产主密钥由部署配置提供，本轮未部署。受保护模型文件及环境文件对本轮中途记录的hash再次核对无变化，不将中途快照冒充开始前全树快照。

## 未验证边界与交付状态

真实提供方Key接受情况、模型质量、真实外部MCP、物理中文输入法、真机软键盘、原生壳和屏幕阅读器未在本轮验收。浏览器窄屏不能代替真机；本地合成协议服务不能代替真实模型。历史Chat任务的不能继续执行是本轮用户明确单协议要求的取舍，个人Responses版本仍可恢复。

`backendCapabilities.agent=false`、`legacyAgentEnabled=false`保持；未提交、推送、合并或部署。无数据重建、Docker Desktop重启或无关资源删除。除上述已隔离样式基线及真实外部能力边界，不留下本轮已知Important待办。

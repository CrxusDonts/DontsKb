# 单一 V1 SQL 基线交付

## 结果与边界

经用户本轮明确授权，将版本V1–V67中的64个正式Flyway迁移合并为唯一的[V1初始schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。源码资源目录、构建资源目录与可执行JAR均仅包含该文件，后续结构变化从V2起追加。

这是面向全新空库的一次重新基线，不提供已有V1–V67库的就地升级。已有日常库、生产库、旧迁移历史和私有导出均未修改；不能直接重启新版本接管旧链库，也不通过repair、baselineOnMigrate、改写history或清库消除校验差异。旧备份须使用匹配旧历史的版本恢复；新系统按新owner与已准备文章SQL导入。

没有改HTTP、正文协议、数据库实体/Mapper、客户端或业务行为。旧迁移文件在合并前按字节/摘要保存于忽略的本轮证据目录；删除正式文件前逐一比对原快照，未覆盖并行迁移修改。Maven不会清理已删除源资源，因此只删除64份与快照摘要匹配的旧生成资源，未清理其他构建产物。

## 生成与等价验证

在本次专用PostgreSQL17.6容器中用正式Flyway执行完整原链：`Applied=64 Version=67`。确认除Flyway账本外，原链初始化后的业务表没有种子行，避免只导出DDL遗漏初始化数据。使用官方[pg_dump schema-only](https://www.postgresql.org/docs/17/app-pgdump.html)取得最终DDL，而非将建表、改表及历史数据转换语句简单拼接。

新V1保留最终表、列顺序/类型/默认值、约束名称和语义、索引、函数、触发器与表注释。排除Flyway自身账本、角色归属/ACL、psql元命令和会污染应用连接的会话SET；不打包账号、Key或文章数据。另建空库由Flyway正式执行新V1，校验后版本仅为1。

原链与新V1实际结构对比结果：116张业务表、238个索引、562个约束，完整schema一致。PostgreSQL在dump/reload时会将常量`varchar[]→text[]`转换展开成各数组元素的text转换；仅对这项严格等价表达做规范化，每个常量、类型、约束及其余DDL仍完整比较，未忽略整类约束。规范化schema SHA256：`8870e693208ce520ae5a17d383973b23bae7fbdb7386466f1a93719909880ab0`。

## 已准备文章的实际导入

私有原包`/Users/donts/Desktop/DontsKb-exports/prod-articles-20261115-121358/java-current/`保持只读。用另一本次专用空库执行新V1、创建测试owner，再实际执行原`articles.sql`。

| 目标表 | 实际行数 |
|---|---:|
| assets | 6 |
| knowledge_documents | 20 |
| knowledge_document_versions | 20 |
| knowledge_document_navigation | 20 |
| knowledge_tags | 1 |
| knowledge_document_tags | 1 |
| knowledge_document_blocks | 2188 |
| knowledge_document_links | 29 |
| knowledge_document_content_assets | 6 |
| knowledge_document_version_assets | 6 |

上述10表逐行逐字段与`converted-data.json`一致，时间按同一UTC时刻、数据库数值按数值比较，正文JSON/标识/修订/投影完整保留；归属均为本次新owner。重复运行原SQL被拒绝，10表全部字段摘要前后相同。6个附件本地原始字节长度/SHA256匹配，包内11项SHA256SUMS全部匹配。没有上传、移动或删除S3对象，也没有向线上导入。验证库及其中的私有文章数据已随本次容器清除，原备份和附件原字节未改。

## 测试与编排

- `MigrationBaselineContractTest`先红：旧64份迁移仍被打包；合并并清理已核实旧构建资源后绿，保证正式资源和JAR没有残留历史SQL。
- `SchemaBaselineAcceptanceIT`真实专用库2项通过：V1只初始化一次、重复migrate不变、可追加临时V2并幂等、非空未管理schema明确拒绝且原数据保留。
- `ModelProfilesPersistenceTest`4项真实专用库通过：版本密文AAD、配置独立、默认/会话显式选择、操作幂等及跨session持久化。不再声称验证已移除的V54/V66升级过程。
- `NativeEditorIT`全部4项通过：当前/历史正文拒绝非法原型与root字段，实际HTTP/JAR保存、资源、历史、CAS仍成立。
- `UnifiedAgentIT#initialSchemaRejectsRemovedTaskAndEventKindsWithoutChangingValidHistory`1项通过：合法任务/事件保持，非法旧kind与事件直接拒绝。未把仍含旧Chat Completions夹具的整类称为全量通过。

独立审查确认没有DDL遗漏或种子行遗漏，并发现专项类原本会被普通integration扫描却缺少外部TEST_DATABASE_URL。已修编排：复用现有`test_rich_content.py --test-class SchemaBaselineAcceptanceIT`创建新库并显式注入，普通Failsafe按职责不扫描该专用类；验证CI在普通integration之后明确执行这条命令，不是移除验证。新增CLI/CI保障测试先红2项，再绿。未新增根脚本或隐藏的数据库回退。

## 实际命令与结果

| 命令 | 结果 |
|---|---|
| `./mvnw -q -Dspotless.check.skip=true -Dblog.assets.directory=/Users/donts/Desktop/DontsKb-server/.local/tool-service-blog-assets package` | 全八模块快速回归及当前JAR构建通过：1204项，1159通过、45项原有环境门禁未运行，0失败/错误 |
| `python3 -m unittest discover -s scripts/tests` | 最终104项全部通过 |
| `python3 scripts/test_rich_content.py --test-class SchemaBaselineAcceptanceIT` | 公开隔离入口实际运行2项，0跳过/失败/错误 |
| `python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest` | 公开隔离入口实际运行4项，0跳过/失败/错误 |
| `./mvnw -q -pl backend-app -am -Dspotless.check.skip=true '-Dtest=NativeEditorIT,UnifiedAgentIT#initialSchemaRejectsRemovedTaskAndEventKindsWithoutChangingValidHistory' -Dsurefire.failIfNoSpecifiedTests=false test` | 5项真实Testcontainers/JAR/PG/Redis/S3验证通过，0跳过/失败/错误 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser --skip-format-check` | 当前新V1 JAR的6组真实HTTP/SSE/JDBC/私有S3流程通过；独立Java JDBC矩阵与浏览器明确省略，模型/MCP是合成传输 |
| 限定5个触碰Java文件Spotless apply及同范围validate | 通过，Checkstyle未跳过 |
| `python3 scripts/check_docs.py`、两仓库`git diff --check` | 通过；所有旧迁移本地超链接已同步新V1，历史日期及当时结果保留 |

文章导入与结构对比工具为本轮私有一次性验证工具，保存在`.local/sql-baseline-20261115/`，不作为新产品命令。测试只创建/回收自身资源，未重启Docker、删已有日常容器/卷或改私有环境文件。

## 证据与未验证项

服务端`.local/sql-baseline-20261115/`含原迁移摘要/快照、old/new最终schema、结构对比、文章数量/摘要、红绿与回归日志、实际执行的JUnit XML及清理凭证。实际Agent HTTP证据为`.local/agent-tests/20d2c56e6399/`。原始文章/附件备份未纳入Git。

本轮没有执行完整`verify -Pintegration`、真实模型/外部MCP/Tavily/E2B、S3公网下载、生产Actions或部署；没有浏览器/真机/物理输入法/屏幕阅读器新增验收。已核对当前JAR只含新V1，尚未切换任何日常或线上数据库。没有提交、推送、合并或部署。

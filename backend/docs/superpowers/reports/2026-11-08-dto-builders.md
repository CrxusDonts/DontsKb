# 长参数 DTO 与快照 Builder 验证报告

本轮范围是用户确认的 Builder 整理：保留必填校验和现有行为，补项目规范并实际测试。未提交、推送、合并或部署。

## 代码与规范

- 在 identity、asset、knowledge、capture、blog、agent、backend-app 七个模块，为39种6参数及以上的record DTO、公开API数据对象、快照和持久化Row添加现有Lombok 1.18.48的 `@Builder`，转换108处生产/测试构造调用。未增加依赖。
- 保留canonical/便捷构造器、组件、校验、JSON注解、默认值、null、集合复制和MyBatis映射。没有增加 `@Jacksonized`、`@Singular` 或 `@Builder.Default`；未改变HTTP契约或数据库schema，无本轮迁移或生成类型变更。
- DeviceGrant和McpConnectionData的Builder显式覆盖 `toString()`，防止构造中的凭据泄漏；原record脱敏保持。
- 新增 [DtoBuilderContractTest](../../../backend-app/src/test/java/com/donts/backend/bootstrap/DtoBuilderContractTest.java) 与 [DtoConstructionArchitectureTest](../../../backend-app/src/test/java/com/donts/backend/bootstrap/DtoConstructionArchitectureTest.java)。前者比较39种record的命名构造/原构造、JSON、单字段遗漏、验证失败和集合语义，后者阻止生产侧重新堆积长位置参数。
- [编码规范](../../coding-conventions.md#5-命名对象与注释)、[依赖指南](../../dependencies.md)、[测试说明](../../testing.md)及 [AGENTS.md](../../../AGENTS.md)已同步Builder例外与边界。Service依赖注入和普通小值对象不机械改造。
- 独立只读评审基于本轮修改前快照，对108处构造的字段、参数token与求值次序逐一比较，零差异，未发现实质问题。

## 红到绿

| 观察 | 实际结果 | 证据日志 |
| --- | --- | --- |
| 增加Builder契约后、实现前 | 41项：39失败、2错误，原因均为缺少builder入口 | red.log |
| 添加Builder后敏感日志检查 | 41项：1失败，构造中的设备凭据被默认toString输出 | first-green.log |
| 覆盖敏感Builder的toString并扩大遗漏字段回归 | 80项契约测试通过 | contract-green.log |
| 架构守卫初跑 | 发现KnowledgeMaterials两处便捷构造仍使用8/9位置参数 | architecture-red.log |
| 补齐便捷构造调用后 | 契约80项与架构1项全部通过 | contract-green.log |

## 实际执行

服务器工作目录为DontsKb-server；pnpm命令工作目录为客户端DontsKb。

```bash
./mvnw -q -pl backend-app -am -Dtest=DtoBuilderContractTest,DtoConstructionArchitectureTest -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -B -ntp verify
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb
python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
git diff --check
```

- 定向81项通过；标准完整verify为486项、0失败/错误/跳过，全部9个reactor项目成功并打包JAR，未跳过格式或测试。
- Agent隔离验收通过：33项真实PostgreSQL/Flyway/JDBC测试、20组端到端检查、17组浏览器检查、29张截图，浏览器错误0。使用本次专用Redis/S3、authenticated SSE和明确的合成模型/MCP协议端点。
- 通用Java/客户端隔离验收通过26组，包含真实文档、收集、私有附件、发布冻结快照/Astro reader、设备授权/撤销、CLI与扩展、导入导出。
- 最终Web完整复跑182个文件、1165项全部通过，类型检查通过。首次Web测试为1164通过/1失败，附件6MiB断言在相关客户端源码并行更新期间失败；本轮没有修改客户端文件。
- Python 28项通过，文档检查0断链，两仓库diff空白检查通过。仅对本轮涉及文件执行Spotless apply，不对无关文件批量格式化。

## 保留的失败与并行边界

起始服务器有533项未提交改动，客户端起始干净。本轮保留全部并行工作，修改前源文件备份在 `/tmp/dontskb-builder/before`，增量文件清单和39种类型清单随私有证据保存。

首轮标准verify在WebMetadataFlowTest的网络deadline场景遇到IOException/PreviewFailure断言差异；第二轮 `-fae verify` 在该文件的并行格式修改处失败。将本轮全部Builder改动还原到临时源副本、保留并行warmup后，定向测试也复现同一异常差异（10项中1失败）。当前源码曾定向通过，最终标准verify也通过，因此记录为非Builder引起的时序不稳定，不声称稳定必现；本轮没有修改或覆盖这两个网络预览文件。所有失败日志保留，不以最终通过抹除历史结果。

客户端随后出现6个并行修改（附件/导入源码与测试、OpenAPI镜像/类型）；不归入本轮Builder交付，未覆盖它们。最终完整Web复跑开始后未观察到相关源码继续变化，随后1165项全部通过。

## 私有证据与未验证边界

- Builder红绿、全量、Python、Web和增量清单：`.local/builder-tests/20261108-dto-builders/`。
- Agent：`.local/agent-tests/c4097d55443e/`（report.json、browser-report.json及截图）。
- 通用业务：`.local/client-tests/d1302dd12d97/`（browser-report.json）。

未验证真实模型和真实外部MCP服务；合成协议端点仅证明框架/HTTP/业务集成回归。未验证真机、物理中文输入法、原生壳、移动软键盘或屏幕阅读器。本轮是后端构造方式整理，未以这些结果宣称设计全部完成。Web的Agent与legacy开关仍为false。

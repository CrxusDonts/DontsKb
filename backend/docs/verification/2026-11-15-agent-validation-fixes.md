# Agent 提示词与 MySQL 验收校验修复

## 修复结果

原`CandidateEngineTest`四项失败来自同一处：v2提示词的用户沟通说明列举了已淘汰的`expectedVersion`字段名，而测试要求主规则使用v2引用契约并排除旧字段。现仅将沟通说明中的该词改为“候选版本号”，保留不向普通用户复述内部元数据的语义；准备、校验拒绝、审批、正式回执及工具schema未变。`CandidateEngineTest.java`与本轮前快照逐字节相同。

MySQL校验的待确认表达式漏掉“仍需确认”“仍然需确认”，同时原有否定短语处理会误拒“不再需要确认”“无需等待确认”。现只移除有限、明确的否定确认短语，并补足仍需表达；移除模式没有跨分句通配，后续分句中的待确认和未保存仍会拒绝。已保存判断、新消息身份、正式回执和持久化正文校验均保持。

原7个Python测试方法AST完全未变，仅新增1个正反例测试：允许已保存后的“不再需要确认/无需等待确认/无需再次确认”，拒绝后续“仍需/仍然需确认”及“尚未正式保存”。没有删除断言、新增跳过条件或排除失败测试。

## 红绿证据

- 原Java定向：`CandidateEngineTest`5项中4项失败，失败均由主提示词含旧字段触发；修复后5项全部通过。
- Python定向：原错误句复现，新增边界测试同时暴露2个误拒和2个漏判，共5个子例失败；修复后8项全部通过。
- 原错误句“文章已经生成并保存，不需要再单独确认一次，但仍需确认保存。”保留原断言，修复后明确拒绝。
- 独立只读审查未发现P1/P2，确认没有断言弱化或后续分句被吞掉的情况。

## 实际回归

| 命令 | 本轮结果 |
|---|---|
| `./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest=CandidateEngineTest -Dsurefire.failIfNoSpecifiedTests=false test` | 红：5项4失败；绿：5项全部通过 |
| `python3 -m unittest scripts/tests/test_agent_mysql_acceptance.py` | 红：8项5个子例失败；绿：8项全部通过 |
| `python3 -m unittest discover -s scripts/tests` | 102项全部通过，无跳过 |
| `./mvnw -q -Dspotless.check.skip=true test` | 全八模块快速回归：1203项，1158通过，45项既有环境门禁未运行；0失败/错误 |
| `python3 scripts/check_docs.py` | 本地链接检查通过 |
| `git diff --check` | 通过 |

Java汇总：common 3、identity 30、asset 60、knowledge 234、capture 55、blog 49（1跳过）、agent 597（8跳过）、backend-app 175（36跳过）。统计只采用此次全仓命令启动后新写的Surefire报告，未混入先前手工运行的IT报告。此次没有新增任何门禁或跳过；`spotless.check.skip`只省略格式插件，不省略测试，Checkstyle仍执行。45项需集成/外部环境的已有门禁不算通过，不冒充真实供应商或完整集成验收。

证据与本轮前快照在服务端`.local/five-validation-fixes-20261115/`，含`java-red.log`、`java-green.log`、`python-red.log`、`python-green.log`、`java-all.log`、`python-all.log`、`java-test-totals.json`。

未改HTTP契约、数据库迁移、客户端或凭据；未执行真实模型/E2B驱动的MySQL画图验收，也未调用外部MCP。本轮为确定性规则与快速测试修复，不证明真实模型回答质量。提示词随后续匹配构建和重启生效，本轮未重启日常服务、提交、推送或部署。

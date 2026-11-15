# 原型正文清理验收

状态：本次正文清理与相关验证完成；最后一次全量重跑受同工作区其他枚举改造影响，限制见下文。范围见[实施计划](../plans/2026-11-07-remove-legacy-content.md)
与[ADR 0012](../decisions/0012-native-content-only.md)。

后续补充：并行改造完成后，[封装检查](2026-11-07-encapsulation-audit.md)已从当前源码统一构建成功，319项快速回归与包含
NativeEditorIT、DocumentMediaIT 在内的30项选定真实集成全部通过；下文保留正文清理当时的执行历史与限制。

## 契约与实现

唯一正文为 `{schemaVersion:4,editor:...}`
。删除ContentNode、LegacyContent、root字段以及Markdown、投影和发布中的原型分支；收集与交换复用原生模型。原型版本、未知版本与显式root:
null均拒绝，正常原生序列化不输出root。

新增NativeContentContractTest在旧实现上实际失败：原型版本没有抛出拒绝异常。之后同组3个测试通过。首次定向构建还遇到同一工作区节点枚举改造尚未完成导致的编译错误；保留该改造完成后重新验证，没有恢复字符串类型或覆盖相关代码。

OpenAPI删除原型定义及旧命名，客户端快照与后端逐字一致，生成类型和Web正文转换同步为DocumentContent。

## 已执行验证

- `./mvnw -B -ntp test`：十一模块成功；后续完整verify再次执行的55组快速测试共310项，失败、错误、跳过均为0。
- `./mvnw -B -ntp verify -Pintegration`
  ：完整运行17组、64项集成测试，61项通过；DocumentMediaIT的3项在测试fixture读取附件元数据时因字段名错误报错，已修正fileName/contentType到正文filename/mimeType的映射，随后通过JUnit
  Platform单独编译当前DocumentMediaIT，复制上一轮完整构建的冻结JAR，在临时工作目录运行同一Testcontainers/JAR/HTTP流程，3项全部通过、无跳过。因此64项集成场景均有当前清理实现的通过证据，但不把首轮全量命令标为成功。
- `python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb`
  ：成功；实际启动隔离PostgreSQL、Redis、SeaweedFS及冻结JAR，构建博客、启动Web并执行Chromium、CLI、MV3扩展链路，24项检查全部通过。包括原生自动保存/重开、CAS冲突、历史恢复、私有资源、发布阅读、收集、导入导出、断网重试与设备授权。私有报告位于
  `.local/client-tests/e8d7ac6a2251/browser-report.json`，不纳入版本控制；临时环境文件及JAR已由脚本移除。
- 客户端`@dontskb/api-client`与`@dontskb/web`类型检查通过。
- `python3 scripts/check_docs.py`与两个仓库的`git diff --check`通过；共检查62份Markdown，0个失效本地链接。
- 独立静态复核未发现重要或严重问题，也未发现原型运行入口；已修复收集契约片段的旧类型名、Markdown旧版本导出说明和正文资源导航标签。

定向Maven重跑先被同一工作区另一项设备授权测试的格式差异阻止；限定Spotless只检查本次DocumentMediaIT后，其格式通过，但后续在exchange/ImportTransactions的String到ImportState转换处编译失败，属于正在进行的其他枚举改造。本次未覆盖这些无关修改；媒体测试采用上文冻结JAR独立重跑。当前工作区最后一次完整Maven重跑没有成功，不能据此声称整个共享工作区已构建通过。

## 数据与边界

V19仅增量收紧当前文档和历史快照的JSON约束。NativeEditorIT已验证HTTP拒绝时不写正文或历史，直接SQL写入原型/额外root均被约束拒绝；在独立测试数据库先迁移至V18、写入原型正文后，V19明确失败并回滚，原始行保留。此预期失败会输出Flyway错误日志，对应用例实际通过。

本次未清理已有业务数据库或附件，未提交、推送或部署。上述客户端证据来自桌面Chromium自动化，不覆盖物理输入法、真机移动端或生产环境。

# 后端复杂内联表达式检查与修复

[文档导航](../README.md) · [实施计划](../superpowers/plans/2026-11-08-readable-expressions.md) · [表达式规范](../coding-conventions.md#3-排版表达式与控制流)

## 检查范围

检查全部八个后端模块的550个生产Java文件，实际修改101个生产文件，并增加一个源码守卫测试。common纯工具/工厂检查后保持不变。按knowledge、agent基础设施、asset/capture/blog和其余边界分工；另一聊天的Builder、预签名上传与Sonar工作释放源码和Maven后开始，保留全部既有未提交工作。

本次只改表达方式：命名参数对象，分开执行与转换，不改变JSON、schema、SDK配置、默认值/null、集合语义、校验、权限、幂等、事务或资源生命周期。

## 实际整理

- AgentService.contextDocuments：独立Query构建、search调用和候选映射；材料查询、任务命令和模型读取分别命名，原来的两次模型读取保留在原阶段。
- Agent材料和审批：元数据、正文包装、持久化及JSON步骤独立；preview仍在fenced回调内，材料缺失才freeze，原两次审批inspect保留，UUID和body读取顺序不变。
- 知识库：导入/导出Builder、查询与Stream/Optional映射、正文与附件构造、编辑回执、游标及HTTP结果分步表达。Optional空分支不解码或回放。
- 身份、资产、收集、博客：请求与命名构造先准备，执行后再包装HTTP响应；数据查询与投影分离，序列化后才执行写入；S3、Apache及其他SDK先构造配置/请求，再调用。预签名长度/类型/If-None-Match和敏感Builder脱敏保持。
- Agent框架：模型与工具输入、SDK ToolBase.Builder、完成检查载荷、MCP目录/调用、审批恢复和权威持久化分步；预算、授权、dispatch、回调惰性和fencing边界保留。
- 全局搜索与备份：筛选对象、跨业务查询、合并映射、JSON/Base64/hash分步；备份列表/上传/下载请求具名，输入流和client继续在原try-with-resources范围关闭。

保留项：简单getter、小值对象、纯集合转换、Stream纯映射直接构造结果、工厂方法最终返回Builder、异常supplier及既有线程/异步回调。没有增加微方法或为了每个字面量单独命名。

## 持续约束与复核

新增[ProductionExpressionStyleTest](../../backend-app/src/test/java/com/donts/backend/bootstrap/ProductionExpressionStyleTest.java)，仅用JDK25语法树解析生产源码，不解析类型、不运行处理器或生成文件。守卫拒绝Builder/newBuilder/build链直接作为其他方法或构造器参数，也覆盖SDK接收尚未build的Builder。反例覆盖业务调用、嵌套构造及SDK Builder；独立构造、工厂返回及惰性纯映射通过。

独立交叉评审覆盖各组增量，检查副作用与校验顺序、短路、回调和事务。补齐三处查询/Optional混写遗漏后，全仓Builder入参扫描为0。该守卫不冒充完整行为分析，任意方法的职责和纯度仍需人工判断。

## 实际验证

以下均为本轮整理后的实际执行，未跳过公共质量、Agent规范或格式检查：

| 检查 | 结果 |
| --- | --- |
| 标准完整verify | 90组520项，失败/错误/跳过均0；包含源码守卫的正反例 |
| 直传与联合备份恢复 | DirectAssetUploadIT 5项、MaintenanceIT 2项，全部通过 |
| Agent隔离适配 | 四组33项，失败/错误/跳过均0 |
| Agent HTTP/浏览器 | 18组HTTP、17组浏览器检查通过，浏览器错误0；汇总20组场景 |
| 通用Java/客户端业务回归 | 29组通过，含真实JAR、知识/收集/发布/附件、设备会话、CLI和扩展 |
| Python脚本测试 | 28项通过 |
| AST静态鲜扫 | 550生产源码，Builder链直接入参0；生产源码私有目录编译也为0错误 |
| 文档与差异 | 95份Markdown，0失效本地链接；两仓git diff --check通过 |

实际命令：

```sh
./mvnw -B -ntp verify
./mvnw -B -ntp verify -Pintegration -Dit.test=DirectAssetUploadIT,MaintenanceIT -Dtest=NoSuchTest -Dsurefire.failIfNoSpecifiedTests=false
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb
python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

第二条命令在全量快测通过后只执行所选真实集成，避免重复快测；不把未运行的其他IT称作本轮通过。首次编译发现设备列表和收集列表的局部变量与原依赖/参数重名，已纠正后重新执行标准verify通过。

日志：`/tmp/donts-inline-verify.log`、`/tmp/donts-inline-integration.log`、`/tmp/donts-inline-agent-acceptance.log`、`/tmp/donts-inline-client-acceptance.log`、`/tmp/donts-inline-python.log`。Agent证据：`.local/agent-tests/9c11ef46a4db/`；通用客户端证据：`.local/client-tests/de878ca4dc91/`。所有550个生产源码的哈希在验收前后相同，记录于`/tmp/donts-inline-verified-source-hashes.json`。

只对本轮102个Java文件限定格式化；没有对其余数百项未提交工作做批量格式改写。独立增量和开始时快照保留在`/tmp/donts-inline-knowledge.patch`、`/tmp/donts-inline-agent-only.diff`、`/tmp/inline-business.diff`、`/tmp/inline-boundaries.diff`及各自before目录，根工作范围快照位置记录于`/tmp/donts-inline-root-before-path.txt`。

本轮未修改客户端、未提交、未推送或部署。真实模型、真实外部MCP、真机与物理输入法不由合成协议服务代替。

# 对外内容操作验收

状态：实现、独立复核修复及最终验证已完成。设计见[方案](../superpowers/specs/2026-11-07-content-operations-design.md)
，使用与完整边界见[内容操作](../features/content-operations.md)。

## 已执行证据

- 在原冻结JAR上新增真实ContentOperationsIT：预览端点预期200、实际404，观察到缺失能力的RED。
- 首轮完整快速测试BUILD SUCCESS；随后共享正式verify涵盖58组345项快速测试（含架构、读取和编辑）及9组36项既有真实IT，失败/错误/跳过均0，日志
  `/tmp/donts-complexity-verify-final.log`。
-
新内容操作在独立临时工作目录复制本轮JAR、单独编译当前测试并启动Testcontainers，5项实际JAR/HTTP用例通过：预览无写、提交/重放、并发单修订、回执注入失败回滚及重试、旧回执不覆盖新修订、跨归属资源、严格输入、Unicode和快照游标。首轮JSON字符串拼接断言误把相邻text节点拆分当作文字丢失，改为真实text投影断言后通过，未修改实现掩盖问题。
- `python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb`
  ：真实客户端26项全部通过；包含既有Web/博客/扩展和构建后CLI，新增prepared预览/提交/重放及媒体替换，验证旧历史资源和展示属性保留。报告
  `.local/client-tests/4d50b1d3743a/browser-report.json`，该JAR早于下方最终边界修复；不将其冒充修复后的客户端重跑。
- SDK check/test/build/artifact通过，126项单测及3项artifact；CLI
  check/test/process通过，188项单测及7项子进程测试，实际SIGINT后保留prepared、exit7并相同请求重放。日志
  `/tmp/donts-content-sdk.log`、`/tmp/donts-content-cli.log`。
- API client和Web类型检查通过，客户端JS语法及两个仓库git diff --check通过；OpenAPI生成和CLI schema生成完成。

## 独立复核与修复

独立复核发现两项P2：set_content缺失/null意外清空，以及暂存列表为空时属性操作提前重建节点。新增回归均观察到RED；前者改在公开编译边界拒绝null、保留显式[]
，后者在领域仅修改类型化原型属性并保留独立暂存子结构，到finish重建。追加公开移动/删除选择最多100项，与OpenAPI对齐。CLI
README旧读取说明已修正。最终正式命令`./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=ContentOperationsIT`
成功：58组353项快速测试及6项真实HTTP集成通过，失败/错误/跳过均0；含新增真实列表批次与缺省/null拒绝。日志
`/tmp/donts-content-final-verify.log`。修复范围独立复查全部ADDRESSED，未发现新增实质问题。

## 数据与交付边界

V20只增加有界成功回执表。每个首次成功提交推进一个修订，正文、搜索/链接/资源投影、历史与回执同事务；请求重放不写新修订。预览只读元数据，无网络和对象字节副作用。

只使用本次专用容器、随机回环端口和临时工作目录；脚本清理自身资源和临时凭据。未读取旧配置、接管旧数据或操作生产；未提交、推送或部署。Agent运行时、draw.io内部编辑、自动并发合并与原生真机不在验收范围。

最终JAR SHA-256：`fa04d28cdeafff46b4d1913ccf8a06bd4b66d5e72f43fefac69c5d5e1560385b`。修复后同JAR已执行
`python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb --skip-blog-build`，复用已验证博客产物，真实26项再次全部通过；报告
`.local/client-tests/f2fbbfe3bb85/browser-report.json`，日志`/tmp/donts-content-client-final.log`。临时环境文件与冻结JAR已清理。

最终文档检查69份Markdown、0个失效本地链接；两仓库git diff --check、契约快照逐字对比、API client/Web类型检查均通过。

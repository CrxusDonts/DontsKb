# 让下一次改动也能顺手更新文档

[文档中心](README.md) / [开发指南](development.md) / 文档维护

评审文档时可以只问一个问题。**第一次接触这个功能的人，看完能判断刚才那一步是否成功，接下来该做什么吗？**

例如，「支持幂等」对准备重试的人帮助有限。[局部修改](content-changes-api.md)给了一个更具体的判断。原样重试拿到第 8 版的成功回执时，文章可能已经到第 9 版。想核实这笔写入就看回执，想知道最新正文就重新读取。两种需要都得到了回答。

## 改动发生时，先找到该改的那一页

改功能的人最清楚行为哪里变了。写测试时，放一份新旧结果在手边，顺着下表找到读者会打开的页面。没有对外影响的内部调整，核对已有源码链接即可。

| 变化 | 首先更新 | 一起核对 |
| --- | --- | --- |
| 用户第一次接触的入口、产品范围或截图 | [使用指南](user-guide.md)或对应专题 | [首页](../README.md)的承诺、截图或主路径是否还成立 |
| 草稿、保存、块操作、恢复 | [保存过程](document-save.md)或[内容契约](content-contracts.md) | [历史与搜索](navigation-and-history.md)、[局部修改](content-changes-api.md)和 [CLI](cli.md) 是否引用了同一条规则 |
| 卡片、文件或对外可见范围 | [收集](capture-cards.md)、[附件](assets-api.md)或[发布](personal-blog.md) | [媒体引用](media-operations.md)、[导入与回收站](imports-and-trash.md)里的失败与恢复方式 |
| HTTP 字段、状态、错误码或 SSE | [服务端 OpenAPI](../backend/backend-app/src/main/resources/static/openapi.yaml)和接口测试，按[开发指南](development.md#openapi-契约与类型生成)同步生成文件 | 受影响的请求示例、时序图、[Agent 回放](agent-protocol.md)和对应客户端 |
| 迁移、表结构、数据归属或并发规则 | [后端架构](../backend/docs/architecture.md#事务边界与咨询锁)和[对应业务专题](../backend/docs/README.md) | 对照[增量迁移](../backend/docs/operations.md#v1-数据库基线)与当前 Mapper，确认校验、清理、回滚分别由谁负责 |
| 构建、配置项、备份或部署 | [开发指南](development.md)或[运维手册](operations.md) | 脚本参数、运行目录、前置条件和[测试环境](testing-and-environments.md) |

一个事实尽量只在一处完整解释。例如「保存当前版本」是否推进修订，以 [HistoryService](../backend/knowledge/src/main/java/com/donts/backend/knowledge/application/history/HistoryService.java) 和[历史测试](../backend/knowledge/src/test/java/com/donts/backend/knowledge/history/HistoryFlowTest.java)核对，在[保存与恢复](document-save.md#版本选错了怎么退回去)解释一个完整例子。其他页面给读者一句结论和链接。命令清单、配额与配置默认值尤其容易在复制后过期。

## 按阅读目的写

- **项目首页**让人看到能做什么。保留示例、效果图和下一步入口。环境变量、字段表和故障排查各有专题。
- **流程导读**先给一个具体问题，选同一张卡、同一篇文章或同一个任务走到底。每一步说清谁发起、什么已保存、从哪里看出成功。成功路径讲完再选一个最容易误判的失败分支。
- **接口参考**适合查找。保留输入、返回值、约束和重试条件。完整字段链接到契约。长报文、罕见分支可以放进 `<details>`。
- **操作手册**从症状或目标开始，给运行目录、前提、成功信号和失败后的处理。涉及数据时明确哪些内容会保留、哪些步骤不可逆。
- **历史方案**保留当时的判断和取舍，开头标出历史范围并指向当前入口。读者不应靠日期猜测一项提议有没有实现。

遇到「谁先收到回执」再画时序图，遇到「下一步能去哪」再画状态图。比较几个入口看到哪一版，用[发布对照表](personal-blog.md#同一篇笔记三个人看到哪一版)就够了。图和正文沿用相同对象、编号和术语。图里写结论，正文留出能复制的命令与报文。

## 让例子接受检查

从仓库根目录执行，按情况选择。例子使用构造数据，不放真实账号、私有链接、凭据或生产日志。

| 改动范围 | 命令 | 能发现什么 |
| --- | --- | --- |
| 文档、改名、移动代码或替换图片 | `corepack pnpm check:docs` | 本地文件、常用 Markdown 标题锚点、显式锚点及 HTML 图片引用失效 |
| 接口、报文或事件 | `uv run scripts/check-doc-examples.py` | 接口路径、请求字段、示例响应和 SSE 数据偏离当前服务端契约 |
| Agent 示例或事件消费逻辑 | `corepack pnpm --filter @dontskb/web test tests/unit/features/personal-agent/protocol-example.test.ts` | 真实 Web 解析器在不同回执顺序下，是否仍能得到文中描述的提案与任务结果 |
| 链接检查脚本 | `node --test tests/tooling/docs.test.mjs` | 断链、中文标题、同名标题、代码围栏和深浅色图片的检查是否仍然有效 |

[链接检查](../scripts/check-docs.mjs)随 `corepack pnpm verify` 执行，不访问外网。它处理仓库常用的行内链接、`#` 标题和单行 HTML 标签，无法判断图片里的界面是否过时。截图改动后还要打开明暗两版并检查窄屏。

[协议检查](../scripts/check-doc-examples.py)单独运行，需要 uv 和 Python 3.10 以上，首次运行会在隔离环境准备脚本声明的依赖。它读取本地 Java OpenAPI，扫描 `docs/` 顶层现行指南、`backend/docs/features/` 和后端契约页中用反引号标注的完整 HTTP 方法与 `/api/v1/…` 路径。查询参数、缩写路径、自然语言和事务语义仍需对照实现与测试。

新增完整 JSON 请求时，参照[收集示例](captures-api.md)的 Markdown 源码，在 `json` 代码围栏正上方加一行注释。下面的路径要换成 OpenAPI 中的实际模板。

```html
<!-- openapi POST /api/v1/captures -->
```

如果只展示几个字段，标明节选并省去标记。Agent 示例还有一份[完整会话](examples/agent-edit.json)，检查会核对正文摘出的两次请求与 SSE 帧。[回放单测](../apps/web/tests/unit/features/personal-agent/protocol-example.test.ts)直接读取同一份文件。以上检查都不访问业务服务，不能代替真实接口或设备验收。

## 交付前从读者入口走一遍

从[文档中心](README.md)点进去，先不展开细节，看能否说清正常结果。再试一次中断或冲突，看能否判断该重试、查回执还是保留原件。最后对照本次改动的测试与实际输出，确认图、样例、命令和结论讲的是同一个过程。只报告本次实际验证过的范围。

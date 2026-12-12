# 保存时又敲了一行，哪一版会留下来？

[文档](README.md) / [架构](architecture.md) / 保存与恢复　·　[正文格式](content-contracts.md)　·　[局部修改 API](content-changes-api.md)

[Pi Agent 笔记](examples/pi-agent-loop.md)刚被[助手改到第 8 版](agent-protocol.md)。你补上一段日志，电脑开始保存。响应还没回来，你又写了一句结论。这时手机刷新，能读到哪一段？

**手机能读到服务器已提交的最新一版。** 假设没有其他人写入，第一次提交后手机能看到日志，第二次提交后才看得到结论。电脑上两段都在，靠的是每次保存都能认出自己对应的那份草稿。

## 同一台电脑，连续写两次

下图用 A、B 代指同一个 Web 编辑会话里先后产生的两份草稿。B 包含 A 的内容。特意让第二次输入发生在第一个请求发出之后，平时连续打字可能合并成一次保存。

![先把 A 存到本机并提交。在第 9 版响应到达前写下 B。客户端保留 B，以第 9 版为基础再次提交，得到第 10 版。](assets/document-save.svg)

| 时间点 | 电脑上保留的内容 | 手机重新读取的结果 |
| --- | --- | --- |
| A 已落盘，服务器还没提交 | 新增日志 | 第 8 版 |
| B 已落盘，服务器刚提交 A | 日志和结论 | 第 9 版，只有新增的日志 |
| 电脑收到 A 的回执 | B 仍在，本次提交的基准改为 9 | 仍为第 9 版 |
| B 也提交并收到回执 | 清理匹配的草稿，显示已保存 | 第 10 版，两处都在 |

这里有两个容易混淆的编号。`draftRevision` 在本机标识一次编辑，清理草稿时要匹配它。`baseRevision` 是提交所依据的服务器修订号。只有确认前一次是**自己刚才的写入**，编辑器才能把 B 接在它后面。换成手机先改了原文，处理就不同了。

<details>
<summary>展开一次完整的 Web 保存请求，看看版本号分别放在哪里</summary>

为便于阅读，假设另有一篇只含一个段落的测试页。下面是 `PUT /api/v1/documents/{id}` 的整个请求体。整篇保存会替换正文，不能把这个单段样例直接发给已有长文。

<!-- openapi PUT /api/v1/documents/{id} -->
```json
{
  "baseRevision": 8,
  "title": "Pi Agent 事件笔记",
  "content": {
    "schemaVersion": 4,
    "editor": {
      "type": "doc",
      "content": [
        {
          "type": "paragraph",
          "attrs": { "blockId": "00000000-0000-4000-8000-000000000008" },
          "content": [{ "type": "text", "text": "一次运行里可能有多个 turn_end。" }]
        }
      ]
    }
  }
}
```

保存成功后读响应的 `data.revision`。这里文章从 8 变成 9，传输格式 `schemaVersion` 仍是 4。[Web 适配器](../apps/web/src/features/documents/document-contract.ts)负责本地编辑器模型与传输封装之间的转换。`blockId` 定位段落，改一句话通常沿用原来的 ID。

</details>

## 另一台设备抢先保存了

换个顺序。电脑和手机都从第 8 版开始写。手机先保存成第 9 版，改的是工具返回值。电脑还拿着第 8 版补的日志。此时如果只把电脑请求里的 `8` 改成 `9` 再提交，就会用整篇旧内容覆盖手机刚改的段落。

| 看到的信号 | 先做什么 | 为什么 |
| --- | --- | --- |
| `409 revision_conflict` 或本机检测到新修订 | 保留电脑草稿，读第 9 版，对照两处修改后再保存 | 服务器拒绝了旧基准，不能推断两个版本能自动合并 |
| 发出整篇保存后断网 | 保留草稿，恢复连接后重读文章，核对内容和历史 | 回执可能丢在路上，单凭超时无法判断是否提交 |
| Web 显示「修改已保存到服务器，本地草稿清理失败」 | 点「重试清理草稿」 | 服务器已经确认 A 为第 9 版。重试只清理本机的 A，不会再提交正文或删掉后写的 B |
| Web 显示「本地草稿保存失败」 | 保持页面打开，先另存未同步文字，再重试保存草稿 | 本机写入或更新基准失败，最新修改可能只在内存中 |
| Flutter 提示「发现本机未确认草稿」 | 选「恢复草稿」继续写，或确认不需要这份内容后选「放弃草稿」 | 决定前显示只读的服务器版本，输入和保存快捷键都不会覆盖待恢复草稿。若恢复时服务器已有新修订，会进入冲突处理 |
| Flutter 显示「草稿保存失败」 | 用「复制当前内容」留一份副本，检查本机存储，再点「重试」 | 启用了本机草稿的编辑会话必须先写入草稿，写入失败时这次修改还没有发往服务器 |
| Flutter 提示本机草稿已在其他窗口更改 | 保持当前窗口打开，先「复制当前内容」，再重新打开文档核对草稿 | 两个窗口都可能写出本机第 1 版。后写的窗口发现草稿与自己读到的内容不同，会保留当前编辑，停止覆盖和提交。先前请求的回执也只能清理与它对应的草稿 |
| 新版客户端留下的草稿无法读取 | 保留本机数据，换支持该格式的客户端打开 | 旧客户端无法安全重写未知结构 |

**如果只改一个段落**，外部程序可以用[局部编辑计划](content-changes-api.md)。它会额外保留操作回执，结果未知时能用原计划和摘要核对同一次提交。整篇 `PUT` 没有这份计划回执。

## 为什么保存后搜索、反向链接和历史能一起更新

假设你把一段文字改成了指向另一篇笔记的内部链接。打开原文要能看见新段落，搜索要能命中，目标页的反向链接也要能跳回来。后端从同一份新正文提取这些信息。

1. [DocumentService.save](../backend/knowledge/src/main/java/com/donts/backend/knowledge/application/document/DocumentService.java) 核实文档归属、基准修订和附件。写数据库时再次按旧修订做条件更新，防止检查后被其他请求抢先提交。
2. [MybatisDocuments](../backend/knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/document/MybatisDocuments.java) 更新当前正文引用的附件、用于搜索的块和页面链接，再追加新历史与该版的附件引用。这些步骤在同一事务中，失败会一起回滚。
3. 事务提交后，其他设备重新读取就能看到新修订。已经打开的页面还需要刷新或完成自身同步。博客读者看到的仍是[上次发布的快照](personal-blog.md)。

长文也遵循同一规则。比如第 1,001 个段落带有内部链接，后端分批写入索引时会接着前一批的位置编号，反向链接仍能定位到原段落。删掉这一段再保存，当前索引随之更新，旧修订仍保留原文。见[长文保存与回滚测试](../backend/backend-app/src/test/java/com/donts/backend/integration/DocumentProjectionIT.java)。

## 版本选错了，怎么退回去

现在文章已经到了第 10 版。想给这一稿起个标记，点「保存当前版本」，当前仍然是 10。想拿回第 8 版的标题和正文，就在历史里选择第 8 版并确认恢复。

此时请求是 `POST /api/v1/documents/{id}/versions/{revision}/restore`。路径中的 `{revision}` 填 **8**，表示取回哪一版。请求里的 **10** 是你刚核对过的当前版本。

<!-- openapi POST /api/v1/documents/{id}/versions/{revision}/restore -->
```json
{ "baseRevision": 10 }
```

恢复成功会产生第 **11** 版，第 9、10 版照样可以查。若此时手机又先保存了，恢复同样会遇到修订冲突。页面进了回收站时，先[还原页面](imports-and-trash.md#回收站边界)，再看历史。

如果助手刚改了这篇文章，Web 会先读回最新版本，再允许编辑标题、正文或恢复历史。看到「助手修改已应用，暂时无法读取最新文章」时，点「重试读取修改结果」。这一步只重新读取文章，不会再执行一次助手修改。读回后若有本机修改冲突，先对照两份内容，再决定保留哪一份。

## 跟着代码验证

| 想看哪一步 | 从这里读 |
| --- | --- |
| 两份草稿怎样串行保存 | [Web 保存控制器](../apps/web/src/features/documents/editing/save-controller.ts) · [草稿存储](../apps/web/src/features/documents/editing/draft-store.ts) · [并发保存测试](../apps/web/tests/unit/features/documents/save-controller.test.ts) |
| 不同客户端如何送出和保留正文 | [Web 请求](../apps/web/src/features/documents/use-document.ts) · [Flutter 文档草稿](../apps/flutter_client/lib/data/document_draft_store.dart) |
| 标记和恢复分别做了什么 | [HistoryService](../backend/knowledge/src/main/java/com/donts/backend/knowledge/application/history/HistoryService.java) · [历史测试](../backend/knowledge/src/test/java/com/donts/backend/knowledge/history/HistoryFlowTest.java) · [接口细节](../backend/docs/features/document-history.md) |

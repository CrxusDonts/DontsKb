---
name: dontskb-documents
description: 在 DontsKb 创建、局部编辑或组织正式文章。适合将内容写为页面、修订指定段落、移动页面或恢复指定历史版本。
---

# 写入正式文章

新文章先用 `dontskb docs preview-markdown --file "$FILE"` 转换一次，检查回执中的告警，把 `data.content` 原样保存到本次任务的私有 JSON 文件。执行 `dontskb docs create --title "$TITLE" --file content.json --operation-id "$OP"`，有明确父级时传 `--parent-id`。保留回执中的文章 ID。创建响应丢失时用同一份 JSON、同一操作号和其余原参数重试。

改现有文章时，先用 `docs read <id> --view outline` 找到段落，通过 `blocks get <id> --block-id <id>` 取得原生块与当前修订。依据 `dontskb schema edits` 的公开结构写操作数组。比如局部替换可使用以下操作，把示例中的块和文字换成实际读到的值。

```json
[{"type":"replace_text","blockId":"已有块的ID","text":"现有文字","replacement":"新文字","expectedOccurrences":1}]
```

```bash
dontskb changes prepare "$DOC" --base-revision "$REV" --file edits.json --out prepared.json
dontskb changes preview --file prepared.json
dontskb changes commit --file prepared.json
```

核对预览覆盖的块和内容。用户只要草稿或预览时停在提交前。已授权保存的修改提交同一份 prepared 文件，凭服务端回执说明生效修订。修订冲突时重新读取并准备；提交结果未知时保留原文件重试。局部改字不要把 Markdown 阅读视图整篇写回，以免损失布局、批注定位或媒体属性。

移动页面前用 `docs tree` 核对目标父级和顺序。恢复旧版本时用 `docs versions` 定位历史修订、`docs version` 核对内容，再按用户指定的版本和当前基础修订调用 `docs restore-version`。

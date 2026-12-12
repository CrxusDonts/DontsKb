---
name: dontskb-inbox
description: 整理 DontsApp 里已经存在的收集卡片，包括筛选、追记、标记、归档，以及应用户要求把选定卡片转为正式文章。
---

# 整理已有收藏

先确定用户要求的范围。可用 `dontskb captures list --tag "$TAG" --limit 20` 找候选，更多结果用原游标续页。若只是问“哪些值得整理”，先按内容给出判断；用户已指定卡片和修改动作时直接执行。标题相似时用 `dontskb captures get "$CARD"` 核对原始链接、追记和当前修订。

- 标题、置顶和归档可以一次更新。例如 `dontskb captures patch "$CARD" --pinned false --archived true --base-revision "$REV"`。遇到冲突，重读后确认原意仍适用。
- 添加标签用 `dontskb captures tag add "$CARD" "$TAG"`。用户补充的内容用 `dontskb captures entry add "$CARD" --body-file "$FILE"` 追加。追加后连接断开时先查追记，核对是否已保存。
- 用户要求将选定收藏整理为正式文章时，执行 `dontskb captures promote "$CARD" --operation-id "$OP"`，记录回执中的 `data.documentId` 和标题。转正响应丢失且返回 `retryable: true` 时，使用原操作号、原卡片及相同参数重试。遇到操作冲突或没有操作号时，通过目标父级、文章标题及原文核对结果，证据不足时报告结果未知，勿更换操作号重新创建。归档、移入回收站和永久删除是不同的请求。

多张卡片分别取得回执，报告实际成功的条目；部分失败时从未完成的条目继续。

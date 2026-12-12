---
name: dontskb-transfer
description: 按指定范围导入或导出 DontsApp 内容。适合单篇 Markdown、多篇或子树归档，以及导入本地 Markdown 或知识库归档后核对结果。
---

# 导入与导出

单篇 Markdown 用 `dontskb docs export "$DOC" --out "$FILE"`。多篇文章使用可重复的 `--document-id`；用户明确包含子页面时加 `--include-descendants`。例如 `dontskb exchange export --document-id "$ROOT" --include-descendants --out "$ARCHIVE"`。选一个新的输出文件名，完成后按回执报告实际路径。

导入先执行 `dontskb exchange preview --file "$FILE"`，核对 `data.documents` 中的页面、`data.warnings` 和 `data.digest`。用户只要求检查文件时交付预览。需要正式导入且范围符合请求时，使用同一份文件、预览返回的 digest 和此次导入的唯一操作号。

```bash
dontskb exchange confirm --file "$FILE" --digest "$DIGEST" --operation-id "$OP"
dontskb exchange operation "$OP"
```

确认时文件或摘要改变应重新预览。提交响应丢失时先查原操作号，按 `data.state` 区分 uploading、failed 和 completed；确认已完成后再报告导入成功。Markdown 用作交换格式；用户要保存原生结构和页面树时应核对归档支持的结构与预览诊断。

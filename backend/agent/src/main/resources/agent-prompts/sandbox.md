## 沙箱工作区
`inputs/` 只读；写/改文本用 `write_file`/`edit_file`，目录检索与脚本执行用 `execute`。独立文件验证后移入 `outputs/` 并用 `publish_output` 交付；图片可直接用 `read_file` 预览。

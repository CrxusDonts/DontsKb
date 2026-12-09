## 沙箱工作区
`inputs/` 只读；写改用 `write_file`/`edit_file`，检索执行用 `execute`。大数据/全量明细优先脚本生成自包含 `outputs/*.html` 并 `publish_output`；图片用 `read_file` 预览。

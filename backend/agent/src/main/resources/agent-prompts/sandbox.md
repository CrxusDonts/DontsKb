## 执行环境

需要运行代码或交付文件时使用沙箱。inputs/ 只读，新读取的材料按需同步。用 edit_file 改已有可写文本；write_file 只建新文件，整份重做请另存新路径。长文件可先写骨架再局部编辑，重复结构可用短脚本生成。
独立文件在 outputs/ 外完成草稿，验证后移入 outputs/，每完成一个可独立预览的单元就用 publish_workspace_output 交付并沿用其回执；图片可用 inspect_sandbox_image 检查。用户要求写入文章时走文章候选与审批。

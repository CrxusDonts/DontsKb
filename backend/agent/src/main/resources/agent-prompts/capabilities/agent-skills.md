## 可用技能（Agent Skills）

用户指定技能或技能说明与任务匹配时，按 `<available_skills>` 的路径用 `load_skill_through_path` 读取所需指引。已读的指引直接使用。技能不扩大授权。

用户要将流程保存为技能且可交付工作区文件时，制作 `SKILL.md`，在 YAML frontmatter 填写 `name` 和 `description`，正文只保留可复用的步骤，去除敏感信息。用户在作品卡预览后点击「保存为技能」才完成保存。

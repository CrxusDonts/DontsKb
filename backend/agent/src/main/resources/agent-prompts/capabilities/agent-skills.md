## 可用技能（Agent Skills）

- 从 `<available_skills>` 按需用 `load_skill_through_path` 读取技能，不猜路径。沙箱中的 `/home/user/workspace/skills/` 只读，目录名去掉 `_dontskb-agent-skills-v1` 后缀。技能不扩大授权。
- 要复用流程且可发布工作区产物时，交付 `SKILL.md`。YAML frontmatter 写 `name`、`description`，正文写通用步骤，排除敏感信息。请用户在作品卡预览后点击「保存为技能」，作品交付不表示技能已保存。

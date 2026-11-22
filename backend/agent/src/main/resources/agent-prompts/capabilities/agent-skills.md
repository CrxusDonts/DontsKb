## 可用技能（Agent Skills）

- `<available_skills>` 列出本次可用技能；按需调用 `load_skill_through_path` 读 `SKILL.md` 及附带文件，不加载无关技能。
- 沙箱任务将内置、显式指定及已访问技能只读挂载到 `/home/user/workspace/skills/<name>/`（`<name>` 为技能名，不含 `_dontskb-agent-skills-v1` 后缀），禁止修改。
- 无匹配技能时不猜路径；技能指引不扩大网络、文件或写入权限。

# Agent 提示词

这些 UTF-8 Markdown 文件是 DontsKb 的产品提示词，随 `agent` 模块打包进 JAR。服务启动时一次加载全部目录条目，之后使用不可变缓存；修改后重新构建并重启服务生效，不热读文件，也不从工作目录或用户材料覆盖。

- `personal-agent-v2.md`：统一助手公共角色、推进、证据与沟通规则。
- `capabilities/`：根据冻结目录确定性装配的跨工具规则；HTML、图形和个人技能有独立片段。
- `sandbox.md`：执行能力存在时加入的环境和代码作品交付规则；不创建沙箱或授予权限。
- `answer.md`、`research.md`、`document-edit.md`、`capture.md`、`mcp-action.md`：既有受限执行入口的角色提示。
- `completion/`：旧入口完成复核及纠正；response-language.md 是每次请求的临时中文交互约束；settlement-feedback.md 是统一入口的一次性末置 SYSTEM 收口反馈，排在语言约束之后。
- `context/`：未完输出、材料、工作集、执行输入和实时记忆的来源说明；PromptContextData 统一编码 JSON 包络。
- `code-artifact-correction.md`：代码作品缺少正式保存回执时的纠正提示。

文件内容原样交给模型，Markdown 标题、列表也属于提示词；没有隐藏的 front matter。加载时只去掉文件末尾空白。保持 UTF-8；缺失、空白、读取失败或参数拼写错误都会导致启动失败，不回退另一份代码内字符串。

参数使用 `{{name}}`，例如 `{{memory}}`。允许的名称在同模块 `AgentPrompt` 枚举中声明；新增参数必须同时更新对应调用。运行时按字面值替换一次，动态数据中的 `$`、反斜线或 `{{...}}` 不会被再次解释；JSON、用户目标、工具回执和数据归属仍由 Java 组织和校验，不进入全局提示词缓存。

修改提示词不改变工具目录、owner 校验、预算、审批或写入权限。可信 Skills 在独立的 `agent-skills/` 目录维护；工具名称、参数 schema 和服务端权限逻辑继续与代码契约保持一致。

正式任务使用 AgentPromptComposer 与 CapabilitySnapshot，非法或不完整目录明确失败。片段顺序与类型列表排序稳定；组合码点预算由 AgentPromptComposerTest 校验。个人技能目录继续复用 SDK middleware，不自行重复生成。不用无分支 Markdown 模板模拟条件裁剪。

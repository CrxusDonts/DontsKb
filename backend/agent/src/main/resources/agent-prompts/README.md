# DontsApp Agent 提示词

主会话依次加载通用原则、产品交互规则和已开放能力的指引。主模板最多 500 字，交互规则最多 300 字，条件片段各自最多 150 字。新增工具时先检查工具描述、参数定义和返回值是否足以指导模型。

| 模型的任务 | 维护位置 | 何时进入请求 |
| --- | --- | --- |
| 理解和推进用户目标 | `core.md` | 主助手每次调用 |
| 展示结果、引用和入口 | `interaction.md` | 主会话在通用原则后加载一次 |
| 限制与交付目标 | `capabilities/read-only.md`、`context/delivery-targets.md` | 显式只读或用户指定清单时按需加入，二者互斥 |
| 跨工具指引 | `sandbox.md`、`capabilities/{knowledge,document-writing,approval-bypass,agent-skills,schedule,web-research}.md` | 冻结目录中对应能力开启时 |
| 填写单工具参数或解释回执 | 对应工具定义、字段 schema 和返回值 | 该工具实际开放或已被调用时 |
| 阅读历史、冻结输入和材料 | `context/` | 有对应数据时，作为带来源的数据消息 |
| 回复语言与上下文压缩 | `completion/` | 语言约束按请求加入，压缩按阈值触发 |
| 分工、分析偏好、建议发布资料、理解收集或整理文章 | 对应角色文件、`workflow/` | 仅由该专用入口调用 |

`AgentPrompt` 登记资源路径、模板参数。所有文件随 JAR 打包，启动时校验 UTF-8、非空和模板参数后缓存文本。变量 `{{name}}` 只按字面替换一次；动态输入中的同形文字始终是数据。

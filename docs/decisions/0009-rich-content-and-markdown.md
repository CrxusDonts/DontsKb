# ADR 0009：版本化富文本与 Markdown 交换

> 关于保留原型v1–v3的部分已由 [ADR 0012](0012-native-content-only.md) 替代；其余业务与对象设计继续有效。

- 状态：accepted（用户已授权知识库按规划持续实现，具体实现取舍由本次工程判断补足）
- 日期：2026-11-07
- 接续：[0006 首条写作链路](0006-first-knowledge-slice.md)

## 决定

权威正文继续为领域结构JSON。新增v2支持嵌套引用/列表、代码、分隔线和安全链接；v1已存在的快照不重写，按原版本解释。新增V7迁移放宽本系统正文的版本约束，不修改V1或连接旧DontsKb数据库。

用CommonMark
0.32.0与同版本删除线扩展解析和渲染Markdown，接口放knowledge应用层，适配实现位于infrastructure/content/markdown；领域层没有解析库或JSON依赖。初查索引中的0.27.1较旧，直接核对官方release后改用带嵌套保护和病态输入修复的当前正式版本。

Markdown预览仅转换、不写库，返回结构正文和可检查告警；确认复用现有文档创建/保存及CAS/事务历史流程。导出统一JSON响应，包含文档标识、标题、修订、文本和告警；没有新磁盘/ZIP或自动远程资源流程。

## 理由与代价

不手写通用Markdown解析器，不以Markdown代替精确正文身份或历史。HTML与图片有明确文字保留策略，客户端不会把未校验转换当作完整编辑结果。Markdown本身不能表达所有空段、文本分段、块身份或未来节点，结构JSON仍是精确读写入口。

旧前端的Tiptap10契约与新后端不一致，不能未经转换直接提交。前端接入需要明确适配与真实编辑测试；本ADR不表示已支持旧正文、内联附件、任意Tiptap节点或前端验收。

约束、接口、限制和可执行证据入口见[正文v2](../features/rich-content.md)、[Markdown](../features/markdown.md)、[公开契约](../contracts.md)
及[测试矩阵](../testing.md)。

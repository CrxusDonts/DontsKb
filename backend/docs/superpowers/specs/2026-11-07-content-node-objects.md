# 正文节点对象模型

用户已确认“计划然后修改”，沿用现有checkout与并行授权，直接执行，不增加批准停点，不提交/推送/部署。

## 目标

原生v4节点采用明确Java类型与类型化属性；具体节点封装自身属性、直接子结构规则、局部文本语义和本节点资源声明。DocumentContent只管理版本分派与整篇约束。原生Tiptap
JSON的type/attrs/text/content/marks、attrs内部显式null与默认值、缺省/空集合无损保留（节点顶层null沿用既有NON_NULL省略策略），不改变HTTP/OpenAPI/数据库格式。

## 方案

采用浅层接口及组合：EditorNode作为公共节点入口，BlockNode/InlineNode区分结构角色，各功能子包放置final具体节点和属性值。允许sealed入口配合non-sealed角色解决未命名Java模块跨包限制，不引入JPMS或深继承。属性是有明确字段的不可变值，字段存在性以类型化FieldValue记录，不在领域节点中保存Map<
String,Object>。标题、表格、列表、分栏、资源分别自校验；公共校验只处理Unicode、范围、集合不可变和marks组合等稳定原语。record可以包含完整行为。

TiptapNodes为知识公开API的协议构造/属性投影边界，接受旧JSON形状并构造具体节点；只有此边界与Jackson模块处理动态属性Map，领域规则不能以attribute
(String)
强转实现。Jackson通过现有JsonUtils.findAndAddModules发现知识JSON模块，不在领域引入Jackson，不让common反向依赖knowledge，不新增mapper。格式适配器可按type选择格式输出，属于协议差异；内部正文规则不再集中switch所有节点。

EditorContent保留有界整树遍历，检查深度64、节点50000、文字1048576、资源100、blockId全篇唯一及祖先上下文；节点负责直接子关系、表格跨度覆盖/列宽、局部属性与文本/资源行为。节点不得调用数据库、S3或鉴权。

原型v1..3实现提取为独立LegacyContent规则，DocumentContent不继续嵌入旧节点细节。本次不删除数据、不重写历史、不扩展旧格式；保留现有功能回归作为迁移安全网。

## 约束与风险

不新增第三方依赖。所有字段多行中文Javadoc，枚举code/desc，明确import，不使用var/sout/ResponseEntity。按功能分包，避免一类一个空转服务。JSON未知属性、标量强转、非法类型必须继续拒绝；marks、资源元数据、blockId及null/缺省/空集合必须保留。

## 验证

先增加具体类型与无损往返的功能测试并观察失败，再实现。复用现有完整编辑器fixture、表格/结构/预算/资源/Markdown/投影/交换功能测试。最终执行十一模块verify、专用Testcontainers真实JAR集成和真实Web/Astro/CLI/MV3验收；文档、架构边界同步。只清理自身临时资源。

## 用户追加：节点类型枚举

具体节点的type()
返回EditorNodeType枚举，常量包含稳定code与中文desc。领域判断使用枚举；JSON边界读取字符串code并严格解析，写出code，不输出枚举常量名或Java类名。协议构造接受String，纯对象重建可接受枚举，避免来回转字符串。此次仅覆盖原生节点type，EditorMark与隔离的原型格式保持原协议模型。

# ADR 0011：正文节点的对象模型与协议边界

> 关于保留原型v1–v3的部分已由 [ADR 0012](0012-native-content-only.md) 替代；其余业务与对象设计继续有效。
> 状态：accepted（用户确认先计划后修改）
> 日期：2026-11-07

## 背景

原生正文原先使用一个EditorNode
record、字符串type与属性Map，节点规则散布在EditorSchema和EditorContent。DocumentContent还嵌入原型v1..3校验。节点增多后，多处集中分支需要同步修改，业务调用方也要按字符串读取和强转属性。

## 决定

- EditorNode表达公共行为，BlockNode/InlineNode表达实际结构角色；具体final
  record按text/list/table/layout/media分包。使用接口、组合和不可变值，不引入JPMS或深继承，仅为封闭类型而增加角色层没有实际收益。
- 节点type()返回EditorNodeType，全部常量含稳定code与中文desc。领域比较使用枚举，协议JSON使用getCode()
  ，严格拒绝未知code，不使用ordinal或枚举常量名持久化。
- 每种节点持有自己的类型化属性。FieldValue<T>
  区分属性键缺省与显式null；整数采用Integer/Long，集合不可变。HeadingNode的语义level可取默认1，但不会将缺省字段补入原始协议。
- 节点自持局部属性、直接子结构规则、文本投影与本节点资源声明。TableRow可为空，由TableNode根据其他行的rowspan检查完整覆盖；缺格、零列与无效跨度仍拒绝。
- EditorContent检查全篇blockId唯一、深度、数量、文字、资源总量和分栏祖先约束。领域对象不执行鉴权或存储访问；应用层继续批量校验可信资源归属。
-
原生Tiptap格式由TiptapNodes显式构造/投影、ContentJsonModule适配JSON；模块在统一不可变JsonUtils创建时发现。common不反向依赖knowledge，domain不依赖Jackson，不创建第二套mapper。
- 原型v1..3规则隔离到LegacyContent，不在DocumentContent继续混写。此次不新增旧数据兼容要求、不改存量历史或数据库迁移；HTTP和JSONB形状保持。

## 替代方案与代价

继续使用通用Map加集中switch会保留当前维护问题。把全部规则移到一个策略注册表只能改变派发方式，无法提供类型化属性与对象不变式。深层抽象父类会把节点的结构差异压入共同字段与继承约束，增加理解成本。

具体节点和属性的文件数量增加，但每个文件承载明确语义。Tiptap协议转换仍需要显式type与字段映射，这是格式边界的职责，不承接节点业务规则。EditorMark本次保留既有严格属性模型，不将节点重构扩张为样式体系重建。

## 验证

新功能组验证具体类型、独立节点不变式和有界解码，既有完整编辑器fixture、Markdown/资源/历史/交换回归保留。新鲜评审发现缺省标题发布与全行覆盖合并格两个问题，先用实际JUnit复现失败，再修正节点语义和适配器。最终命令和执行结果见对应对象模型验收记录，不以ADR作为通过证明。

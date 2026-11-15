# 后端复杂内联表达式整理

[编码规范](../../coding-conventions.md#3-排版表达式与控制流)

目标是让参数构建、业务调用与结果映射按顺序阅读，首先修复AgentService.contextDocuments，并检查全部八个后端模块的生产源码。不改变字段、JSON、持久化、权限、幂等或事务语义，不提交或推送。

- [x] 检查工作区和当前规范，协调其他聊天释放文件与Maven，保存各自开始时源码快照。
- [x] 按knowledge、agent基础设施、asset/capture/blog及其余模块分工修复；保留短路、Optional、循环和异步回调作用域。
- [x] 补充开发规范与AGENTS约束，加入纯JDK AST源码守卫及正反例，不引入生产依赖。
- [x] 汇总改动与独立评审，限定格式化并执行完整verify及真实本地回归。
- [x] 整理本轮证据、检查文档与差异；保留所有无关工作。

实际结果见[验证记录](../../verification/2026-11-08-readable-expressions.md)。

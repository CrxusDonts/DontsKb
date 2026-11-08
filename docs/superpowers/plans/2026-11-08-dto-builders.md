# 长参数 DTO 与快照 Builder 整理

用户已明确选择 Builder，并要求保留必填校验与行为；沿用当前工作区，不提交/推送/部署。开始时客户端干净，服务器533项既有修改全部保留；已与另一线程协调，由本轮独占相关DTO构造调用和Maven。

## 范围与约定

- 以6个及以上参数的DTO、公开API值/快照及持久化投影为主要范围；当前盘点39种record，包含TaskView23、CaptureView22及PublicationSnapshot14。
- 保留record组件、构造器、Jackson/MyBatis路径、缺省/null语义、集合复制、敏感toString。现有Lombok1.18.48生成Builder，无新依赖。
- Builder最终调用原canonical构造器；不加Jacksonized/Singular/默认值绕过既有语义。含敏感字段的Builder也须脱敏。
- 普通小值对象、领域聚合、Service依赖注入保持现状；不机械把所有new改成Builder。

## 实施顺序

- [x] 先补记录构造/JSON/校验/防御复制/敏感日志的契约回归；观察因缺少builder而红。
- [x] 为选定record增加Builder，将生产和相关测试中的全参数构造改为命名赋值；已有便捷重载保持合法，其内部仍委托canonical构造。
- [x] 添加长DTO构造调用的架构守卫，允许Builder生成的build、record内的构造委托和框架反序列化。
- [x] 在coding-conventions和AGENTS记录Builder例外、必填校验及适用边界。
- [x] 跑定向/全量Java、真实Agent与业务适配验收、文档链接和差异检查；按实际结果报告，不覆盖其他领域失败。

## 验证结果

已完成。定向81项、服务器完整486项、Web1165项与类型检查、Agent真实基础设施及浏览器验收、通用业务26组、Python28项均通过。未提交/推送/部署；并行修改与未验证边界见[交付报告](../reports/2026-11-08-dto-builders.md)。

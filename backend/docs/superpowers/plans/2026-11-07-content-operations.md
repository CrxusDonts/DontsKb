# Content Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:
> executing-plans; user has delegated design and implementation. No commit, push or deployment.

**Goal:** 原生内容的安全局部编辑、有界读取与CLI公开能力。

**Architecture:** knowledge的纯类型化临时树处理局部变更；协议编译与读取属于application/HTTP，存储参与既有文档事务。SDK/CLI复用生成契约。

**Tech Stack:** Java25、Spring Boot、MyBatis、Jackson3统一JsonUtils、Mockito、Testcontainers、现有TS SDK/CLI。

**Spec:** [设计](../specs/2026-11-07-content-operations-design.md)

## Global Constraints

- 唯一正文schemaVersion4/editor，无旧数据/协议兼容。
- 保留其他工作与进行中枚举改造，不并行执行Maven。
- 多行中文字段注释、枚举code/desc、显式类型、Lombok与功能分包沿用仓库规范。
- 真实测试仅使用专用容器/随机端口，不读取用户.env，不清理已有资源。

## Review Focus

- 定位与移动：重叠选择/自身后代/重复ID必须拒绝。
- 无损修改：跨marks文字替换保留外围格式及未修改字段。
- 幂等和并发：同键并发只产生一个修订；回执故障整事务回滚。
- 有界读取：大块分页、Unicode边界、旧游标与跨归属不泄漏。
- 客户端：preview后修改prepared或切换origin必须拒绝；未知写入结果保留原请求。

## Tasks

- [x]
    1. `domain/content/edit/EditableContent.java`及功能测试：typed树插入、替换、内容、移动、删除、文字；失败不改变原树。先写拒绝/无损场景，再实现并运行。
- [x]
    2. `application/contentedit`及`interfaces/http/contentedit`：计划DTO、编译、摘要、资源预览、事务提交；
       `domain/.../EditReceipt`与`infrastructure/persistence/contentedit`、V20增量迁移，真实回执。不改变DocumentService.save语义。
- [x]
    3. `application/contentread`与HTTP：按设计有界文本/Markdown/outline、精确块与快照游标；验证UTF16边界、limit与跨归属。
- [x]
    4. OpenAPI同步并生成api-client；SDK java-content适配、CLI java-content命令与媒体prepared，按文件范围分工，测试prepared稳定性与origin绑定。
- [x]
    5. Testcontainers实际HTTP/并发/回滚+真实CLI，快速回归、类型检查、文档与差异检查；独立最终复核并修复重要问题。

## Execution ledger

- Ruling: 用户明确授权自主设计与迁移，直接完成设计、实现与验收；不重复请求方法选择或批准。
- Ruling: 保留现有checkout，因已有大量在建代码和前端接入，另开worktree会丢失任务依赖；只改本次功能路径。
- Ruling: 请求摘要+候选摘要的stateless preview替代新增持久计划对象；回执参与事务并长期保存。

- Task 1-4: implementation complete; full quick BUILD SUCCESS observed. Typed kernel10、读取10、用例3组当轮通过。
- Task 5: full shared verify 58组345快测+9组36既有真实IT通过（/tmp/donts-complexity-verify-final.log）；本功能独立冻结JAR
  5组真实IT通过；真实客户端26项通过，包含CLI prepared/replay与媒体。
- Final review: 2个P2（缺省/null内容意外清空、属性操作提前校验临时结构）+README残留；统一修复波完成，并补公开选择数量预算。新增回归已观察到预期RED，不以先前通过结果代替修复后验证。

- Task 5: complete (uncommitted workspace, scoped final re-review clean).
  最终正式verify：353快测+6项ContentOperationsIT全部通过；同最终JAR真实客户端26项通过。SDK126+artifact3、CLI188+process7、API/Web类型及文档/差异检查通过。
- Final fix wave 1: 2个P2、README和公开选择预算全部addressed，独立scoped re-review未发现新增实质问题；未创建提交、未清理工作树。

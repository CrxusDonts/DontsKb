# Module Consolidation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans; inline execution, one independent final review. No
> commit/push/deployment.

**Goal:** 十一子模块收敛为七个，保持公开行为与真实事务不变。

**Architecture:**
Maven按业务能力；全局搜索为app编排，账号偏好归identity，纯错误约定以包边界保留在common；publishing改名blog，exchange并入knowledge.importexport。

**Tech Stack:** 现有Java25/Maven/Spring/MyBatis/ArchUnit/Mockito/Testcontainers，无新依赖。

**Spec:** [设计与全模块审计](../specs/2026-11-07-module-consolidation-design.md)

## Global Constraints

- 保留现有checkout，基线8f3ba7c，起始工作区干净；不改客户端产品代码或业务契约；必要验收脚本时序修复见执行记录。
- 不按DDD层创建Maven工程，不新增空业务工程；纯领域不能依赖框架、JSON或协议DTO。
- 保留所有历史迁移，不操作已有数据库、容器、卷或用户配置。
- 使用现有格式/复杂度/重复字符串门禁；所有字段和新规则用中文注释。

## Review Focus

- app全局搜索只能调用业务公开API，不能因迁到app绕过原边界。
- common合并后领域依旧只能访问纯错误类型，不能导入JsonUtils/ApiResponse。
- 构建、Spring扫描、MyBatisMapper与测试不能依赖退休的四个Jar。
- 偏好HTTP、全局搜索筛选/排序/游标语义及已有SQL保持不变。
- 历史记录保留，活跃文档与本地路径引用必须更新。

## Tasks

- [x]
    1. 在backend-app增加模块拓扑门禁，先观察旧11模块在期望7模块上的RED；同步纯错误/跨业务编排的ArchUnit规则。
- [x]
    2.
    移动core→common.error、settings→identity.preferences、search→app功能包、publishing→blog、exchange→knowledge各层importexport；更新实际引用和POM，删除退休工程的已跟踪文件。
- [x]
    3. 同步AGENTS、README、架构、专题、ADR及有效链接；检查OpenAPI/迁移无差异。
- [x]
    4. clean verify全快速和真实IT；独立复核；必要修复后受影响验证与真实客户端验收。

## Execution ledger

- Ruling: 复用已干净的现有codex分支，用户已授权直接收敛；无须新工作树或再次审批模块数量。
- Ruling: 七模块为本次实际职责审计结果，不作为永久数量目标。
- Pre-flight:
  所有业务直接引用core，合并时必须同步所有import与架构白名单；settings只有app依赖，search已经依赖knowledge/capture且二者不依赖search，迁入app不会产生新Maven环。

- Ruling: 用户进一步确认七模块；blog表达当前博客业务，exchange的状态和事务保留但不足以独立拆工程，合并到knowledge。公开URL、JSON和数据库不随Java命名调整。

- 验证：七模块拓扑RED已观察（旧十一模块，缺blog）；迁移后快速测试、ArchUnit、拓扑GREEN。全量18组70项真实IT、360项快速测试和26项现有客户端验收全部通过。
- 清理：按用户要求，验收后删除本次迁移留下的空目录；其他非空本地产物不动；用户后续明确要求清理旧模块目录时，核实并清理其仅存target。

- 完成：74份文档链接及diff格式检查通过；89迁移Java业务体一致；OpenAPI/SQL无差异；107个空源码目录清理完成，五个旧模块目录中仅存的180个target生成文件已按用户要求清理，旧目录全部移除。
- 交付边界：沿用当前codex分支，所有本次变更保留为未提交；没有推送、合并或部署。

- 后续清理：publishing、exchange、settings、search、platform-core仅存旧target；逐一验证忽略规则、无额外文件与符号链接后移除，七个当前模块及其产物保留。

- 后续授权：用户要求“提交吧”，提交本次后端收敛与清理；不推送、合并或部署。客户端存在整批未提交迁移，保持原样，不在本次后端提交中拆取其未跟踪验收脚本。

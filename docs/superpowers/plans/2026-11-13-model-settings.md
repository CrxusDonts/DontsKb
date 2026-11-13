# 模型服务设置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans，当前会话直接执行，不提交。

**Goal:** 统一设置中安全保存账号模型配置，即时供新任务使用，旧任务保持版本；只保留Responses。

**Architecture:** application/model负责配置用例、版本与端口；infrastructure/persistence/model负责V39、model凭据适配和既有绑定；模型工厂按可信owner/任务版本构建Responses。Web独立设置分类复用统一组件与鉴权。

**Tech Stack:** Java25/Spring MVC/MyBatis/PostgreSQL/Flyway，既有AES-GCM/OkHttp/AgentScope2.0.4；React/严格TS/@dontskb/ui。

**Spec:** ../specs/2026-11-13-model-settings-design.md

## Global Constraints

- 保留现有未提交工作、模型翻译器实现与真实环境文件；不提交推送部署，不改生产开关。
- Key不回显/持久化浏览器/日志/URL；账号隔离，独立部署主密钥，不使用临时默认密钥。
- 只新增V39，专用显式TEST_DATABASE_URL；不重建日常库/重启Docker。
- 旧任务按原版本恢复，新任务最新配置；取消/预算/审批语义不变。

## Review Focus

- 保存响应丢失后同operation精确重放，后续其他设备修改也不改变原回执。
- 更换端点但空Key不得套用服务端默认Key；跨owner版本读取不可用。
- 保存/重启/审批恢复间配置更新不会把旧任务切到新模型/密钥。
- DNS重绑定、私网、重定向、异常日志不得外泄Key；原生错误不含上游正文。
- 页面多设备冲突保留输入，显式重载；密码只存在当前表单内存，成功后清空。

## Task 1: 配置领域与持久化

Files: application/model/{dto,port,ModelSettings}，infrastructure/persistence/model/，V39。
Interfaces: ModelSettings.get(owner)/save(owner,command)、ModelConfigurationStore.current/find/lock/operation/save/record；ModelCredentials加解密端口。
- [x] 写ModelSettingsTest失败：保存/空Key保持、owner、CAS、操作重放/异输入、旧版本不可变、缺主密钥与脱敏；观察红。
- [x] 实现最小用例、真实GCM适配和事务MyBatis仓储；迁移专用PG先缺表红后绿。

## Task 2: Responses-only与任务绑定

Files: AgentModelProperties/Factory、AgentEngine/AgentScopeEngine/AgentService，相关工厂/契约测试。
Interfaces: AgentEngine.model(owner)，工厂binding(owner)、create(lease)读取个人固定版本或当前部署绑定。
- [x] 默认协议/拒绝chat与固定旧版本请求测试先红；修改现有双协议测试为新明确单协议要求。
- [x] 移除Chat Completions分支，个人请求使用受限DNS；新任务owner绑定、旧任务原版本。保留翻译器和预算取消。

## Task 3: HTTP与统一设置

Files: ModelSettingsController/request、openapi.yaml；client generated、settings/model-settings.tsx/api/category、单测。
- [x] Controller/OpenAPI先红；GET/PUT认证元数据契约，正式generate与CLI schema。
- [x] 设置单测先红：字段、空Key保持、保存清空、CAS恢复、无存储/泄漏、来源/缺主密钥提示；最小页面接入统一设置。

## Task 4: 验收与交付

- [x] 专用PG+真实JAR/HTTP+Responses合成提供方+浏览器保存/冲突/新旧版本请求；浅深/窄屏截图，不用假API冒充。
- [x] 相关/全量服务端与Web/CLI检查，限定Spotless/Biome、生成一致、脚本/文档/diffcheck。
- [x] 一次fresh最终评审，Important红绿修复；同步运行/加密主密钥备份说明和验证报告。保护文件/生产flags不变；不提交。

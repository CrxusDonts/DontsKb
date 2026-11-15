# 私有附件预签名直传实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 正常附件由后端签名、客户端直传S3并经后端确认，取消HTTP字节代理上传。

**Architecture:** asset模块持久化上传会话并控制发布，官方S3Presigner负责短时条件写入签名。Web/Java SDK共用原始PUT客户端，后端只处理JSON和确认；内部Agent/导入写入保留现有服务端API。

**Tech Stack:** Java25、Boot4.1.2、MyBatis、PostgreSQL、AWS SDK v2、TypeScript、现有Web/SDK与SeaweedFS。

**Spec:** [设计与协议](../specs/2026-11-08-presigned-asset-upload.md)

## Global Constraints

- 文件6MiB、请求8MiB；存量读取和导出20MiB保持独立。
- 不改已有迁移、不覆盖字节、不传Bearer到S3、不记录签名URL；保留其他聊天的Builder和所有未提交改动。
- 不提交、推送、部署；Maven由主代理串行安排，子任务只运行其获准定向检查。

## Review Focus

- PUT成功但确认响应丢失：同票据恢复，不重复创建元数据或覆写对象。
- 重放/伪造长度/摘要/归属：签名和后端确认共同拒绝，不发布未验证资源。
- 完成与清理并发：事务行锁保证已发布对象不被删除。
- 浏览器受限头/CORS及公开端点：真实浏览器证明字节直达存储且无应用授权头。
- 取消/登出/刷新：稳定票据先持久化，本机文件保留，完成结果只更新对应任务。

## 任务

- [x] 后端会话：新增domain/DTO/仓储、V31、准备/恢复/确认Controller与清理；先写功能测试并观察失败，再实现，保留内部AssetApi。
- [x] 存储：DirectUploadStorage及签名/HEAD适配、显式配置和脱敏；官方SDK签名绑定长度/类型/条件头，定向测试后交主代理真实验证。
- [x] 客户端：api-client统一直传helper、Web及Java SDK/CLI消费者、取消/恢复回归；使用生成schema，不手改类型。
- [x] 组装与真实验收：OpenAPI/生成、现有Java/Python上传辅助、本地CORS、真实PG/S3/浏览器与SDK验收，核对6MiB和不可变性。
- [x] 复核、文档与差异检查；最终复核唯一时间精度问题已修复并定向验收。
- [x] 最终IDEA Sonar重扫：用户解锁后11:06全工程最终1条，新增8条已消除；保留项为`BLOG_PATH_PREFIX = "/blog/"`，不修改、不标记。

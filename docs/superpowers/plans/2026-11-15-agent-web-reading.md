# Agent 网页全文与交互修复实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 原链接一次取得未经本地裁短的正文，过程说明中文，减少重复提取与候选摘要检查。
**Architecture:** 既有Tavily/PG/S3与原生Harness中间件；明确网页材料预算，保持真实审批。
**Tech Stack:** Java25、AgentScope2.0.5、官方Responses、JUnit/现有隔离验收。
**Spec:** [设计](../specs/2026-11-15-agent-web-reading-design.md)

## Global Constraints

保留所有已有未提交修改；当前checkout；不改SDK、不改模型输出、不扩审批权限、不清理现有库/卷，不打印凭据。不提交/推送/部署。固定Tavily端点512KiB原始响应；全任务材料20份/1MiB；普通材料64KiB不变。

## Review Focus

- 多URL中部分失败，不能把缺失正文标为完整。
- 大中文/补充平面字符与尾部内容，不能静默截断。
- S3材料重启读回、owner/租约边界和总预算保持。
- 英文网页不能改变中文过程指令或授权。
- 候选verification不完整仍须native核查后请求审批。

### 1. 全文读取与保存

Files: TavilyRequest/ResponseReader/TavilyTools，KnowledgeMaterials，ResearchPolicy及对应测试。

- [x] 写大正文头尾保留、无query、普通与网页独立预算回归，观察原行为失败。
- [x] Extract仅urls；Search仍摘要；Extract/Crawl保留经控制字符清理的完整正文及明确来源范围。网页材料专用1MiB入口，复用既有上传/读取和总预算。
- [x] 运行Tavily、材料单测与真实隔离持久化验证；覆盖失败来源、控制字符和越界输入。

### 2. 中文沟通与减少回读

Files: prompt资源/枚举、新原生中间件、HarnessFactory、CandidateToolsV2、正式请求测试。

- [x] 写原生Harness出站临时中文SYSTEM及工具结果配对回归，观察缺少规则失败。
- [x] 中间件末置简体中文规则，结算反馈仍最后；明确准备返回summary，缺原生正文时直接native；已取得正文不重复提取。
- [x] 跑正式快照/反馈/传输/候选回归，保持提示预算和审批边界。

### 3. 验证与本地生效

- [x] 全verify、文档/差异检查和独立代码复核。
- [x] 冻结验证JAR启动当前本地开发栈，保留owner/配置/现有数据。
- [x] 同一低推理模型重跑原链接整理及中文过程用例，记录读取正文头尾/字节、阶段耗时、轮数与审批前文档数；未通过则继续修复。
- [x] 写验证报告，明确供应商/动态页面与真实性边界。

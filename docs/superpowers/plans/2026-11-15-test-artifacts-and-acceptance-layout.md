# 测试产物与 Python 验收目录整理

> **For agentic workers:** 使用 superpowers:executing-plans 按下列切片直接实施；当前用户已授权实现和清理，不提交、不推送、不部署。

**Goal:** 测试不再向源码树写 AgentScope 会话文件；Python 验收入口不变，内部场景实现归类集中。

**Architecture:** 直接创建 Harness 的测试使用 JUnit `@TempDir` 并真实验证日志落点，其他测试语义不变。11个内部Agent场景模块迁入`scripts/acceptance/agent/`，入口脚本及performance独立CLI原位保留，机械更新导入和内部测试路径，不增加转发层。

**Tech Stack:** Java 25、JUnit 5、AgentScope官方2.0.5、Python标准库、现有隔离验收入口。

**Spec:** 当前用户要求“测试产物放临时目录，清理掉这个.agentscope，Python验收脚本归类收敛，不弄坏现有功能”。

## Global Constraints

- 保留两仓库全部既有未提交修改、工作树、私有文件和证据；只删除明确点名且核实为测试产物的`agent/.agentscope`。
- 不改生产业务、公开HTTP、迁移、凭据或部署；不改测试断言/mocking行为来掩盖回归。
- 原`test_agent.py`等命令和参数保持；仅内部模块改路径。测试输出仍沿原隔离证据目录。
- Maven串行执行；数据库验收只创建并清理本次隔离资源。

## Review Focus

- 从仓库外按绝对路径执行CLI也能导入归类后的模块。
- 内部mock patch目标与真正被入口使用的模块对象一致，避免重复导入绕开断言。
- 直接Harness保留实际框架行为和日志，只把文件写进独立临时目录。
- 移动只影响模块路径，场景函数、资源归属、取消、凭据和证据逻辑不变。
- 清理前核对Git归属、目录链接和活动句柄；不删除其他`.agentscope`或用户数据。

## 实施与验证

- [x] 在`StructuredToolHarnessTest`先断言真实会话日志写入JUnit临时目录并观察红；设置Harness.workspace后绿。
- [x] 新增从独立cwd执行现有CLI help/导入的入口检查，内部场景按新路径导入；先红，再移动模块和机械改引用为绿。
- [x] 保持所有原业务断言，运行Python全量、Agent全量、现有CLI和真实隔离HTTP/浏览器切片；既有失败分别记录。
- [x] 更新脚本目录导航及测试文档、加入忽略规则，核对并清理点名产物；全量Agent测试后确认不重建源码树产物。
- [x] 检查文档本地链接、两仓库diff卫生并记录实际证据与未验证项。

实际结果及全量失败边界见[验证报告](../../verification/2026-11-15-test-artifacts-and-acceptance-layout.md)。

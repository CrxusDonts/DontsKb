# 通用沙箱执行模板实施计划

> **For agentic workers:** 本轮按 superpowers:executing-plans 在当前已授权工作区实施，不创建实现子 Agent；完成后一次独立评审。保留现有修改，不提交推送部署。

**Goal:** 图表渲染作为通用沙箱中的预置脚本执行，合并环境、SDK会话、传输和回收。
**Architecture:** 公共 E2bRuntime / E2bExecutionSession / E2bFiles，模板只描述服务端预置程序与文件协议。业务适配保留校验、授权与正式回执。
**Tech Stack:** Java25 / AgentScope Java2.0.4 / OkHttp / 现有Python构建工具；不新增依赖。
**Spec:** [确认范围](../specs/2026-11-14-unified-sandbox-runtime-design.md)。

## Global Constraints

当前 codex/agent-e2b-rendering checkout 上原未提交修改全部保留；初始状态/摘要及相关源文件备份见 `.local/e2b-runtime-unification-20261114/`。客户端、公开 OpenAPI、V1–V47 不变。只用本次专用测试资源；不覆盖秘密或删除旧模板，不运行主机浏览器渲染。使用已有真实2.0.4源码核对接口。

## Review Focus

- SDK start 丢响应仍能按原ID/operation回收，禁止二次创建。
- 创建/重连/取消共享绝对期限，模板不得扩大权限。
- 图表模板在可用通用环境下运行，不要求开启任意代码工具或状态主密钥。
- 大文件及中文通过二进制传输，不经过stdout的512KiB截断。
- 图表错误位置、页数/PNG校验、READY/审批和代码回执保持原语义。

### Task 1：公共会话与传输（先红后绿）

Files：新增 agent/infrastructure/sandbox 的 E2bRuntime、E2bExecutionSession、E2bFiles、SandboxExecutionTemplate 及请求/限额值；修改 E2bSessionBridge、E2bRunSession、E2bWorkspaceFiles、E2bControlClient。删除 content/render 下独立Policy/Control/Provider/Session配置链路，E2bArtifactRenderer直接用公共执行模板。

- [x] 新增结构守卫先红：图表组件不能依赖E2B SDK或自行构造原生文件/控制面请求，桥接层不能自行new SDK/HTTP。
- [x] 新增共享会话/文件/模板测试先红：命令期限、中文/大字节、取消后清理、失败不得交付；扩大现有Transport/Control未知结果断言。
- [x] 最小公共实现；迁移既有测试注入接缝，保持业务断言与范围，不留生产兼容构造。
- [x] 定向Maven测试 + 全部agent快速测试通过；记录红绿。

### Task 2：一份模板与配置（先红后绿）

Files：scripts/build_e2b_sandbox.py、scripts/agent_config.py、scripts/tests/test_agent_config.py、scripts/tests/test_agent_artifact_protocol.py、scripts/test_agent.py、application.yaml，以及真实测试的模板配置。

- [x] 配置测试先红：仅统一模板元数据/变量生效，渲染不依赖旧模板配置；构建清单同时包含固定渲染脚本/vendor与Python依赖。
- [x] 合并构建入口，删除独立渲染构建/配置路径，vendor原字节保留。
- [x] Python回归；实际构建新私有模板并用该模板验证通用执行与图表。旧选择备份后再切换，绝不写 .env。

### Task 3：实际验证、文档与一次评审

- [x] 仅格式化本轮Java文件；标准 ./mvnw verify，不排除既有测试。
- [x] 同一环境的真实SDK/图表7项 + 通用代码/HTTP/SSE/恢复/浏览器；图表原生作品场景沿 test_agent.py --scenario artifacts 真实回执验收，所有DB由脚本新建。
- [x] 更新 agent-runtime、rich-content、agent-sandbox、development/testing及索引；记录本次命令、SHA、模板构建、失败与未验证边界，不重写历史报告。
- [x] 本轮差异一次独立评审；重要问题一次红绿修复，不派发重复评审。
- [x] 两仓库初始差异、OpenAPI/迁移/vendor摘要、凭据和 git diff --check 核查，交付不提交。

## 本轮交付

全部三项已完成；实际红绿、构建/37项真实集成/同模板7项真实E2B/两条HTTP与浏览器、一次独立评审与保留边界见[验证报告](../../verification/2026-11-14-unified-sandbox-runtime.md)。客户端字节、原OpenAPI/迁移/vendor保持，未提交推送部署。真实模型/外部MCP及物理设备验收未宣称完成。

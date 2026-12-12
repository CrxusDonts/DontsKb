# 后端开发、验收与运维脚本

[项目首页](../../README.md) · [后端首页](../README.md) · [后端文档](../docs/README.md) · [测试说明](../docs/testing.md)

> 放在 `backend/scripts/` 下的 Python 工具集，用来驱动本地开发环境、隔离全栈验收、E2B 沙箱模板构建、模型上下文窗口刷新以及停写备份恢复。这里的脚本只做工程编排与验证，不承接任何业务 HTTP 接口。

## 脚本目录

| 入口 | 作用 |
| --- | --- |
| `dev.py`、`workspace.py` | 启停本地中间件、初始化账号、启动后端或 Java + Web 联合调试环境 |
| `test_agent.py` | Agent HTTP/SSE、数据库与浏览器全栈验收，通过 `--scenario` 选择场景 |
| `test_agent_sandbox.py` | E2B 沙箱持久化、远端 SDK 与端到端链路验收（真实外部调用需显式开启） |
| `test_client.py` | 客户端联调验收，以及各验收脚本共用的隔离容器与进程生命周期管理 |
| `test_blog.py` | Java 博客资源打包、公开站点与预览页面验收 |
| `test_tavily.py`、`test_rich_content.py` | Tavily 联网搜索、模型配置与 SQL 基线专项验收 |
| `agent_performance_acceptance.py` | 流式负载性能验证（`test_agent.py --scenario performance` 内部也调用它） |
| `acceptance/agent/` | 按场景拆分的 Agent 验收模块与合成协议服务（由 `test_agent.py` 调度，不直接执行） |
| `agent_config.py` | 读取开发及验收的私有配置，并过滤子进程环境变量 |
| `refresh_model_context_windows.py` | 从 `models.dev` 与 OpenRouter 同步内嵌模型上下文窗口目录 `context-windows.json` |
| `build_e2b_sandbox.py`、`e2b-renderer/` | E2B 沙箱模板构建脚本、远端图表渲染程序与固定 vendor 依赖 |
| `ops/maintenance.py` | 停写备份、空目标恢复与数据库/对象存储一致性核查 |
| `check_docs.py`、`smoke_jar.py` | 后端 Markdown 相对链接检查、隔离配置下的可执行 JAR 健康探测 |
| `tests/` | 上述 Python 脚本的 `unittest` 单元测试 |

生产版本的发布与激活脚本单独放在 [deploy/activate.py](../deploy/activate.py)，不与验收工具混放。

## 常用命令

在 `backend/` 目录执行：

```bash
python3 scripts/test_agent.py --client-root .. --scenario conversation
python3 scripts/test_agent.py --client-root .. --scenario service-settings
python3 scripts/test_agent_sandbox.py --client-root ..
python3 scripts/refresh_model_context_windows.py --help
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

每个脚本的详细参数以各自的 `--help` 输出为准。

## 目录约束与边界

- 保持入口克制：新增 Agent 验收场景统一放进 `acceptance/agent/` 并挂到 `test_agent.py` 路由下；只有引入全新的资源生命周期或验证边界时才新增顶层脚本。内部模块统一按 `scripts.acceptance.agent` 导入，入口自行定位仓库根路径，不要求调用方切换目录或设置 `PYTHONPATH`。
- 局部复跑要写清范围：`--skip-jdbc` 与 `--skip-browser` 只适合已验证构建的局部复跑；输出报告时必须说明跳过部分，不能将其当成全链路通过。
- 凭据与临时产物隔离：外部服务密钥只从显式私有配置读取，不会复用日常账号或日常库；验收截图与日志统一落入 Git 忽略的 `.local/`。Java Harness 测试使用 JUnit `@TempDir` 自动清理，生成的 `.agentscope/` 属于临时工作区，不能提交，也不能在测试间共享。

## 相关文档

- [后端测试说明](../docs/testing.md)
- [后端运维说明](../docs/operations.md)
- [Agent 上下文压缩设计](../../docs/designs/agent-context-compaction.md)

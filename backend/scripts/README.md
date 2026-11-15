# 开发、验收与运维脚本

业务后端运行在 Java。这里的 Python 用于开发启动、隔离验收、模板构建及运维，不承接业务接口。公共命令保留在本目录；Agent 场景实现集中在 `acceptance/agent/`，从统一入口调用，不作为独立命令。

| 位置/入口 | 职责 |
|---|---|
| `dev.py`、`workspace.py` | 本地中间件、账号初始化、Java/Web 联调启动 |
| `test_agent.py` | Agent HTTP/SSE/数据库/浏览器验收，使用 `--scenario` 选择场景 |
| `test_agent_sandbox.py` | 沙箱持久化、远端SDK及完整流程验收；真实外部调用须显式开启 |
| `test_client.py` | 客户端联调验收与共享的隔离进程/容器生命周期 |
| `test_blog.py` | Java 博客构建与公开页面验收 |
| `test_tavily.py`、`test_rich_content.py` | Tavily 与内容/模型配置/SQL基线的专用持久化验收 |
| `agent_performance_acceptance.py` | 独立流式负载命令；`test_agent.py --scenario performance`也沿用此入口 |
| `acceptance/agent/` | 回答/正文/历史/模型设置/沙箱等场景函数与合成协议提供方 |
| `agent_config.py` | 开发及显式验收的私有配置读取与子进程环境过滤 |
| `tests/` | 上述Python工具的单元测试 |
| `build_e2b_sandbox.py`、`e2b-renderer/` | E2B模板构建、远端图表程序及固定vendor资源 |
| `ops/maintenance.py` | 停写备份、空目标恢复与存储核实 |
| `check_docs.py`、`smoke_jar.py` | 文档链接检查、显式隔离配置下的JAR健康探测 |

部署版本激活工具另在 [deploy/activate.py](../deploy/activate.py)，不与验收场景混放。

## 常用命令

```sh
python3 scripts/test_agent.py --client-root ../DontsKb --scenario agent
python3 scripts/test_agent.py --client-root ../DontsKb --scenario service-settings
python3 scripts/test_agent_sandbox.py --client-root ../DontsKb
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

完整参数以各入口`--help`为准，原命令和参数保持不变。`--skip-jdbc`/`--skip-browser`用于已验证构建的部分复跑，报告必须明确省略的范围；不可据此宣称全链路通过。外部服务Key仅从显式私有测试输入读取，不自动复用日常账号或数据库。

## 目录约束

新增Agent场景放入`acceptance/agent/`，从`test_agent.py`路由；只有新的独立资源生命周期或验证边界才增加公开命令，不能每个切片再堆一个根脚本。内部导入统一使用`scripts.acceptance.agent`，入口负责定位仓库，不依赖调用者cwd或PYTHONPATH。

验收证据仍写入忽略的`.local/`，不改各入口已有证据格式和资源归属规则。Java直接Harness测试使用JUnit `@TempDir`，结束后自动删除框架会话/事件文件；`.agentscope/`属于生成工作区，不能提交或作为测试共享状态。业务权威数据和框架恢复状态仍沿PostgreSQL，正式材料/作品沿S3。

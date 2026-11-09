# 05-08 后端真实模型兼容修复（DontsKb-server）

**工作树**：`/Users/donts/Desktop/DontsKb-server-agent-auto`，分支 `redesign-agent-auto`（后端仓库）。

严格遵守该仓库的 `AGENTS.md`。只提交到该分支，不合并 main，不推送。前端仓库只读。

## 背景：真实模型验收结果

Claude 用 OpenRouter 的真实模型 `tencent/hy4` 跑了一遍。这是一个推理模型，会先输出思考内容，再输出回答或工具调用。

- 本地配置在 `/Users/donts/Desktop/DontsKb-server/.local/agent-model.env`，含 `BACKEND_AGENT_BASE_URL`、`BACKEND_AGENT_MODEL_NAME`、`BACKEND_AGENT_API_KEY`、`BACKEND_AGENT_API_STYLE`。
- 可以用 `set -a; . 文件; set +a` 载入。**绝不能打印、复制、写入日志或提交密钥**；测试输出里也不能出现密钥。

探测脚本在 `/Users/donts/Desktop/DontsKb-server/.local/agent-model-probe/`。

- **`probe.py`**：直接调用 OpenRouter，两种接口都能正常完成文本、流式输出和强制工具调用；4 个类型判断例子全部判对。
- **`agent_e2e.py`**：通过本地后端跑完整流程。用法是 `DONTSKB_TEST_PASSWORD=... python3 -I agent_e2e.py`，后端地址默认为 `http://127.0.0.1:8080`。结果有两个问题：
  1. **类型判断每次都回退**：Chat 和 Responses 都一样，3 个任务的 `kind_resolved` 事件都是 `fallback=true`，原因是“自动判断失败或返回无效结果”。
     - 但同样的强制工具调用直接发给 OpenRouter 能成功：`strict_probe.py` 测了带 `strict`、`minLength` 的同一 schema，流式与非流式都返回了正确的 `choose_task_kind`。
     - 流式时，工具调用被拆成约 10 个增量分片：第一个分片带 `id` 和 `name`，后续分片 `id` 为空。
     - 当前 `TaskKindResolver` 把所有 `ChatResponse` 里的 `ToolUseBlock` 汇总后，要求数量恰好为 1。这很可能就是原因：分片没有被合并。另一个嫌疑是 `maxTokens(512)` 对推理模型太紧，实测一次判断约消耗 413 个 token。
     - 合成模型只发一个完整分片，所以测试没有暴露这个问题。
  2. **研究与修改任务被标为 `model_output_incomplete`**：模型实际已经给出正确回答，带有 `dontskb-material:` 引用，但任务被标为受阻。
     - 例子：`partialText` 为“这个例子说明：最先得到的报价……[页面](dontskb-material:…)。核实说明：结论仅依据上述已冻结材料……”。
     - Responses 下还出现了 `model_execution_failed`，回答文本以英文 “I'll start by load…” 开头，模型在描述加载技能、进入计划模式。
     - 要查清是哪一道完成检查拒绝了它：研究评分标准、引用校验、计划和材料要求、完成审查的结构化返回、思考内容混入正文，或输出被截断。

## 要做的事

1. **定位根因**：用真实模型复现，在测试代码或临时调试中检查模型返回的分片与各道检查的判定结果，不要提交临时调试代码。每个问题的根因都要写进回复，并附上证据。
2. **修复类型判断**：
   - 正确合并流式工具调用的分片，或者判断这一步改用非流式请求（两者择一，在回复中说明理由）。
   - 为推理模型留出足够的 token 余量；判断请求的上限依据实测确定，并保持计入预算。
   - 补单测，覆盖“工具调用被拆成多个分片”的流式返回，以及思考内容先于工具调用到达的情况。
   - 合成模型（`scripts/test_agent.py`）增加分片发送工具调用的模式，并加入默认验收。
3. **修复研究与修改任务的完成判定**：
   - 不放宽任何安全或写入保护：写入仍经提案确认，引用仍必须指向已冻结的材料。
   - 如果是思考内容混入正文，或模型输出格式与框架预期不符，就在适配层处理。
   - 如果是提示词没有让模型理解协议（比如它在复述“加载技能”），就调整对应 harness 的系统提示词，使真实模型稳定完成。
   - 每处修改都补单测。
4. **用真实模型验收**：
   - 本地 8080 可以重建 JAR 后重启。按 `/Users/donts/Desktop/DontsKb-server/.local/manual-agent-preview/run.py` 启动：先载入 `agent-model.env`，把新 JAR 复制到 `DontsKb-server/backend-app/target/` 再启动；停止旧进程用 `SIGTERM`（`SIGINT` 无效）。
   - 重启前先备份开发库（参照 `.local/backups/` 中已有备份的方式，用 `pg_dump`），不删除任何数据库、卷或附件。
   - `agent_e2e.py` 在 `BACKEND_AGENT_API_STYLE=chat` 与 `responses` 下各跑一次。要求：
     - 判断类型不回退，`fallback=false`；
     - 问答、研究任务完成并有回答；
     - 修改任务生成提案，确认后任务完成。
   - 每种接口连续跑 2 次都通过，偶发失败要查清原因。
   - 可以扩展 `agent_e2e.py`，增加收集类任务：“把这句话存进收集箱：……”应判为 collect，生成收集提案，确认后完成。扩展后的脚本保存在原目录，该目录被 git 忽略。
   - 验收结束时 8080 保持运行，用 `responses` 接口启动。
5. **回归**：
   ```bash
   ./mvnw -pl agent -am test
   ./mvnw -Pintegration verify
   ./mvnw -Pagent-integration verify
   python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign
   python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign --api-style responses
   ```
   以上全部通过。浏览器阶段如因前端临时状态失败，加 `--skip-browser` 重跑并说明。
6. **文档**：更新 `docs/agent-runtime.md`，写明推理模型的 token 余量、流式工具调用的分片合并，以及真实模型验收的方法与结果。也可以写进 `docs/verification/` 下的新记录。

## 交付

中文 Conventional Commits，提交到 `redesign-agent-auto`。回复中列出：

- 每个问题的根因与修复方式；
- 真实模型验收中每次运行的结果表，含任务类型、状态、模型请求数、用时；
- 每条回归命令的实际结果。

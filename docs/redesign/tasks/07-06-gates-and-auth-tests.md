# 07-06 门禁与认证测试修复

**工作树**：`/Users/donts/Desktop/DontsKb-redesign`，分支 `redesign`，开发服务器端口 5174。

背景见 [07-05 回归记录](07-05-docs-builds-regression-report.md)。本任务修完它列出的未解决项，让根聚合检查全部通过，作为合入 main 的前提。

## 要做的事

1. **格式门禁**：`corepack pnpm format:check` 报告 12 个文件有格式差异。
   - 用 `biome format --write` 只格式化这 12 个文件，不批量格式化其他文件。
   - 修复后 `format:check` 通过。
2. **弃用门禁**：`corepack pnpm check:deprecations` 报告约 72 处 `keyCode` 弃用引用，主要是重写后各处判断输入法组合的 `event.keyCode === 229`（main 上只有 1 处）。
   - 在 `apps/web/src` 新增一个共享函数，例如 `ui/ime.ts` 中的 `isImeComposing(event)`，判断条件为 `event.isComposing`，或 `event.key === 'Process'`，或旧的 229 回退。
   - 229 回退只在这一个函数里出现，用一处有注释的 `// biome-ignore` 或按 `scripts/check-typescript-deprecations.mjs` 支持的方式豁免。先读该脚本，确认它支持哪种豁免写法；不支持就只在该函数内通过类型断言读取，不在调用处保留 `keyCode`。
   - 所有调用处改用这个函数，React 合成事件与原生事件都要支持。
   - 行为不变：输入法组合期间 Enter 和 Escape 都不触发动作。
   - 补单测，覆盖 `isComposing`、`Process`、229 三种情况。
   - `navigator.platform` 那 1 处也一起替换，换成仓库已有的平台判断，或者 `navigator.userAgentData` 加回退。
   - 修复后 `check:deprecations` 通过。
3. **Agent E2E 在默认环境的前提**：`tests/e2e/redesign/agent.spec.ts` 的 13 个用例在 Agent 关闭时全部失败。
   - 照 `settings.spec.ts` 的做法加前置判断：Agent 不可用时跳过，并写明原因（“需要 `VITE_AGENT_PREVIEW=true`”）。
   - 两种环境各跑一次：开启时全部执行并通过，关闭时全部跳过。
4. **登录限流**：
   - 背景：后端同一账号每分钟最多登录 10 次，全量 E2E 中多个 spec 各自登录，就会被限流。
   - 修改测试的登录辅助：同一次 Playwright 运行里只登录一次，把会话存为 `storageState`（放在 `test-results` 下，不提交，不进 trace），各 spec 复用；会话失效时才重新登录。
   - 不改后端限流，不加 `retries`。
5. **登录失败诊断泄露密码**：
   - 现象：登录辅助在测试超时后才清空密码框，导致 Playwright 的失败快照（`error-context.md` 等文本）里包含密码值。
   - 改为：每次登录提交后，无论成功失败，立即清空密码输入；如果有页面快照，在快照前清空。
   - 所有认证相关 spec 关闭 trace、video、自动截图（已有设置保持）。
   - 补一个用例：故意让登录失败，然后断言 `test-results` 下没有任何文本文件包含 `DONTSKB_TEST_PASSWORD` 的值。断言时只比较、不打印。
6. **全量回归**（全部通过）：
   ```bash
   corepack pnpm check
   corepack pnpm lint
   corepack pnpm format:check
   corepack pnpm check:deprecations
   corepack pnpm test
   corepack pnpm --filter @dontskb/web exec vitest run
   E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test
   corepack pnpm check:docs
   git diff --check
   ```
   - 全量 E2E 分两种环境跑：先以 `VITE_AGENT_PREVIEW=true` 启动开发服务器跑一次，再在默认环境跑 `tests/e2e/redesign/`。两次都设置 `DONTSKB_TEST_PASSWORD`。
   - 两轮都必须是 0 失败。
   - 根命令 `corepack pnpm verify` 如果包含会创建 Docker 资源的测试，可以运行：本地开发环境允许操作 Docker，但不得删除已有容器、卷或数据库。按实际结果汇报。
7. 把本任务结果追加到 `07-05-docs-builds-regression-report.md`，在“未解决”一节逐项标注已解决。

## 禁止

- 不改 Java 后端；不改 `packages/api-client` 生成文件。
- 本地 8080 可能被另一条后端任务重启。遇到短暂不可用时，等待 `http://127.0.0.1:8080/health/ready` 恢复后重跑，不要自己重启它。
- 测试密码只经环境变量传入，不打印、不写入文件。

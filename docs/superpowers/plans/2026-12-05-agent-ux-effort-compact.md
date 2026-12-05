# Agent 子智能体 UX 重构 + 合并式思考强度、缓存命中率与 `/compact` 实施计划

> **For agentic workers:** 本计划面向并行 Swarm 执行：Wave 1 并行推进 `effort-cache-backend`、`subagent-ux-web`、`subagent-ux-flutter`；Wave 2 待后端 OpenAPI 与 `@dontskb/api-client` 生成物就绪后并行推进 `effort-compact-web`、`effort-compact-flutter`；Wave 3 由只读终审 `ux-effort-final-gate` 执行全栈构建/单测/真浏览器验证；Wave 4 由 `release-shepherd-50` 完成提交、推送及 `0.2.50` 全端发版验收。

**Goal:** 在统一工作区（`.worktrees/agent-ux-effort-compact`）中落地两套经评审通过的 Agent 体验升级：
1. **Batch A — 子智能体行内 UI/UX 重构**（零后端改动，Web + Flutter 100% 对等）
2. **Batch B — 合并式模型与思考强度选择器（方案 A 会话级持久化 + 零配置推断 + Gemini 原生 ThinkingConfig）、真实 Prompt 缓存命中率、`/compact` 斜杠命令与瘦身只读上下文遥测浮层**（Java 后端 + `V30` 增量迁移 + OpenAPI + `@dontskb/api-client` + Web + Flutter macOS/Android）

**Architecture:** 后端以 `ModelReasoningEffortPolicy` 镜像 `ModelContextWindowPolicy` 实现 3-tier 自动推断，借助 `GeminiVisualFormatter.applyOptions` 零第三方补丁解锁 Gemini 2.5/3+/4+ 思考控制，新增 `V30` 增量迁移保存会话级 `reasoning_effort` 与覆盖部分索引聚合真实 `promptCache`。前端将思考强度整合入既有模型选择器（零底栏新增按钮），将子智能体移至回答正文上方并折叠为静默单行/统一 Native 分组面板，将压缩交互收敛至统一 `/` 命令菜单。

**Tech Stack:** Java 25 / Spring Boot 4.1.2 / MyBatis / Flyway / PostgreSQL / OpenAPI 3.1 / TypeScript / React / Tailwind v4 (`kb-*`) / `@dontskb/ui` / Vitest / Playwright / Flutter 3.50.1 (macOS & Android) / Dart.

**Specs:**
- [2026-12-05-subagent-ux-redesign.md](../specs/2026-12-05-subagent-ux-redesign.md)
- [2026-12-05-agent-effort-cache-compact-design.md](../specs/2026-12-05-agent-effort-cache-compact-design.md)

## Global Constraints

- 严格在孤立工作树 `/Users/donts/Desktop/DontsKb/.worktrees/agent-ux-effort-compact`（基于 `origin/main` `cedd9df5`）作业，零触碰主工作树中其他并发工作。
- 零补丁/重打包第三方依赖；数据库仅新增 `V30__agent_conversation_reasoning_effort.sql`，绝不修改 `V1`–`V29`；绝不修改 `backend/blog/frontend/src/styles/blog.css`、`packages/editor/src/browser/rich-blocks.css` 或 `apps/web/src/features/personal-agent/cuelark/theme.css`，零新增 Web `.css` 文件。
- OpenAPI 权威源为 `backend/backend-app/src/main/resources/static/openapi.yaml`，修改后必跑 `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"`，严禁手改生成产物。
- Flutter 全程固定 `/Users/donts/Library/Caches/DontsKb/Flutter/3.50.1/flutter/bin`；浮于 `EditorView`/`WKWebView` 之上的弹出层及滚动列表面板严格零 `BackdropFilter`（`enableBlur: false` / `KbGlassPanel.reading`）；紧凑胶囊严禁使用无固定宽度 `Container(alignment: Alignment.center)`（`#115`）。
- 保留 `WorkspacePane` `keepMounted`/`forceMount` 与 `useDelegatedTaskDetail` / `AgentWorkspaceSubagents` 16 条 LRU 防抢刷（`#93`/`#95`）；保留 Web `#87` Grid/Flex 横向零溢出防线。

## Review Focus

1. **Gemini `ThinkingConfig` 互斥防 400**：Gemini 3+/4+ 只发 `thinkingLevel`、Gemini 2.5 只发 `thinkingBudget`，若上游已传 `thinkingBudget` 不覆写，绝不双发导致 400；与 `cedd9df5` Langfuse 追踪切面无冲突。
2. **模型切换与会话覆盖协调**：切换至不支持当前 `reasoning_effort` 的模型时，必须在同一会话锁事务内清零 `reasoning_effort = NULL` 并下发 `reasoning_effort_changed` 事件（Jackson `NON_NULL` 省略键时客户端按 `payload.reasoningEffort ?? null` 统一重置）。
3. **运行中/部分失败时 `promptCache` 稳定性**：即使存在 `settled = false` 或曾超时未结算尝试，`ConversationContextUsage.promptCache` 仍如实聚合已结算 `input_tokens > 0` 行；无已结算请求返回 `null` 彻底隐藏。
4. **`/compact` 严格拦截与非空草稿保护**：空闲、运行中（禁用 `canSupplement`）、未建会话（`__new__`）、`>500` Unicode 码点与中文 IME 合成态下均绝不把 `/compact` 透传为普通聊天消息；点击遥测浮层 `/compact ›` 时若有非空草稿绝不静默覆盖。
5. **子智能体时序、清洗与单行零溢出**：Web `DelegatedTaskList` 严格位于 `TaskProgress` 与 `Agent 回答`/`复制回答` 之间；截断未闭合 UUID 残片（``（材料 ID：`88131fac-5918-4...``）与 `**粗体**` 彻底清除；`1280px`/`544px`/`393px`/`340px` 四宽零横向滚动且无非法嵌套 `<button>`。

---

## Wave 1（三路零重叠并行）

### Task 1 (`effort-cache-backend`): Java 后端 + `V30` + OpenAPI + `@dontskb/api-client`

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V30__agent_conversation_reasoning_effort.sql`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelReasoningEffortPolicy.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/ConversationPromptCacheUsage.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/dto/UpdateReasoningEffortRequest.java`
- Modify: `ModelProfileView.java`, `ModelProfiles.java`, `ModelProfileMapper.java`
- Modify: `GeminiVisualFormatter.java`, `AgentModelFactory.java`, `SelectedTaskModel.java`, `ContextCompactionMiddleware.java`, `AgentConversationCompactionSummarizer.java`
- Modify: `ConversationView.java`, `ConversationRow.java`, `ConversationMapper.java`, `ConversationForkStatements.java`, `MybatisConversationStore.java`, `ConversationEventKind.java`, `EventPayload.java`, `TaskModelSelections.java`
- Modify: `AgentController.java`, `AgentService.java`, `CreateConversationRequest.java`
- Modify: `ConversationContextUsage.java`, `ConversationContextUsageCalculator.java`, `LiveConversationContextUsage.java`, `TaskBudgetMapper.java`, `ConversationCompactionService.java`
- Modify: `backend/backend-app/src/main/resources/static/openapi.yaml`
- Regenerate: `packages/api-client/**`
- Tests: `ModelReasoningEffortPolicyTest.java`, `GeminiModelTransportTest.java`, `ModelProfilesTest.java`, `ConversationCompactionServiceTest.java`, `ConversationReasoningEffortAndCacheTest.java`

**Verification:**
- `cd backend && ./mvnw -pl agent test`（含 Testcontainers PostgreSQL 集成测试与 `V30` 迁移核验）
- `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"`
- `corepack pnpm --filter @dontskb/api-client check`

### Task 2 (`subagent-ux-web`): Batch A 子智能体行内 UI/UX 重构（Web）

**Files:**
- Modify: `apps/web/src/features/personal-agent/messages/delegated-task-meta.ts`
- Modify: `apps/web/src/features/personal-agent/cuelark/subagent.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/delegated-task-list.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/task-message.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/task-row.tsx`
- Modify: `apps/web/src/features/personal-agent/overview/agent-overview-hub.tsx`
- Modify: `apps/web/src/features/personal-agent/workspace/subagents-tab.tsx`
- Modify: `apps/web/src/features/personal-agent/cuelark/UPSTREAM.md`
- Tests & Fixtures: `delegated-tasks.test.tsx`, `subagent-overflow.test.tsx`, `style-boundaries.test.ts`, `tests/e2e/fixtures/agent-overview-cuelark.tsx`

**Verification:**
- `corepack pnpm --filter @dontskb/web test -- tests/unit/features/personal-agent/messages/delegated-tasks.test.tsx tests/unit/features/personal-agent/messages/subagent-overflow.test.tsx tests/unit/style-boundaries.test.ts`
- `corepack pnpm --filter @dontskb/web check`

### Task 3 (`subagent-ux-flutter`): Batch A 子智能体行内 UI/UX 重构（Flutter）

**Files:**
- Modify: `apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_run_turn.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_overview_summary.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_workspace_subagents.dart`
- Tests: `apps/flutter_client/test/features/agent/agent_subagents_test.dart`

**Verification:**
- `dart format --output=none --set-exit-if-changed lib/features/agent test/features/agent`
- `flutter analyze --no-pub`
- `flutter test --no-pub test/features/agent`

---

## Wave 2（待 Task 1 完成后双端并行）

### Task 4 (`effort-compact-web`): Batch B 合并式模型与思考强度 + 缓存命中率 + `/compact` + 遥测瘦身（Web）

**Files:**
- Create: `apps/web/src/features/personal-agent/composer/effort-options.ts`
- Create: `apps/web/src/features/personal-agent/composer/slash-commands.ts`
- Modify: `cuelark/model-selector.tsx`, `composer/agent-model-control.tsx`, `composer/composer-quick-menu.tsx`, `composer/use-composer-quick-menu-controller.ts`, `composer/agent-composer.tsx`, `composer/composer-toolbar.tsx`
- Modify: `cuelark/context-meter.tsx`, `conversation/conversation-compaction-popover.tsx`, `conversation/agent-conversation.tsx`
- Modify: `personal-agent-api.ts`, `runtime/use-personal-agent.ts`
- Modify: `apps/web/src/features/settings/model-profile-editor.tsx`
- Tests & Fixtures: 新增/更新 composer、context-meter、slash-commands、model-profile-editor 单元测试与 `tests/e2e/fixtures/agent-overview-cuelark.tsx`

**Verification:**
- `corepack pnpm --filter @dontskb/web test`
- `corepack pnpm --filter @dontskb/web check`
- `corepack pnpm --filter @dontskb/web build`

### Task 5 (`effort-compact-flutter`): Batch B 合并式模型与思考强度 + 缓存命中率 + `/compact` + 遥测瘦身与 Bug 根治（Flutter）

**Files:**
- Create: `apps/flutter_client/lib/features/agent/agent_effort_options.dart`
- Create: `apps/flutter_client/lib/features/agent/agent_slash_commands.dart`
- Modify: `agent_composer_model.dart`, `agent_quick_menu.dart`, `agent_composer_quick_results.dart`, `agent_composer_interaction.dart`, `agent_composer_submission.dart`, `agent_composer_card.dart`
- Modify: `agent_context_meter.dart`, `agent_controller.dart`, `agent_protocol.dart`, `agent_screen.dart`, `agent_model_editor.dart`
- Tests: 更新并新增 `agent_context_meter_test.dart`、`agent_composer_*`、`agent_model_editor_test.dart`、`agent_slash_commands_test.dart`

**Verification:**
- `dart format --output=none --set-exit-if-changed lib test`
- `flutter analyze --no-pub`
- `flutter test --no-pub`

---

## Wave 3 & Wave 4（终审与发版）

### Task 6 (`ux-effort-final-gate`): 全栈文档同步、真浏览器 Playwright 验收、macOS & Android 集成验收

- 更新受影响专题文档（`docs/agent-runtime.md` 等）并运行 `corepack pnpm check:docs`。
- 跑完后端 `./mvnw validate` + `./mvnw -pl agent test` + `./mvnw -pl backend-app test-compile`。
- 跑完 `@dontskb/api-client check`、`@dontskb/web check/test/build` 与真实 Chromium Playwright 多视口（`1280×1050`、`393×852`、`340×852`，Dark & Light）截图与 DOM 测量验收。
- 跑完 Flutter 3.50.1 `dart format`、`flutter analyze --no-pub`、全量 `flutter test --no-pub`、构建 `editor-host` + `blog:desktop-preview` + `flutter build macos --debug` + `flutter test integration_test/editor_test.dart -d macos`、Android `./gradlew :app:testDebugUnitTest`。
- 核对 `git diff --check` 与零边界违规。

### Task 7 (`release-shepherd-50`): 提交、合并推 `main`、全端发版 `0.2.50` 与线上验证

- `git fetch origin main --tags`，如 `origin/main` 前进则先安全 rebase 并重验；核验当前 `pubspec.yaml` 版本并推进至下一正式版（预期 `0.2.50+52`）。
- 按模块拆分清晰的中文 Conventional Commits（经 `node scripts/validate-commit-message.mjs` 校验），推送 `HEAD:main` 触发后端与 Cloudflare Web 自动部署。
- 打并推送 `flutter-macos-v0.2.50`，触发签名 Android `build-mobile.yml`（`release_version=0.2.50`, `build_name=0.2.50`, `build_number=52`）。
- 监控全部 GitHub Actions 工作流至 `success`，验证 GitHub Releases、Sparkle `appcast.xml` 及 `https://kb.ddonts.com` `/health/ready`、`/health/liveness` 与部署 SHA。

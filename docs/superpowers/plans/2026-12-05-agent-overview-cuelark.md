# Agent Overview Hub, Stream De-Cluttering & Cuelark Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a 100% cross-platform (Web + Flutter macOS/Android) top-right **「概览」 (Overview)** Native glass hub, consecutive auto-applied `已自动编辑` checkpoint grouping, and Native-adapted Cuelark **`Subagent`** and **`TraceWaterfall`** components with zero backend API changes.

**Architecture:** Two strictly disjoint parallel tracks — **Web (`apps/web/**`)** and **Flutter (`apps/flutter_client/**`)** — sharing identical pure aggregation models (`buildConversationOverview` / `AgentOverviewSummary`), proposal grouping (`groupTaskProposals` / `groupAgentTaskProposals`), and 3-level trace span builders (`buildTaskTraceSpans` / `buildAgentTraceSpans`). Both tracks preserve all existing stability, overflow-containment, platform-view, and cache-isolation invariants (`#87`, `#93`, `#95`, `#96`, `#115`).

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, Radix UI / Cuelark primitives, Vitest, Playwright (Web); Flutter 3.50.1 (`PATH` prepended with `/Users/donts/Library/Caches/DontsKb/Flutter/3.50.1/flutter/bin`), Dart, `shadcn_ui`, Lucide Icons, `flutter_test` (macOS & Android).

**Spec:** [2026-12-05-agent-overview-cuelark-design.md](../specs/2026-12-05-agent-overview-cuelark-design.md)

## Global Constraints

- **Zero backend / OpenAPI changes**: Do NOT touch `backend/**`, `packages/**`, or generated `@dontskb/api-client` files; never fabricate diff `+/-` line counts or `$cost` metrics.
- **Zero new CSS files on Web**: `apps/web/tests/unit/style-boundaries.test.ts` locks the exact `.css` file set and `cuelark/theme.css` selector allowlist; do NOT add CSS files or edit `cuelark/theme.css`.
- **Zero horizontal overflow (`#87`)**: Never use bare `grid` in Web personal-agent components; always pair `grid-cols-1 min-w-0 max-w-full overflow-hidden`, `truncate`, and `[overflow-wrap:anywhere]`.
- **Zero remount / WebView regressions (`#93`, `#95`, `#96`)**: Opening `概览` triggers ZERO network requests; Web `WorkspacePane` keeps `keepWorkspaceMounted` + lazy `forceMount` + `data-[state=inactive]:hidden` and NEVER includes `activeTab` in `workspaceRefreshKey`; Flutter `AgentOverviewHub` uses blur-free `KbGlassPanel.reading` whenever `workspaceOpen || isCompanion`; Flutter `AgentWorkspace` keeps `unanimatedIndices: {outputs.index, files.index}` in `KbAnimatedIndexedStack`.
- **Preserve `#115` (`checkpoint-layout-fix`)**: Keep single-item `Checkpoint` (`sm:flex-nowrap`) and `AgentCheckpoint` (`Center(widthFactor: 1, heightFactor: 1)`) behavior and regression tests passing.
- **Native design tokens (`DESIGN.md`)**: Radii restricted to `8px` / `24px` / `26px` / `28px` / `9999px` (no `12px–16px` `rounded-xl`); max 1 Glow CTA per screen; no nested glass; no `font-mono` or uppercase tracking on Chinese UI labels; honor `prefers-reduced-motion` / `KbMotion.shouldAnimateAmbient` / `KbMotion.isReduced`.
- **Flutter SDK pin**: Prepend `/Users/donts/Library/Caches/DontsKb/Flutter/3.50.1/flutter/bin` to `PATH` for every `dart` / `flutter` command.

## Review Focus

1. **Collapsed Web `CheckpointGroup` must still open `ReviewPanel` immediately**: Clicking `查看变更` from a collapsed group capsule or from top-right `概览` must mount `ReviewPanel` inside `WorkspacePane`'s portal even while detail rows sit inside `inert` `DisclosureBody` (pinned in Task W2).
2. **Historical sandbox tasks before lazy `workspace` load**: When a reloaded conversation has `sandbox.executionStatus !== 'not_run'` but `commands` is empty until `GET /tasks/{id}/workspace` resolves, `概览 → 终端` must remain enabled with `点击查看` rather than showing disabled `未使用` or fake `0 条命令` (pinned in Task W1 & F1).
3. **Subagent timeout classification**: Backend encodes timeouts as `status === 'failed' && errorCode === 'timeout'`, NOT `status === 'timed_out'`; both `概览` and `Subagent` cards must render `Clock` + `超时` in danger tone (pinned in Task W1, W3, F1, F3).
4. **Long-running or empty `TraceWaterfall` edge cases**: Empty `executionItems` + `delegatedTasks` must show `暂无执行轨迹` without `-Infinity`/`NaN`; a task with 600s+ duration or `waiting_confirmation` gap must render aligned gridlines and honest `墙钟 / 主动执行` tooltips without 60fps CPU spin or `pumpAndSettle()` hangs (pinned in Task W4 & F4).
5. **Companion / Split-Pane WebView & narrow 340px / 393px containment**: Opening `概览` over Flutter `EditorView` / `HtmlRuntimePreview` must never apply `BackdropFilter`; Web 340px companion & 393px mobile viewports must keep `scrollWidth <= clientWidth` across `AgentOverviewHub`, `CheckpointGroup`, `Subagent`, and `TraceWaterfall` (pinned in Task W5 & F5).

---

## Track W: Web (`apps/web/**`)

### Task W1: Conversation Overview Aggregator & `AgentOverviewHub`

**Files:**
- Create: `apps/web/src/features/personal-agent/overview/overview-summary.ts`
- Create: `apps/web/src/features/personal-agent/overview/agent-overview-hub.tsx`
- Modify: `apps/web/src/features/personal-agent/workspace/workspace-state.ts` (export helper if needed for deliverable/command counts)
- Test: `apps/web/tests/unit/features/personal-agent/overview/overview-hub.test.tsx`

**Interfaces:**
- Produces `ConversationOverviewSummary`, `OverviewSubagentEntry`, and `buildConversationOverview(params: { tasks: PersonalTask[]; cachedWorkspaceDetails: Record<string, TaskWorkspaceApiData>; approvalMode?: 'default' | 'bypass'; schedulesCount?: number }): ConversationOverviewSummary`.
- Produces `AgentOverviewHub` component accepting `{ summary, workspaceOpen, compact, companion, activeSubagent, onOpenReview, onOpenOutputsOrFiles, onOpenTerminal, onOpenTrace, onOpenSubagent, onOpenSkills, onOpenConnections, onOpenSchedules, onOpenSettings, onCloseWorkspace }`.

- [ ] **Step 1: Write failing unit tests in `overview-hub.test.tsx`**
  - Verify `buildConversationOverview` aggregates across multiple tasks (excluding `removed`/`applied` queued tasks), counts `pendingDocCount`/`autoAppliedDocCount`/`pendingOtherCount`, preserves enabled `终端` (`点击查看`) when `sandbox.executionStatus !== 'not_run'` with unloaded `commands`, classifies `status: 'failed', errorCode: 'timeout'` as timeout, and orders subagents running-first then newest-task-first.
  - Verify `AgentOverviewHub` renders 4 capsule states (`idle-empty`, `idle`, `attention`, `active`), shows 6 subagents + `展开其余 N 个子智能体` button when `> 6`, toggles inline `技能与连接 >` 4-item disclosure without nested popover, renders mobile `Sheet side="bottom"` when `compact`, and fires exact navigation callbacks while closing the popover with zero extra fetches.
- [ ] **Step 2: Run test to verify failure**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/overview/overview-hub.test.tsx`
- [ ] **Step 3: Implement `overview-summary.ts` and `agent-overview-hub.tsx`**
  - Follow Spec §5.2–§5.5 verbatim: `LayoutGrid` + `概览` + dynamic badge + rotating `ChevronDown`; `320px` `PopoverContent` (`kb-glass-chrome rounded-kb-panel`) on desktop and `SheetContent side="bottom"` (`rounded-t-kb-hero-panel`, `36×5px` grabber, `min-h-[54px]` rows) on mobile; strict `min-w-0 max-w-full truncate` containment.
- [ ] **Step 4: Run test to verify pass**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/overview/overview-hub.test.tsx`

### Task W2: Consecutive Auto-Applied `CheckpointGroup`

**Files:**
- Create: `apps/web/src/features/personal-agent/proposals/checkpoint-group.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/task-row.tsx`
- Modify: `apps/web/src/features/personal-agent/proposals/proposal-controller.tsx`
- Test: `apps/web/tests/unit/features/personal-agent/proposals/checkpoint-group.test.tsx`

**Interfaces:**
- Produces `TaskProposalSegment` (`{ kind: 'single'; proposal } | { kind: 'checkpoint-group'; proposals }`) and `groupTaskProposals(proposals: AgentProposal[]): TaskProposalSegment[]`.
- Produces `CheckpointGroup` component rendering 1 single-line summary capsule (`已自动编辑《标题》· N 处修订` or `已自动编辑 K 篇文章 · 共 N 处修订` + time range + `查看变更` + `展开明细`/`收起`) and expandable `24px` `DisclosureBody` panel while keeping every child's `ProposalReviewPortal` mounted outside `inert`.
- Extends `ProposalViewer` with optional `variant?: 'default' | 'checkpoint-group-row'`, `resolvedTitle?: string`, and `isOlderSameDocRevision?: boolean` (`较早修订` subtle label).

- [ ] **Step 1: Write failing unit tests in `checkpoint-group.test.tsx`**
  - Verify `groupTaskProposals` keeps single auto-edit as `'single'`, groups `>= 2` consecutive auto-applied `document_edit` proposals into `'checkpoint-group'`, and splits runs on any `pending` / `document_create` / `conflicted` proposal.
  - Verify 5 consecutive auto-edits render 1 collapsed capsule (`已自动编辑 2 篇文章 · 共 5 处修订`, time range `16:21–16:26`), resolve titles from `snapshot.references` with ZERO eager `getProposalDetail` calls, open `ReviewPanel` inside `externalReviewHost.target` even while collapsed, expand smoothly to 5 rows with independent `查看变更` / `恢复改前` + `较早修订` hint, and auto-expand when `focusTarget.proposalId` matches a grouped proposal.
- [ ] **Step 2: Run test to verify failure**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/proposals/checkpoint-group.test.tsx`
- [ ] **Step 3: Implement `checkpoint-group.tsx` and wire `task-row.tsx` + `proposal-controller.tsx`**
  - Keep `cuelark/checkpoint.tsx` `#115` single-line capsule intact. Ensure `ProposalReviewPortal` remains mounted outside `inert` `DisclosureBody`.
- [ ] **Step 4: Run test to verify pass**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/proposals/checkpoint-group.test.tsx tests/unit/features/personal-agent/approval-mode.test.tsx`

### Task W3: Upstream Cuelark `Subagent` Native Adaptation

**Files:**
- Create: `apps/web/src/features/personal-agent/cuelark/subagent.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/delegated-task-list.tsx`
- Modify: `apps/web/src/features/personal-agent/cuelark/UPSTREAM.md`
- Test: `apps/web/tests/unit/features/personal-agent/messages/subagent-overflow.test.tsx`

**Interfaces:**
- Produces `Subagent` (`SubagentProps`: `name`, `task`, `status: 'running' | 'done' | 'error' | 'cancelled'`, `statusLabel?`, `activity?`, `metrics?`, `actions?`, `selected?`, `onInspect?`, `children?`) adapted from `cuelark/ui/src/registry/cuelark/ui/subagent.tsx` with `24px` `kb-glass-panel rounded-kb-tile`, `TextShimmer`, WAAPI `flash`/`pop` on `running → done`, dual `onInspect` primary click + independent chevron inline dashed rail, and strict `#87` `grid-cols-1 min-w-0 max-w-full overflow-hidden`.

- [ ] **Step 1: Add failing tests to `subagent-overflow.test.tsx`**
  - Verify `Subagent` renders `TextShimmer` while running, `Clock` + `超时` for `status: 'failed', errorCode: 'timeout'`, `onInspect` on card click vs inline rail expand on chevron click, and zero horizontal overflow classes (`grid-cols-1`, `min-w-0`, `max-w-full`, `overflow-hidden`, `truncate`, `[overflow-wrap:anywhere]`).
- [ ] **Step 2: Run test to verify failure**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/messages/subagent-overflow.test.tsx`
- [ ] **Step 3: Implement `cuelark/subagent.tsx`, wire `delegated-task-list.tsx`, and update `cuelark/UPSTREAM.md`**
  - Preserve `data-delegated-card` and existing `单停` / `重试` actions with `stopPropagation`.
- [ ] **Step 4: Run test to verify pass**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/messages/subagent-overflow.test.tsx`

### Task W4: Upstream Cuelark `TraceWaterfall`, `TraceBuilder`, `TraceTab` & 5-Tab Workspace Wiring

**Files:**
- Create: `apps/web/src/features/personal-agent/cuelark/trace-waterfall.tsx`
- Create: `apps/web/src/features/personal-agent/workspace/trace-builder.ts`
- Create: `apps/web/src/features/personal-agent/workspace/trace-tab.tsx`
- Modify: `apps/web/src/features/personal-agent/workspace/workspace-types.ts`
- Modify: `apps/web/src/features/personal-agent/workspace/workspace-pane.tsx`
- Modify: `apps/web/src/features/personal-agent/agent-page.tsx`
- Modify: `apps/web/src/features/personal-agent/agent-panel.tsx`
- Modify: `apps/web/src/features/personal-agent/messages/task-progress.tsx`
- Test: `apps/web/tests/unit/features/personal-agent/workspace/trace-waterfall.test.tsx`
- Test: `apps/web/tests/unit/features/personal-agent/agent-page.test.tsx`
- Test: `apps/web/tests/unit/features/personal-agent/workspace/workspace-pane.test.tsx`

**Interfaces:**
- Produces `TraceSpan`, `TraceSpanMeta`, `TraceWaterfall` (fixing all 6 upstream bugs from Spec §6.3.1: grid-aligned tick lines via `col-start-2`, `collapsedIds` default-open streaming tree, empty-array guard `暂无执行轨迹`, `150ms`/reduced-motion `1000ms` throttled ticker, extended step ruler up to `600s` + no `$cost` + `kb-reading-sheet rounded-kb-panel`, `onSelectSpan` & `onExpandSpan`).
- Produces `buildTaskTraceSpans(params)` mapping Root `agent` → `executionItems` + nested `delegatedTasks` (nested under matching `delegate_tasks` window `[start-2s, end+2s]`) → lazy `delegatedDetails[childId].steps`.
- Extends `WorkspaceTab` to `'outputs' | 'files' | 'subagents' | 'trace' | 'terminal'`.
- Wires `AgentOverviewHub` into `agent-page.tsx` & `agent-panel.tsx`, `TraceTab` as lazy `forceMount` 4th tab in `workspace-pane.tsx` (hiding inactive tab counts `< 560px`), and `查看轨迹瀑布图` in `task-progress.tsx`.

- [ ] **Step 1: Write failing tests in `trace-waterfall.test.tsx` and update `agent-page.test.tsx` / `workspace-pane.test.tsx`**
  - Verify `buildTaskTraceSpans` 3-level nesting, `delegate_tasks` window nesting, empty state (zero `NaN`/`-Infinity`), wall-clock vs `activeMillis` tooltip, zero `$cost` rendering, clicking a subagent span jumps to `subagents`, expanding a subagent triggers lazy `readDelegatedTaskDetail`, switching `outputs ↔ trace ↔ subagents` keeps mounted state with zero remount, and `agent-page.tsx` topbar shows `AgentOverviewHub` instead of single-winner pill.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/workspace/trace-waterfall.test.tsx tests/unit/features/personal-agent/agent-page.test.tsx tests/unit/features/personal-agent/workspace/workspace-pane.test.tsx`
- [ ] **Step 3: Implement `trace-waterfall.tsx`, `trace-builder.ts`, `trace-tab.tsx`, and wire `workspace-types.ts`, `workspace-pane.tsx`, `agent-page.tsx`, `agent-panel.tsx`, `task-progress.tsx`**
- [ ] **Step 4: Run tests to verify pass**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/style-boundaries.test.ts tests/unit/features/personal-agent`

### Task W5: Web Full Verification & Real-Browser Visual Audit

- [ ] **Step 1: Static checks & bundle build**
  - Run: `corepack pnpm --filter @dontskb/web check && corepack pnpm --filter @dontskb/web build:bundle`
- [ ] **Step 2: Full personal-agent + style-boundaries tests & Biome**
  - Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/style-boundaries.test.ts tests/unit/features/personal-agent`
  - Run: `corepack pnpm exec biome check <all modified/added Web files>`
- [ ] **Step 3: Real-browser Playwright verification (Light + Dark 1280px, Mobile 393px, Companion 340px)**
  - Capture screenshots of `AgentOverviewHub` popover (Dark & Light), collapsed & expanded `CheckpointGroup`, `Subagent` cards, and `TraceWaterfall` tab; verify `scrollWidth <= clientWidth` across all 4 viewports; inspect screenshots with `read_file`.

---

## Track F: Flutter macOS & Android (`apps/flutter_client/**`)

### Task F1: `AgentOverviewSummary` & `AgentOverviewHub` (WebView-Safe Desktop Popover + Mobile Sheet)

**Files:**
- Create: `apps/flutter_client/lib/features/agent/agent_overview_summary.dart`
- Create: `apps/flutter_client/lib/features/agent/agent_overview_hub.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_conversation_header.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_screen.dart`
- Test: `apps/flutter_client/test/features/agent/agent_overview_hub_test.dart`

**Interfaces:**
- Produces `AgentOverviewSummary.fromTasks(List<Map<String, dynamic>> tasks, {Map<String, Map<String, dynamic>> cachedWorkspaces, String? approvalMode, int schedulesCount})` mirroring Web `buildConversationOverview` 1:1.
- Produces `AgentOverviewTrigger` & `AgentOverviewHub` using `ShadPopover` (`320px`, `KbGlassPanel.reading` whenever `avoidBackdropBlur: workspaceOpen || isCompanion`, `KbGlassPanel.chrome` otherwise) on desktop (`>= 680px`) and `showKbBottomSheet` (`28px` radius, `36×5px` grabber, `54px` rows) on mobile (`< 680px`), inline `KbAnimatedDisclosure` for `技能与连接 >` (4 entries), and collapsible `子智能体` list (6 default + `展开其余 N 个子智能体`).
- Cleans desktop standalone `AgentConversationHeader` to show ONLY `AgentOverviewTrigger` on the right (removing redundant desktop `Agent 设置` / `新对话` / `_TopbarCanvasTogglePill` clutter), keeps mobile `AgentOverviewTrigger` + slim `…` menu, and adds compact trigger to companion header when `tasks.isNotEmpty`.

- [ ] **Step 1: Write failing tests in `agent_overview_hub_test.dart`**
  - Verify cross-task aggregation, historical sandbox `点击查看`, timeout status (`failed` + `timeout`), 4 capsule states, >6 subagents disclosure, `技能与连接 >` 4-entry inline expand, WebView-safe `avoidBackdropBlur` using `KbGlassPanel.reading` (zero `BackdropFilter`), mobile bottom sheet `>= 44px` touch targets, and jump callbacks.
- [ ] **Step 2: Run test to verify failure**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_overview_hub_test.dart`
- [ ] **Step 3: Implement `agent_overview_summary.dart`, `agent_overview_hub.dart`, and wire `agent_conversation_header.dart` + `agent_screen.dart`**
- [ ] **Step 4: Run test to verify pass**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_overview_hub_test.dart`

### Task F2: Consecutive Auto-Applied `AgentCheckpointGroup`

**Files:**
- Create: `apps/flutter_client/lib/features/agent/agent_checkpoint_group.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_checkpoint.dart` (extract shared shrink-wrapped pill button if needed, preserving `#115` intact)
- Modify: `apps/flutter_client/lib/features/agent/agent_run_turn.dart`
- Test: `apps/flutter_client/test/features/agent/agent_checkpoint_group_test.dart`

**Interfaces:**
- Produces `groupAgentTaskProposals(List<Map<String, dynamic>> proposals)` matching Web `groupTaskProposals` 1:1.
- Produces `AgentCheckpointGroup` rendering 1 single-line capsule (`已自动编辑《标题》· N 处修订` or `已自动编辑 K 篇文章 · 共 N 处修订`, time range, `查看变更`, `展开明细`/`收起`) + `KbAnimatedDisclosure` `24px` detail list with per-row `查看变更` / `恢复改前` + `较早修订` hint + auto-expand on focused proposal or restore error.

- [ ] **Step 1: Write failing tests in `agent_checkpoint_group_test.dart`**
  - Verify single auto-edit stays `AgentCheckpoint`, `>= 2` consecutive auto-edits fold into 1 single-line capsule (same `dy` at 720px, compact button widths `< 120px`), `展开明细` reveals all rows cleanly with independent restore & `较早修订` label, and `pumpAndSettle()` settles cleanly.
- [ ] **Step 2: Run test to verify failure**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_checkpoint_group_test.dart`
- [ ] **Step 3: Implement `agent_checkpoint_group.dart` and wire `agent_run_turn.dart`**
- [ ] **Step 4: Run test to verify pass**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_checkpoint_group_test.dart test/features/agent/agent_approval_mode_test.dart`

### Task F3: Cuelark `Subagent` Native Parity (`KbTextShimmer` + Live Timer + Pop + Inline Rail)

**Files:**
- Modify: `apps/flutter_client/lib/features/agent/agent_ui_kit.dart` (add `KbTextShimmer` guarded by `KbMotion.shouldAnimateAmbient`)
- Modify: `apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart`
- Test: `apps/flutter_client/test/features/agent/agent_subagents_test.dart`

**Interfaces:**
- Produces `KbTextShimmer` (`ShaderMask` shimmer sweep disabled cleanly when `!KbMotion.shouldAnimateAmbient(context)` so `pumpAndSettle()` never hangs).
- Upgrades `_DelegatedTaskCard` to `24px` Native glass tile with Bot badge, role capsule, live `KbTextShimmer` activity + 1s elapsed timer while `running` (paused when ambient animations disabled), completion pop animation on `running → succeeded`, click card → inspect right pane, and independent chevron → `KbAnimatedDisclosure` dashed inline rail.

- [ ] **Step 1: Add failing tests to `agent_subagents_test.dart`**
  - Verify `KbTextShimmer` settles cleanly under `pumpAndSettle()`, timeout (`failed` + `timeout`) renders `Clock` + `超时`, card tap invokes `onInspect`, chevron tap expands inline dashed rail without firing `onInspect`.
- [ ] **Step 2: Run test to verify failure**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_subagents_test.dart`
- [ ] **Step 3: Implement `KbTextShimmer` and upgrade `agent_delegated_tasks.dart`**
- [ ] **Step 4: Run test to verify pass**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_subagents_test.dart`

### Task F4: Native `AgentTraceBuilder`, `AgentTraceWaterfall` & 5-Tab `AgentWorkspace` Wiring

**Files:**
- Create: `apps/flutter_client/lib/features/agent/agent_trace_builder.dart`
- Create: `apps/flutter_client/lib/features/agent/agent_trace_waterfall.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_workspace_selection.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_workspace_pane.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_workspace.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_workspace_header.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_task_execution.dart`
- Test: `apps/flutter_client/test/features/agent/agent_trace_waterfall_test.dart`
- Test: `apps/flutter_client/test/features/agent/agent_workspace_test.dart`

**Interfaces:**
- Produces `AgentTraceSpan`, `buildAgentTraceSpans(...)` (matching Web `buildTaskTraceSpans` 1:1), `AgentTraceWaterfall`, and `AgentWorkspaceTrace` (lazy-fetching `execution-items` & on-demand subagent steps, keeping previous waterfall visible on refresh, pausing ticker when `!widget.active || !KbMotion.shouldAnimateAmbient(context)`).
- Extends `AgentWorkspaceTab` enum to `{ outputs, files, subagents, trace, terminal }` and `AgentWorkspace` `KbAnimatedIndexedStack` to 5 slots while strictly keeping `unanimatedIndices: { AgentWorkspaceTab.outputs.index, AgentWorkspaceTab.files.index }`.
- Updates `agent_workspace_header.dart` to omit inactive tab count suffixes below `560px` width, and adds `查看轨迹瀑布图` in `agent_task_execution.dart`.

- [ ] **Step 1: Write failing tests in `agent_trace_waterfall_test.dart` and update `agent_workspace_test.dart`**
  - Verify 3-level nesting, `delegate_tasks` nesting, empty state `暂无执行轨迹`, zero `$cost`, clicking subagent span switches to `AgentWorkspaceTab.subagents`, expanding subagent lazy-loads steps, 5-Tab `KbAnimatedIndexedStack` preserves state & keeps `outputs`/`files` unanimated, and `pumpAndSettle()` never hangs.
- [ ] **Step 2: Run test to verify failure**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_trace_waterfall_test.dart test/features/agent/agent_workspace_test.dart`
- [ ] **Step 3: Implement `agent_trace_builder.dart`, `agent_trace_waterfall.dart`, and wire workspace/header/execution files**
- [ ] **Step 4: Run test to verify pass**
  - Run (pinned Flutter 3.50.1): `flutter test --no-pub test/features/agent/agent_trace_waterfall_test.dart test/features/agent/agent_workspace_test.dart`

### Task F5: Flutter Full Verification & macOS Integration Test

- [ ] **Step 1: Format, Analyze, Full Unit/Widget Suite**
  - Run (pinned Flutter 3.50.1): `dart format --output=none --set-exit-if-changed lib test && flutter analyze --no-pub && flutter test --no-pub test`
- [ ] **Step 2: macOS Debug Build & Real `WKWebView` Integration Test**
  - Run (pinned Flutter 3.50.1): `flutter build macos --debug --no-pub && flutter test --no-pub integration_test/editor_test.dart -d macos`

---

## Final Gate & Release (`0.2.48`)

- **Combined Read-Only Gate**: `@dontskb/web check && build && test` (full Vitest), `biome check`, Flutter `dart format / analyze / test` + Android `:app:testDebugUnitTest`, `corepack pnpm check:docs`, `git diff --check`.
- **Commit & Release `0.2.48`**: Clean Chinese Conventional Commits (including `#115` `checkpoint-layout-fix` + design spec/plan + Web & Flutter Agent Overview/Cuelark upgrade + `0.2.48+50` bump), push `main`, tag `flutter-macos-v0.2.48`, trigger Android `build-mobile.yml` (`signed=true`, `publish=true`), watch all CI workflows (`Web Cloudflare`, `Flutter macOS`, `Android`) to `success`, and confirm `https://kb.ddonts.com` SHA & readiness!

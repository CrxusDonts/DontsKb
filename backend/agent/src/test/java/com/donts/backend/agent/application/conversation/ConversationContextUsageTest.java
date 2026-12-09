package com.donts.backend.agent.application.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.model.ModelContextWindowPolicy;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.ExecutionUsageView;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.StreamMessageView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ConversationContextUsageTest {
  private static final Instant NOW = Instant.parse("2026-12-04T12:00:00Z");

  @Test
  void estimatesAsciiAndCjkTokensDeterministically() {
    assertThat(ConversationContextUsageCalculator.estimateTokens(null)).isZero();
    assertThat(ConversationContextUsageCalculator.estimateTokens("   ")).isZero();
    assertThat(ConversationContextUsageCalculator.estimateTokens("a".repeat(400))).isEqualTo(100);
    assertThat(ConversationContextUsageCalculator.estimateTokens("中".repeat(150))).isEqualTo(100);
    assertThat(ConversationContextUsageCalculator.estimateTokensFromChars(0)).isZero();
    assertThat(ConversationContextUsageCalculator.estimateTokensFromChars(250)).isEqualTo(100);
  }

  @Test
  void computesExplicitInferredSoftCapAndDefaultWindowMeterSpecs() {
    ConversationSnapshot empty = emptySnapshot();

    // 1. 显式配置 200k 窗口：meterMaxTokens = hardWindow = 200k（不扣除 reservedOutput），windowSource =
    // configured。
    ModelProfileView explicitProfile =
        profile(
            "gemini-2.5-pro", new ModelExecutionOptions(null, 16_384, 180, "explicit", 200_000));
    ConversationContextUsage explicit =
        ConversationContextUsageCalculator.calculate(empty, null, explicitProfile);
    assertThat(explicit.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_CONFIGURED);
    assertThat(explicit.hardWindowTokens()).isEqualTo(200_000);
    assertThat(explicit.reservedOutputTokens()).isEqualTo(16_384);
    assertThat(explicit.meterMaxTokens()).isEqualTo(200_000);
    assertThat(explicit.triggerTokens()).isEqualTo((int) Math.floor((200_000 - 16_384) * 0.80));
    assertThat(explicit.modelName()).isEqualTo("gemini-2.5-pro");

    // 2. 自动推断 Gemini（gemini-4-hydrogen 1,048,576，model_default 预留输出 65,536 -> 触发线为有效输入窗口 80%）。
    ModelProfileView geminiProfile = profile("gemini-4-hydrogen", ModelExecutionOptions.defaults());
    ConversationContextUsage gemini =
        ConversationContextUsageCalculator.calculate(empty, null, geminiProfile);
    assertThat(gemini.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_INFERRED);
    assertThat(gemini.hardWindowTokens()).isEqualTo(1_048_576);
    assertThat(gemini.reservedOutputTokens()).isEqualTo(65_536);
    assertThat(gemini.triggerTokens()).isEqualTo((int) Math.floor((1_048_576 - 65_536) * 0.80));
    assertThat(gemini.meterMaxTokens()).isEqualTo(1_048_576);

    // 3. 自动推断 GPT-5 400k 窗口（model_default 预留输出 65,536）-> meterMaxTokens = 400k，triggerTokens 为 80%。
    ModelProfileView gpt5Profile = profile("gpt-5", ModelExecutionOptions.defaults());
    ConversationContextUsage gpt5 =
        ConversationContextUsageCalculator.calculate(empty, null, gpt5Profile);
    assertThat(gpt5.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_INFERRED);
    assertThat(gpt5.hardWindowTokens()).isEqualTo(400_000);
    assertThat(gpt5.reservedOutputTokens()).isEqualTo(65_536);
    assertThat(gpt5.meterMaxTokens()).isEqualTo(400_000);
    assertThat(gpt5.triggerTokens()).isEqualTo((int) Math.floor((400_000 - 65_536) * 0.80));

    // 4. 自动推断 Claude 4（200k，model_default 预留输出 64,000）：meterMaxTokens = hardWindow =
    // 200k，triggerTokens 为 80%。
    ModelProfileView claudeProfile = profile("claude-sonnet-4", ModelExecutionOptions.defaults());
    ConversationContextUsage claude =
        ConversationContextUsageCalculator.calculate(empty, null, claudeProfile);
    assertThat(claude.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_INFERRED);
    assertThat(claude.hardWindowTokens()).isEqualTo(200_000);
    assertThat(claude.reservedOutputTokens()).isEqualTo(64_000);
    assertThat(claude.meterMaxTokens()).isEqualTo(200_000);
    assertThat(claude.triggerTokens()).isEqualTo((int) Math.floor((200_000 - 64_000) * 0.80));

    // 5. 未选择模型回退默认 500k 窗口，meterMaxTokens = hardWindow = 500k，windowSource = default，modelName =
    // null。
    ConversationContextUsage fallback =
        ConversationContextUsageCalculator.calculate(empty, null, null);
    assertThat(fallback.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_DEFAULT);
    assertThat(fallback.hardWindowTokens()).isEqualTo(500_000);
    assertThat(fallback.meterMaxTokens()).isEqualTo(500_000);
    assertThat(fallback.triggerTokens()).isEqualTo((int) Math.floor((500_000 - 16_384) * 0.80));
    assertThat(fallback.modelName()).isNull();
    assertThat(fallback.canCompact()).isFalse();
    assertThat(fallback.compactDisabledReason())
        .isEqualTo(ConversationContextUsageCalculator.REASON_NO_HISTORY);
  }

  @Test
  void switchesBetweenExactAndEstimatedModesAndIncludesBreakdownComponents() {
    TaskView completed =
        TaskView.builder()
            .id("t-done")
            .goal("整理系统架构")
            .status("completed")
            .answer("确认采用 Java 模块化单体架构。")
            .createdAt(NOW.minusSeconds(120))
            .build();
    MaterialView material =
        MaterialView.builder()
            .id("m-1")
            .title("设计文档.md")
            .revision(1L)
            .sha256("a".repeat(64))
            .characters(5_000)
            .readCharacters(2_500)
            .byteSize(5_000)
            .build();
    WorkRefSummary ref =
        WorkRefSummary.builder()
            .ref(new DocumentRef("doc-1", 3L))
            .title("后端架构文档")
            .versionLabel("v3")
            .status("published")
            .sourceTaskId("t-done")
            .goalRevision(1L)
            .touchedAt(NOW)
            .build();

    // 1. 活动任务在首轮单次模型尝试上报 inputTokens 时进入 exact 模式，currentTask 补齐差额。
    TaskView exactRunning =
        TaskView.builder()
            .id("t-run")
            .goal("继续分析上下文压缩")
            .status("running")
            .materials(List.of(material))
            .executionUsage(
                ExecutionUsageView.builder().modelAttempts(1L).inputTokens(12_000L).build())
            .createdAt(NOW)
            .build();
    ConversationSnapshot exactSnapshot =
        ConversationSnapshot.builder()
            .conversation(conversation())
            .messages(List.of())
            .tasks(List.of(completed, exactRunning))
            .references(List.of(ref))
            .sequence(10L)
            .build();

    ConversationContextUsage exactUsage =
        ConversationContextUsageCalculator.calculate(
            exactSnapshot, null, profile("gpt-5", ModelExecutionOptions.defaults()));
    assertThat(exactUsage.estimationMode())
        .isEqualTo(ConversationContextUsageCalculator.MODE_EXACT);
    assertThat(exactUsage.usedTokens()).isEqualTo(12_000);
    assertThat(exactUsage.breakdown().systemAndTools())
        .isEqualTo(ConversationContextUsageCalculator.SYSTEM_AND_TOOLS_TOKENS);
    assertThat(exactUsage.breakdown().history()).isPositive();
    assertThat(exactUsage.breakdown().workingSet()).isPositive();
    assertThat(exactUsage.breakdown().currentTask())
        .isEqualTo(
            12_000
                - exactUsage.breakdown().systemAndTools()
                - exactUsage.breakdown().compactionSummary()
                - exactUsage.breakdown().history()
                - exactUsage.breakdown().workingSet());
    assertThat(exactUsage.canCompact()).isFalse();
    assertThat(exactUsage.compactDisabledReason())
        .isEqualTo(ConversationContextUsageCalculator.REASON_ACTIVE_TASK);

    // 2. 多轮模型尝试（modelAttempts > 1）退回 estimated 模式，累计
    // goal/currentText/plan/readCharacters/messageHistory。
    TaskView multiAttemptRunning =
        exactRunning.toBuilder()
            .currentText("正在输出分析结论")
            .plan("1. 核对接口\n2. 验证测试")
            .messageHistory(
                new StreamMessagePage(
                    10L, List.of(new StreamMessageView("sm-1", "上一轮工具分析文本")), null))
            .executionUsage(
                ExecutionUsageView.builder().modelAttempts(3L).inputTokens(36_000L).build())
            .build();
    ConversationSnapshot estimatedSnapshot =
        exactSnapshot.toBuilder().tasks(List.of(completed, multiAttemptRunning)).build();
    ConversationContextUsage estimatedUsage =
        ConversationContextUsageCalculator.calculate(
            estimatedSnapshot, null, profile("gpt-5", ModelExecutionOptions.defaults()));
    assertThat(estimatedUsage.estimationMode())
        .isEqualTo(ConversationContextUsageCalculator.MODE_ESTIMATED);
    assertThat(estimatedUsage.breakdown().currentTask()).isGreaterThan(1_000);
    assertThat(estimatedUsage.usedTokens())
        .isEqualTo(
            estimatedUsage.breakdown().systemAndTools()
                + estimatedUsage.breakdown().compactionSummary()
                + estimatedUsage.breakdown().history()
                + estimatedUsage.breakdown().workingSet()
                + estimatedUsage.breakdown().currentTask());
  }

  @Test
  void evaluatesCompactionEligibilityAfterCompactionAndOnForkedConversations() {
    TaskView t1 =
        TaskView.builder()
            .id("t-1")
            .goal("第一轮问题")
            .status("completed")
            .answer("第一轮回答")
            .createdAt(NOW.minusSeconds(100))
            .build();
    TaskView t2 =
        TaskView.builder()
            .id("t-2")
            .goal("压缩后的新问题")
            .status("completed")
            .answer("压缩后的新回答")
            .createdAt(NOW.minusSeconds(20))
            .build();
    ConversationCompactionRecord latest =
        ConversationCompactionRecord.builder()
            .id("cmp-1")
            .conversationId("conv-1")
            .ownerId("owner-1")
            .operationId("op-1")
            .anchorTaskId("t-1")
            .anchorCreatedAt(NOW.minusSeconds(100))
            .compactedTurns(4)
            .sourceChars(10_000)
            .summaryChars(1_000)
            .summaryText("## 交接摘要\n已保留核心上下文。")
            .createdAt(NOW.minusSeconds(60))
            .build();

    // 1. 刚完成压缩且无新增终态任务 -> canCompact=false，给出「距上次压缩后暂无新的已完成对话」，携带 lastCompaction。
    ConversationSnapshot noNewTurns =
        ConversationSnapshot.builder()
            .conversation(conversation())
            .messages(List.of())
            .tasks(List.of(t1))
            .references(List.of())
            .sequence(8L)
            .build();
    ConversationContextUsage afterCompact =
        ConversationContextUsageCalculator.calculate(noNewTurns, latest, null);
    assertThat(afterCompact.canCompact()).isFalse();
    assertThat(afterCompact.compactableTurns()).isZero();
    assertThat(afterCompact.compactDisabledReason())
        .isEqualTo(ConversationContextUsageCalculator.REASON_NO_NEW_TURNS);
    assertThat(afterCompact.breakdown().compactionSummary()).isPositive();
    assertThat(afterCompact.lastCompaction()).isNotNull();
    assertThat(afterCompact.lastCompaction().compactedTurns()).isEqualTo(4);
    assertThat(afterCompact.lastCompaction().savedTokensEstimate()).isEqualTo(3_600);

    // 2. 锚点之后出现新终态任务 t2 -> canCompact=true，compactableTurns=1，reason=null。
    ConversationSnapshot withNewTurn = noNewTurns.toBuilder().tasks(List.of(t1, t2)).build();
    ConversationContextUsage compactable =
        ConversationContextUsageCalculator.calculate(withNewTurn, latest, null);
    assertThat(compactable.canCompact()).isTrue();
    assertThat(compactable.compactDisabledReason()).isNull();
    assertThat(compactable.compactableTurns()).isEqualTo(1);
    assertThat(compactable.historyTurns()).isEqualTo(1);

    // 3. 分支会话继承 compaction_summary + fork_history -> 正确识别继承摘要与可压缩轮次。
    List<ConversationMessageView> forkedMessages =
        List.of(
            ConversationMessageView.builder()
                .id("f-0")
                .role(ConversationMessageRole.SYSTEM.getCode())
                .kind(ConversationMessageKind.COMPACTION_SUMMARY.getCode())
                .content("分支继承的交接摘要内容")
                .build(),
            ConversationMessageView.builder()
                .id("f-1")
                .role(ConversationMessageRole.USER.getCode())
                .kind(ConversationMessageKind.FORK_HISTORY.getCode())
                .content("分支继承提问")
                .build(),
            ConversationMessageView.builder()
                .id("f-2")
                .role(ConversationMessageRole.ASSISTANT.getCode())
                .kind(ConversationMessageKind.FORK_HISTORY.getCode())
                .content("分支继承回答")
                .build());
    ConversationSnapshot forkedSnapshot =
        ConversationSnapshot.builder()
            .conversation(conversation())
            .messages(forkedMessages)
            .tasks(List.of())
            .references(List.of())
            .sequence(1L)
            .build();
    ConversationContextUsage forkedUsage =
        ConversationContextUsageCalculator.calculate(forkedSnapshot, null, null);
    assertThat(forkedUsage.breakdown().compactionSummary()).isPositive();
    assertThat(forkedUsage.historyTurns()).isEqualTo(1);
    assertThat(forkedUsage.compactableTurns()).isEqualTo(1);
    assertThat(forkedUsage.canCompact()).isTrue();
    assertThat(forkedUsage.lastCompaction()).isNull();
  }

  @Test
  void agentServiceSnapshotEnrichesAuthoritativeContextUsage() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    TaskStore tasks = mock(TaskStore.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    TaskMaterialStore taskMaterials = mock(TaskMaterialStore.class);
    KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
    ConversationReferences references = mock(ConversationReferences.class);
    KnowledgeSearchApi search = mock(KnowledgeSearchApi.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission modelSelections = mock(SessionModelAdmission.class);

    when(identity.capture()).thenReturn(new SessionReference("owner-1", "digest-1"));
    TaskView done =
        TaskView.builder()
            .id("t-1")
            .goal("总结方案")
            .status("completed")
            .answer("已完成总结。")
            .createdAt(NOW)
            .build();
    ConversationSnapshot raw =
        ConversationSnapshot.builder()
            .conversation(conversation())
            .messages(List.of())
            .tasks(List.of(done))
            .references(List.of())
            .sequence(4L)
            .build();
    when(conversations.snapshot("owner-1", "conv-1")).thenReturn(raw);
    when(compactions.findLatest("owner-1", "conv-1")).thenReturn(Optional.empty());
    when(modelSelections.effectiveProfile("owner-1", "conv-1"))
        .thenReturn(Optional.of(profile("gemini-2.5-pro", ModelExecutionOptions.defaults())));
    TaskBudgetStore taskBudgetStore = mock(TaskBudgetStore.class);
    ConversationPromptCacheUsage expectedCache =
        ConversationPromptCacheUsage.builder()
            .inputTokens(52_800L)
            .cachedTokens(41_200L)
            .settledRequests(3)
            .latestInputTokens(20_000L)
            .latestCachedTokens(16_800L)
            .build();
    when(taskBudgetStore.promptCacheUsage("owner-1", "conv-1")).thenReturn(expectedCache);
    @SuppressWarnings("unchecked")
    org.springframework.beans.factory.ObjectProvider<TaskBudgetStore> budgetProvider =
        mock(org.springframework.beans.factory.ObjectProvider.class);
    when(budgetProvider.getIfAvailable()).thenReturn(taskBudgetStore);

    AgentService service =
        new AgentService(
            identity,
            conversations,
            tasks,
            streams,
            taskMaterials,
            materials,
            references,
            search,
            compactions,
            modelSelections,
            null,
            budgetProvider);
    ConversationSnapshot enriched = service.snapshot("conv-1");

    assertThat(enriched.contextUsage()).isNotNull();
    assertThat(enriched.contextUsage().modelName()).isEqualTo("gemini-2.5-pro");
    assertThat(enriched.contextUsage().meterMaxTokens()).isEqualTo(1_048_576);
    assertThat(enriched.contextUsage().reservedOutputTokens()).isEqualTo(65_536);
    assertThat(enriched.contextUsage().triggerTokens())
        .isEqualTo((int) Math.floor((1_048_576 - 65_536) * 0.80));
    assertThat(enriched.contextUsage().canCompact()).isTrue();
    assertThat(enriched.contextUsage().compactableTurns()).isEqualTo(1);
    assertThat(enriched.contextUsage().promptCache()).isEqualTo(expectedCache);
  }

  @Test
  void supportsMultiAttemptExactModeReconcilesBreakdownAndFactorsActiveToolItems() {
    TaskView multiAttemptWithLatest =
        TaskView.builder()
            .id("t-multi-exact")
            .goal("多轮工具推理任务")
            .status("running")
            .executionUsage(
                ExecutionUsageView.builder()
                    .modelAttempts(4L)
                    .inputTokens(95_000L)
                    .latestInputTokens(28_000L)
                    .build())
            .createdAt(NOW)
            .build();
    ConversationSnapshot multiExactSnapshot =
        ConversationSnapshot.builder()
            .conversation(conversation())
            .messages(List.of())
            .tasks(List.of(multiAttemptWithLatest))
            .references(List.of())
            .sequence(12L)
            .build();
    ConversationContextUsage multiExact =
        ConversationContextUsageCalculator.calculate(
            multiExactSnapshot, null, profile("gpt-5", ModelExecutionOptions.defaults()));
    assertThat(multiExact.estimationMode())
        .isEqualTo(ConversationContextUsageCalculator.MODE_EXACT);
    assertThat(multiExact.usedTokens()).isEqualTo(28_000);

    // exactInput 小于默认基线（systemAndTools=2800）时必须收敛分项和 == usedTokens == exactInput。
    TaskView smallExactTask =
        multiAttemptWithLatest.toBuilder()
            .executionUsage(
                ExecutionUsageView.builder()
                    .modelAttempts(2L)
                    .inputTokens(3_000L)
                    .latestInputTokens(1_500L)
                    .build())
            .build();
    ConversationContextUsage smallExact =
        ConversationContextUsageCalculator.calculate(
            multiExactSnapshot.toBuilder().tasks(List.of(smallExactTask)).build(),
            null,
            profile("gpt-5", ModelExecutionOptions.defaults()));
    assertThat(smallExact.estimationMode())
        .isEqualTo(ConversationContextUsageCalculator.MODE_EXACT);
    assertThat(smallExact.usedTokens()).isEqualTo(1_500);
    int breakdownSum =
        smallExact.breakdown().systemAndTools()
            + smallExact.breakdown().compactionSummary()
            + smallExact.breakdown().history()
            + smallExact.breakdown().workingSet()
            + smallExact.breakdown().currentTask();
    assertThat(breakdownSum).isEqualTo(1_500);

    // estimated 模式下，活跃任务的工具执行项摘要计入 currentTask 估算，避免工具密集型任务严重低估。
    TaskView runningNoUsage =
        TaskView.builder().id("t-est").goal("执行多步工具").status("running").createdAt(NOW).build();
    ConversationSnapshot estSnapshot =
        multiExactSnapshot.toBuilder().tasks(List.of(runningNoUsage)).build();
    ConversationContextUsage withoutTools =
        ConversationContextUsageCalculator.calculate(estSnapshot, null, null, List.of());
    com.donts.backend.agent.application.execution.dto.ExecutionItem heavyTool =
        com.donts.backend.agent.application.execution.dto.ExecutionItem.builder()
            .id("item-1")
            .taskId("t-est")
            .callId("c-1")
            .kind("tool")
            .name("execute")
            .status("completed")
            .preview("python analyze.py " + "a".repeat(200))
            .outputPreview("结果输出：" + "中".repeat(200))
            .durationMillis(120L)
            .startedAt(NOW)
            .revision(2)
            .build();
    ConversationContextUsage withTools =
        ConversationContextUsageCalculator.calculate(estSnapshot, null, null, List.of(heavyTool));
    assertThat(withTools.estimationMode())
        .isEqualTo(ConversationContextUsageCalculator.MODE_ESTIMATED);
    assertThat(withTools.breakdown().currentTask())
        .isGreaterThan(withoutTools.breakdown().currentTask() + 150);
  }

  @Test
  void excludesSupersededTasksFromHistoryAndActiveTaskUsage() {
    TaskView kept =
        TaskView.builder()
            .id("t-1")
            .goal("保留轮次")
            .status("completed")
            .answer("保留回答")
            .createdAt(NOW.minusSeconds(120))
            .build();
    TaskView supersededDone =
        TaskView.builder()
            .id("t-old-done")
            .goal("被替换的长问题".repeat(100))
            .status("completed")
            .answer("被替换的长回答".repeat(100))
            .supersededByTaskId("t-new")
            .createdAt(NOW.minusSeconds(60))
            .build();
    TaskView supersededWaiting =
        TaskView.builder()
            .id("t-old-wait")
            .goal("被替换的待确认问题")
            .status("waiting_confirmation")
            .supersededByTaskId("t-new")
            .createdAt(NOW.minusSeconds(30))
            .build();

    ConversationSnapshot baseline =
        ConversationSnapshot.builder()
            .conversation(conversation())
            .messages(List.of())
            .tasks(List.of(kept))
            .references(List.of())
            .sequence(5L)
            .build();
    ConversationSnapshot withSuperseded =
        baseline.toBuilder().tasks(List.of(kept, supersededDone, supersededWaiting)).build();

    ConversationContextUsage baseUsage =
        ConversationContextUsageCalculator.calculate(baseline, null, null);
    ConversationContextUsage filteredUsage =
        ConversationContextUsageCalculator.calculate(withSuperseded, null, null);

    assertThat(filteredUsage.usedTokens()).isEqualTo(baseUsage.usedTokens());
    assertThat(filteredUsage.historyTurns()).isEqualTo(1);
    assertThat(filteredUsage.compactableTurns()).isEqualTo(1);
    assertThat(filteredUsage.canCompact()).isTrue();
    assertThat(filteredUsage.breakdown().currentTask()).isZero();
  }

  private static ConversationSnapshot emptySnapshot() {
    return ConversationSnapshot.builder()
        .conversation(conversation())
        .messages(List.of())
        .tasks(List.of())
        .references(List.of())
        .sequence(1L)
        .build();
  }

  private static ConversationView conversation() {
    return ConversationView.builder()
        .id("conv-1")
        .title("上下文测试会话")
        .sequence(1L)
        .createdAt(NOW)
        .updatedAt(NOW)
        .approvalMode("default")
        .attention(List.of())
        .build();
  }

  private static ModelProfileView profile(String modelName, ModelExecutionOptions options) {
    return ModelProfileView.builder()
        .id("profile-1")
        .revision(1L)
        .configurationVersionId("ver-1")
        .name(modelName)
        .providerId("provider-1")
        .modelName(modelName)
        .enabled(true)
        .archived(false)
        .options(options)
        .build();
  }
}

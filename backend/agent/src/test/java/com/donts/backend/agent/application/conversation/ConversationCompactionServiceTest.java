package com.donts.backend.agent.application.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.CompactConversationCommand;
import com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionSummarizer;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.context.AgentConversationCompactionSummarizer;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class ConversationCompactionServiceTest {
  private static final String OWNER = "owner-1";
  private static final String CONV = "00000000-0000-4000-8000-000000000010";
  private static final SessionReference SESSION = new SessionReference(OWNER, "digest-1");

  @Test
  void compactsTerminalHistoryAcrossThreePhasesAndFreezesSubsequentHistoryAfterAnchor() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationWorkingSetStore workingSet = mock(ConversationWorkingSetStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission models = mock(SessionModelAdmission.class);
    ConversationCompactionSummarizer summarizer = mock(ConversationCompactionSummarizer.class);

    Instant t1Time = Instant.parse("2026-12-04T08:00:00Z");
    Instant t2Time = Instant.parse("2026-12-04T08:05:00Z");
    TaskView t1 =
        TaskView.builder()
            .id("task-1")
            .goal("梳理后端架构")
            .status("completed")
            .answer("确认使用 Java 模块化单体。")
            .createdAt(t1Time)
            .build();
    TaskView t2 =
        TaskView.builder()
            .id("task-2")
            .goal("设计压缩表结构")
            .status("completed")
            .answer("新增 V29 迁移脚本与幂等唯一键。")
            .createdAt(t2Time)
            .build();

    when(identity.isActive(SESSION)).thenReturn(true);
    when(compactions.findByOperation(eq(OWNER), eq(CONV), any())).thenReturn(Optional.empty());
    when(compactions.findLatest(OWNER, CONV)).thenReturn(Optional.empty());
    when(workingSet.tasks(OWNER, CONV)).thenReturn(List.of(t1, t2));
    when(conversations.forkHistory(OWNER, CONV)).thenReturn(List.of());
    when(models.admitForSession(SESSION, CONV))
        .thenReturn(new ModelView("m1", "Model", "ver-1", true, "responses"));
    when(models.initialOptions(OWNER, CONV)).thenReturn(ModelExecutionOptions.defaults());
    when(summarizer.summarize(any()))
        .thenReturn(CompletableFuture.completedFuture("## 交接摘要\n已锁定 V29 与 Java 架构决策。"));
    when(compactions.saveWithMessage(any()))
        .thenAnswer(
            inv -> {
              SaveConversationCompactionCommand cmd = inv.getArgument(0);
              return ConversationCompactionView.builder()
                  .id(cmd.id())
                  .conversationId(cmd.conversationId())
                  .messageId(cmd.messageId())
                  .anchorTaskId(cmd.anchorTaskId())
                  .compactedTurns(cmd.compactedTurns())
                  .sourceChars(cmd.sourceChars())
                  .summaryChars(cmd.summaryChars())
                  .instruction(cmd.instruction())
                  .summary(cmd.summaryText())
                  .createdAt(Instant.parse("2026-12-04T08:10:00Z"))
                  .sequence(15L)
                  .build();
            });

    ConversationCompactionService service =
        new ConversationCompactionService(
            identity, conversations, workingSet, compactions, models, summarizer, null, null);

    String opId = UUID.randomUUID().toString();
    ConversationCompactionView result =
        service.compact(SESSION, CONV, new CompactConversationCommand(opId, "保留架构与接口决策")).join();

    assertThat(result.anchorTaskId()).isEqualTo("task-2");
    assertThat(result.compactedTurns()).isEqualTo(2);
    assertThat(result.instruction()).isEqualTo("保留架构与接口决策");
    assertThat(result.summary()).contains("V29");
    assertThat(result.sequence()).isEqualTo(15L);

    ArgumentCaptor<CompactionSummaryRequest> reqCaptor =
        ArgumentCaptor.forClass(CompactionSummaryRequest.class);
    verify(summarizer).summarize(reqCaptor.capture());
    assertThat(reqCaptor.getValue().instruction()).isEqualTo("保留架构与接口决策");
    assertThat(reqCaptor.getValue().sourceTranscript()).contains("梳理后端架构", "设计压缩表结构");

    // 冻结历史时，压缩锚点之前的任务收敛为 compactionSummary，仅锚点后的新任务进入原文窗口。
    ConversationCompactionRecord committed =
        ConversationCompactionRecord.builder()
            .id(result.id())
            .conversationId(CONV)
            .ownerId(OWNER)
            .operationId(opId)
            .anchorTaskId("task-2")
            .anchorCreatedAt(t2Time)
            .summaryText(result.summary())
            .build();
    TaskView t3 =
        TaskView.builder()
            .id("task-3")
            .goal("编写单元测试")
            .status("completed")
            .answer("已完成单测。")
            .createdAt(Instant.parse("2026-12-04T08:20:00Z"))
            .build();
    HistoryWindow window = ConversationHistory.freeze(List.of(), List.of(t1, t2, t3), committed);
    assertThat(window.compactionSummary()).isEqualTo(result.summary());
    assertThat(window.exchanges()).hasSize(1);
    assertThat(window.exchanges().getFirst().question()).isEqualTo("编写单元测试");
  }

  @Test
  void replaysIdenticalOperationIdWithoutCallingModelAndRejectsMismatchedFingerprint() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationWorkingSetStore workingSet = mock(ConversationWorkingSetStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission models = mock(SessionModelAdmission.class);
    ConversationCompactionSummarizer summarizer = mock(ConversationCompactionSummarizer.class);

    String opId = UUID.randomUUID().toString();
    when(identity.isActive(SESSION)).thenReturn(true);
    when(conversations.currentSequence(OWNER, CONV)).thenReturn(22L);
    // 先跑一次拿到真实指纹并不需要，直接通过第一轮保存捕获相同逻辑验证即可。
    when(workingSet.tasks(OWNER, CONV))
        .thenReturn(
            List.of(
                TaskView.builder()
                    .id("t1")
                    .goal("Q")
                    .status("completed")
                    .answer("A")
                    .createdAt(Instant.now())
                    .build()));
    when(conversations.forkHistory(OWNER, CONV)).thenReturn(List.of());
    when(compactions.findLatest(OWNER, CONV)).thenReturn(Optional.empty());
    when(models.admitForSession(SESSION, CONV))
        .thenReturn(new ModelView("m1", "Model", "v1", true, "responses"));
    when(models.initialOptions(OWNER, CONV)).thenReturn(ModelExecutionOptions.defaults());
    when(summarizer.summarize(any())).thenReturn(CompletableFuture.completedFuture("摘要内容"));

    ArgumentCaptor<SaveConversationCompactionCommand> savedCaptor =
        ArgumentCaptor.forClass(SaveConversationCompactionCommand.class);
    when(compactions.findByOperation(OWNER, CONV, opId)).thenReturn(Optional.empty());
    when(compactions.saveWithMessage(savedCaptor.capture()))
        .thenAnswer(
            inv -> {
              SaveConversationCompactionCommand cmd = inv.getArgument(0);
              return ConversationCompactionView.builder()
                  .id(cmd.id())
                  .conversationId(CONV)
                  .messageId(cmd.messageId())
                  .anchorTaskId(cmd.anchorTaskId())
                  .compactedTurns(cmd.compactedTurns())
                  .sourceChars(cmd.sourceChars())
                  .summaryChars(cmd.summaryChars())
                  .instruction(cmd.instruction())
                  .summary(cmd.summaryText())
                  .createdAt(Instant.now())
                  .sequence(22L)
                  .build();
            });

    ConversationCompactionService service =
        new ConversationCompactionService(
            identity, conversations, workingSet, compactions, models, summarizer, null, null);

    ConversationCompactionView first =
        service.compact(SESSION, CONV, new CompactConversationCommand(opId, "重点 A")).join();
    SaveConversationCompactionCommand saved = savedCaptor.getValue();
    ConversationCompactionRecord existing =
        ConversationCompactionRecord.builder()
            .id(saved.id())
            .conversationId(CONV)
            .ownerId(OWNER)
            .operationId(opId)
            .requestHash(saved.requestHash())
            .anchorTaskId(saved.anchorTaskId())
            .anchorCreatedAt(saved.anchorCreatedAt())
            .compactedTurns(saved.compactedTurns())
            .sourceChars(saved.sourceChars())
            .summaryChars(saved.summaryChars())
            .instruction(saved.instruction())
            .summaryText(saved.summaryText())
            .messageId(saved.messageId())
            .createdAt(first.createdAt())
            .build();
    when(compactions.findByOperation(OWNER, CONV, opId)).thenReturn(Optional.of(existing));

    // 同指纹重放：直接返回，不再调用摘要模型。
    ConversationCompactionView replayed =
        service.compact(SESSION, CONV, new CompactConversationCommand(opId, "重点 A")).join();
    assertThat(replayed.id()).isEqualTo(first.id());
    assertThat(replayed.sequence()).isEqualTo(22L);
    verify(summarizer, org.mockito.Mockito.times(1)).summarize(any());

    // 异指纹重放：返回 409 OPERATION_CONFLICT。
    assertThatThrownBy(
            () -> service.compact(SESSION, CONV, new CompactConversationCommand(opId, "重点 B")))
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
  }

  @Test
  void rejectsActiveTasksEmptyHistoryLongInstructionAndConcurrentAdvancement() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationWorkingSetStore workingSet = mock(ConversationWorkingSetStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission models = mock(SessionModelAdmission.class);
    ConversationCompactionSummarizer summarizer = mock(ConversationCompactionSummarizer.class);

    when(identity.isActive(SESSION)).thenReturn(true);
    when(compactions.findByOperation(eq(OWNER), eq(CONV), any())).thenReturn(Optional.empty());
    when(compactions.findLatest(OWNER, CONV)).thenReturn(Optional.empty());
    when(conversations.forkHistory(OWNER, CONV)).thenReturn(List.of());

    ConversationCompactionService service =
        new ConversationCompactionService(
            identity, conversations, workingSet, compactions, models, summarizer, null, null);

    // 1. 超过 500 字符的 instruction 返回 400。
    assertThatThrownBy(
            () ->
                service.compact(
                    SESSION,
                    CONV,
                    new CompactConversationCommand(UUID.randomUUID().toString(), "字".repeat(501))))
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    // 2. 存在运行中任务返回 409。
    when(workingSet.tasks(OWNER, CONV))
        .thenReturn(List.of(TaskView.builder().id("run").goal("进行中").status("running").build()));
    assertThatThrownBy(
            () ->
                service.compact(
                    SESSION,
                    CONV,
                    new CompactConversationCommand(UUID.randomUUID().toString(), null)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));

    // 3. 无新增可压缩历史返回 400。
    when(workingSet.tasks(OWNER, CONV)).thenReturn(List.of());
    assertThatThrownBy(
            () ->
                service.compact(
                    SESSION,
                    CONV,
                    new CompactConversationCommand(UUID.randomUUID().toString(), null)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    // 4. 第二段摘要期间有新终态任务越过 anchorTaskId -> 第三段复验拒绝 409。
    TaskView t1 =
        TaskView.builder()
            .id("t1")
            .goal("第一轮")
            .status("completed")
            .answer("完成 1")
            .createdAt(Instant.parse("2026-12-04T09:00:00Z"))
            .build();
    TaskView t2 =
        TaskView.builder()
            .id("t2")
            .goal("并发完成的新轮")
            .status("completed")
            .answer("完成 2")
            .createdAt(Instant.parse("2026-12-04T09:01:00Z"))
            .build();
    when(workingSet.tasks(OWNER, CONV)).thenReturn(List.of(t1), List.of(t1, t2));
    when(models.admitForSession(SESSION, CONV))
        .thenReturn(new ModelView("m1", "Model", "v1", true, "responses"));
    when(models.initialOptions(OWNER, CONV)).thenReturn(ModelExecutionOptions.defaults());
    when(summarizer.summarize(any())).thenReturn(CompletableFuture.completedFuture("摘要"));

    CompletableFuture<ConversationCompactionView> future =
        service.compact(
            SESSION, CONV, new CompactConversationCommand(UUID.randomUUID().toString(), null));
    assertThatThrownBy(future::join)
        .isInstanceOf(CompletionException.class)
        .hasCauseInstanceOf(BusinessException.class)
        .extracting(Throwable::getCause)
        .satisfies(
            cause ->
                assertThat(((BusinessException) cause).getCode())
                    .isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(compactions, never()).saveWithMessage(any());
  }

  @Test
  void forkedConversationSmoothlyInheritsCompactionSummaryBoundary() {
    List<ConversationMessageView> forkPrefix =
        List.of(
            ConversationMessageView.builder()
                .id("f1")
                .role(ConversationMessageRole.USER.getCode())
                .kind(ConversationMessageKind.FORK_HISTORY.getCode())
                .content("很早的提问")
                .build(),
            ConversationMessageView.builder()
                .id("f2")
                .role(ConversationMessageRole.ASSISTANT.getCode())
                .kind(ConversationMessageKind.FORK_HISTORY.getCode())
                .content("很早的回答")
                .build(),
            ConversationMessageView.builder()
                .id("f3")
                .role(ConversationMessageRole.SYSTEM.getCode())
                .kind(ConversationMessageKind.COMPACTION_SUMMARY.getCode())
                .content("继承的交接摘要：保留核心约束。")
                .build(),
            ConversationMessageView.builder()
                .id("f4")
                .role(ConversationMessageRole.USER.getCode())
                .kind(ConversationMessageKind.FORK_HISTORY.getCode())
                .content("压缩后的提问")
                .build(),
            ConversationMessageView.builder()
                .id("f5")
                .role(ConversationMessageRole.ASSISTANT.getCode())
                .kind(ConversationMessageKind.FORK_HISTORY.getCode())
                .content("压缩后的回答")
                .build());

    HistoryWindow window = ConversationHistory.freeze(forkPrefix, List.of(), null);
    assertThat(window.compactionSummary()).isEqualTo("继承的交接摘要：保留核心约束。");
    assertThat(window.exchanges()).hasSize(1);
    assertThat(window.exchanges().getFirst().question()).isEqualTo("压缩后的提问");
    assertThat(window.exchanges().getFirst().answer()).isEqualTo("压缩后的回答");
  }

  @Test
  void summarizerEnforcesEightThousandCharLimitAndUsesModelGate() {
    AgentModelFactory factory = mock(AgentModelFactory.class);
    Model model = mock(Model.class);
    when(factory.create(eq(OWNER), eq("ver-1"), any())).thenReturn(model);
    when(model.stream(any(), any(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "r1",
                    List.of(TextBlock.builder().text("摘".repeat(9_500)).build()),
                    null,
                    null,
                    "completed")));

    AgentConversationCompactionSummarizer summarizer =
        new AgentConversationCompactionSummarizer(
            factory, new AgentModelGate(), Schedulers.immediate(), AgentTracer.noop());
    String summary =
        summarizer
            .summarize(
                CompactionSummaryRequest.builder()
                    .ownerId(OWNER)
                    .modelVersion("ver-1")
                    .options(ModelExecutionOptions.defaults())
                    .sourceTranscript("历史正文")
                    .instruction("保留重点")
                    .build())
            .join();
    assertThat(summary).hasSize(AgentConversationCompactionSummarizer.MAX_SUMMARY_CHARS);
    verifyNoInteractions(mock(ConversationCompactionStore.class));
  }

  @Test
  void summarizerRaisesOutputCapDowngradesHighAndMediumEffortAndPreservesNullForGemini() {
    AgentModelFactory factory = mock(AgentModelFactory.class);
    OpenAIResponsesChatModel responsesModel = mock(OpenAIResponsesChatModel.class);
    GeminiChatModel geminiModel = mock(GeminiChatModel.class);

    when(responsesModel.stream(any(), any(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "r-resp",
                    List.of(TextBlock.builder().text("## 交接摘要\n保留关键上下文。").build()),
                    null,
                    null,
                    "COMPLETED")));
    when(geminiModel.stream(any(), any(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "r-gem",
                    List.of(TextBlock.builder().text("## 交接摘要\nGemini 小写 stop 终止。").build()),
                    null,
                    null,
                    "stop")));

    ArgumentCaptor<ModelExecutionOptions> optionsCaptor =
        ArgumentCaptor.forClass(ModelExecutionOptions.class);
    when(factory.create(eq(OWNER), eq("ver-resp"), optionsCaptor.capture()))
        .thenReturn(responsesModel);
    when(factory.create(eq(OWNER), eq("ver-gem"), optionsCaptor.capture())).thenReturn(geminiModel);

    AgentConversationCompactionSummarizer summarizer =
        new AgentConversationCompactionSummarizer(
            factory, new AgentModelGate(), Schedulers.immediate(), AgentTracer.noop());

    // 1. OpenAI Responses + high effort + 32k output cap -> 降级为 low 且封顶 16,384。
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-resp")
                .options(new ModelExecutionOptions("high", 32_768, 180, "explicit", 272_000))
                .sourceTranscript("历史正文")
                .build())
        .join();
    // 2. OpenAI Responses + medium effort + 6k output cap -> 降级为 low 且不突破用户 6k 上限。
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-resp")
                .options(new ModelExecutionOptions("medium", 6_000, 120, "explicit", 128_000))
                .sourceTranscript("历史正文")
                .build())
        .join();
    // 3. OpenAI Responses + none effort -> 保持 none 不变。
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-resp")
                .options(new ModelExecutionOptions("none", 16_384, 90, "explicit", 128_000))
                .sourceTranscript("历史正文")
                .build())
        .join();
    // 4. Gemini + null effort -> 保持 null，且接受小写 "stop"。
    String geminiSummary =
        summarizer
            .summarize(
                CompactionSummaryRequest.builder()
                    .ownerId(OWNER)
                    .modelVersion("ver-gem")
                    .options(new ModelExecutionOptions(null, 65_536, 180, "explicit", 1_000_000))
                    .sourceTranscript("历史正文")
                    .build())
            .join();
    assertThat(geminiSummary).contains("Gemini");
    // 5. xhigh / max 降级为 low；gpt-5.4-pro（不支持 low）保底降级为 medium；minimal 原样保留。
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-resp")
                .options(new ModelExecutionOptions("xhigh", 32_768, 180, "explicit", 1_050_000))
                .effectiveSupportedEfforts(List.of("low", "medium", "high", "xhigh"))
                .sourceTranscript("历史正文")
                .build())
        .join();
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-resp")
                .options(new ModelExecutionOptions("max", 32_768, 180, "explicit", 1_050_000))
                .effectiveSupportedEfforts(List.of("low", "medium", "high", "xhigh", "max"))
                .sourceTranscript("历史正文")
                .build())
        .join();
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-resp")
                .options(new ModelExecutionOptions("xhigh", 32_768, 180, "explicit", 1_050_000))
                .effectiveSupportedEfforts(List.of("medium", "high", "xhigh"))
                .sourceTranscript("历史正文")
                .build())
        .join();
    summarizer
        .summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-gem")
                .options(new ModelExecutionOptions("minimal", 16_384, 90, "explicit", 1_048_576))
                .effectiveSupportedEfforts(List.of("minimal", "low", "medium", "high"))
                .sourceTranscript("历史正文")
                .build())
        .join();

    List<ModelExecutionOptions> captured = optionsCaptor.getAllValues();
    assertThat(captured).hasSize(8);
    assertThat(captured.get(0).reasoningEffort()).isEqualTo("low");
    assertThat(captured.get(0).maxOutputTokens())
        .isEqualTo(AgentConversationCompactionSummarizer.MAX_OUTPUT_TOKENS);
    assertThat(captured.get(0).requestTimeoutSeconds())
        .isEqualTo(AgentConversationCompactionSummarizer.MAX_TIMEOUT_SECONDS);
    assertThat(captured.get(1).reasoningEffort()).isEqualTo("low");
    assertThat(captured.get(1).maxOutputTokens()).isEqualTo(6_000);
    assertThat(captured.get(2).reasoningEffort()).isEqualTo("none");
    assertThat(captured.get(2).maxOutputTokens()).isEqualTo(16_384);
    assertThat(captured.get(3).reasoningEffort()).isNull();
    assertThat(captured.get(3).maxOutputTokens())
        .isEqualTo(AgentConversationCompactionSummarizer.MAX_OUTPUT_TOKENS);
    assertThat(captured.get(4).reasoningEffort()).isEqualTo("low");
    assertThat(captured.get(5).reasoningEffort()).isEqualTo("low");
    assertThat(captured.get(6).reasoningEffort()).isEqualTo("medium");
    assertThat(captured.get(7).reasoningEffort()).isEqualTo("minimal");

    // 5. 严格终止模型返回 MAX_TOKENS 时，转换为 DEPENDENCY_UNAVAILABLE。
    when(geminiModel.stream(any(), any(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "r-trunc",
                    List.of(TextBlock.builder().text("半截摘要").build()),
                    null,
                    null,
                    "MAX_TOKENS")));
    CompletableFuture<String> truncated =
        summarizer.summarize(
            CompactionSummaryRequest.builder()
                .ownerId(OWNER)
                .modelVersion("ver-gem")
                .options(ModelExecutionOptions.defaults())
                .sourceTranscript("历史正文")
                .build());
    assertThatThrownBy(truncated::join)
        .isInstanceOf(CompletionException.class)
        .hasCauseInstanceOf(BusinessException.class)
        .extracting(Throwable::getCause)
        .satisfies(
            cause ->
                assertThat(((BusinessException) cause).getCode())
                    .isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThat(AgentConversationCompactionSummarizer.MAX_TIMEOUT_SECONDS).isEqualTo(72);
    assertThat(AgentConversationCompactionSummarizer.GATE_WAIT_TIMEOUT)
        .isEqualTo(java.time.Duration.ofSeconds(15));
  }

  @Test
  void deduplicatesInFlightOperationCommitsOnBlockingExecutorAndSkipsCommitWhenCancelled() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationWorkingSetStore workingSet = mock(ConversationWorkingSetStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission models = mock(SessionModelAdmission.class);
    ConversationCompactionSummarizer summarizer = mock(ConversationCompactionSummarizer.class);

    TaskView t1 =
        TaskView.builder()
            .id("task-1")
            .goal("第一轮目标")
            .status("completed")
            .answer("第一轮结论")
            .createdAt(Instant.parse("2026-12-04T10:00:00Z"))
            .build();
    when(identity.isActive(SESSION)).thenReturn(true);
    when(compactions.findByOperation(eq(OWNER), eq(CONV), any())).thenReturn(Optional.empty());
    when(compactions.findLatest(OWNER, CONV)).thenReturn(Optional.empty());
    when(workingSet.tasks(OWNER, CONV)).thenReturn(List.of(t1));
    when(conversations.forkHistory(OWNER, CONV)).thenReturn(List.of());
    when(models.admitForSession(SESSION, CONV))
        .thenReturn(new ModelView("m1", "Model", "v1", true, "responses"));
    when(models.initialOptions(OWNER, CONV)).thenReturn(ModelExecutionOptions.defaults());
    when(models.effectiveProfile(OWNER, CONV)).thenReturn(Optional.empty());

    java.util.concurrent.atomic.AtomicInteger executorRuns =
        new java.util.concurrent.atomic.AtomicInteger();
    java.util.concurrent.Executor blockingExecutor =
        runnable -> {
          executorRuns.incrementAndGet();
          runnable.run();
        };
    CompletableFuture<String> pendingSummary = new CompletableFuture<>();
    when(summarizer.summarize(any())).thenReturn(pendingSummary);
    ArgumentCaptor<SaveConversationCompactionCommand> saveCaptor =
        ArgumentCaptor.forClass(SaveConversationCompactionCommand.class);
    when(compactions.saveWithMessage(saveCaptor.capture()))
        .thenAnswer(
            inv -> {
              SaveConversationCompactionCommand cmd = inv.getArgument(0);
              return ConversationCompactionView.builder()
                  .id(cmd.id())
                  .conversationId(cmd.conversationId())
                  .messageId(cmd.messageId())
                  .anchorTaskId(cmd.anchorTaskId())
                  .compactedTurns(cmd.compactedTurns())
                  .sourceChars(cmd.sourceChars())
                  .summaryChars(cmd.summaryChars())
                  .instruction(cmd.instruction())
                  .summary(cmd.summaryText())
                  .createdAt(Instant.now())
                  .sequence(30L)
                  .build();
            });

    @SuppressWarnings("unchecked")
    org.springframework.beans.factory.ObjectProvider<java.util.concurrent.Executor>
        executorProvider = mock(org.springframework.beans.factory.ObjectProvider.class);
    when(executorProvider.getIfAvailable()).thenReturn(blockingExecutor);
    ConversationCompactionService service =
        new ConversationCompactionService(
            identity,
            conversations,
            workingSet,
            compactions,
            models,
            summarizer,
            null,
            executorProvider);

    // 1. 同一在途 operationId + 同指纹共享同一个 Future；异指纹立即 409。
    String opId = UUID.randomUUID().toString();
    CompletableFuture<ConversationCompactionView> first =
        service.compact(SESSION, CONV, new CompactConversationCommand(opId, "保留要点"));
    CompletableFuture<ConversationCompactionView> duplicate =
        service.compact(SESSION, CONV, new CompactConversationCommand(opId, "保留要点"));
    assertThat(duplicate).isSameAs(first);
    verify(summarizer, org.mockito.Mockito.times(1)).summarize(any());
    assertThatThrownBy(
            () -> service.compact(SESSION, CONV, new CompactConversationCommand(opId, "不同指令")))
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));

    // 2. 摘要完成后通过注入的 blockingExecutor 落库，且附带压缩后的权威 contextUsage。
    pendingSummary.complete("## 交接摘要\n已保留要点。");
    ConversationCompactionView committed = first.join();
    assertThat(committed.sequence()).isEqualTo(30L);
    assertThat(executorRuns.get()).isEqualTo(1);
    assertThat(saveCaptor.getValue().contextUsage()).isNotNull();
    assertThat(saveCaptor.getValue().contextUsage().canCompact()).isFalse();

    // 3. 客户端超时取消返回 Future 时，级联取消摘要 Future 且跳过第 3 段落库。
    CompletableFuture<String> cancelledSummary = new CompletableFuture<>();
    when(summarizer.summarize(any())).thenReturn(cancelledSummary);
    String opId2 = UUID.randomUUID().toString();
    CompletableFuture<ConversationCompactionView> cancelled =
        service.compact(SESSION, CONV, new CompactConversationCommand(opId2, null));
    assertThat(cancelled.cancel(true)).isTrue();
    assertThat(cancelledSummary.isCancelled()).isTrue();
    verify(compactions, org.mockito.Mockito.times(1)).saveWithMessage(any());
  }
}

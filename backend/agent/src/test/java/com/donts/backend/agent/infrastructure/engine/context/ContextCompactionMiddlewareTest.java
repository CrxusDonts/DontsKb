package com.donts.backend.agent.infrastructure.engine.context;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.ContextWindowOverflowException;
import com.donts.backend.agent.infrastructure.engine.model.ModelWindowSpec;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.genai.errors.ApiException;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.state.AgentState;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class ContextCompactionMiddlewareTest {
  @Test
  void atomicTurnPartitionNeverSplitsToolUseAndToolResultPairs() {
    Msg user1 = Msg.builder().role(MsgRole.USER).textContent("问题 1").build();
    Msg assistantCall =
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .content(
                ToolUseBlock.builder()
                    .id("call-1")
                    .name("search_knowledge")
                    .input(Map.of())
                    .build(),
                ToolUseBlock.builder().id("call-2").name("read_document").input(Map.of()).build())
            .build();
    Msg result1 =
        Msg.builder()
            .role(MsgRole.TOOL)
            .content(
                ToolResultBlock.builder()
                    .id("call-1")
                    .name("search_knowledge")
                    .state(ToolResultState.SUCCESS)
                    .output(TextBlock.builder().text("结果 1").build())
                    .build())
            .build();
    Msg result2 =
        Msg.builder()
            .role(MsgRole.TOOL)
            .content(
                ToolResultBlock.builder()
                    .id("call-2")
                    .name("read_document")
                    .state(ToolResultState.SUCCESS)
                    .output(TextBlock.builder().text("结果 2").build())
                    .build())
            .build();
    Msg assistantReply = Msg.builder().role(MsgRole.ASSISTANT).textContent("总结完毕").build();

    List<List<Msg>> units =
        ContextCompactionMiddleware.partitionAtomicTurns(
            List.of(user1, assistantCall, result1, result2, assistantReply));

    assertThat(units).hasSize(3);
    assertThat(units.get(0)).containsExactly(user1);
    assertThat(units.get(1)).containsExactly(assistantCall, result1, result2);
    assertThat(units.get(2)).containsExactly(assistantReply);
  }

  @Test
  void proactiveCompactionUpdatesAgentStateInPlacePreservesTailAndRecordsCompactionItem() {
    Model summaryModel = mock(Model.class);
    when(summaryModel.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "sum-1",
                    List.of(TextBlock.builder().text("## 交接摘要\n保留 materialId=m1 与已核实结论。").build()),
                    null,
                    null,
                    "completed")));
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    RunLease lease = RunLease.builder().ownerId("owner").taskId("task-1").runId("run-1").build();
    ModelWindowSpec smallWindow =
        new ModelWindowSpec(
            "custom", new ModelExecutionOptions(null, 4_096, 180, "explicit", 8_192));

    ContextCompactionMiddleware middleware =
        new ContextCompactionMiddleware(
            summaryModel,
            history,
            lease,
            () -> smallWindow,
            () -> true,
            Schedulers.immediate(),
            AgentTracer.noop());
    assertThat(middleware.order()).isEqualTo(5000);

    Msg systemPrompt = Msg.builder().role(MsgRole.SYSTEM).textContent("系统提示词").build();
    List<Msg> historyTurns = new ArrayList<>();
    for (int i = 0; i < 4; i++) {
      historyTurns.add(
          Msg.builder()
              .role(MsgRole.USER)
              .textContent("轮次 " + i + " " + "上下文文本内容".repeat(450))
              .build());
      String callId = "call-" + i;
      historyTurns.add(
          Msg.builder()
              .role(MsgRole.ASSISTANT)
              .content(ToolUseBlock.builder().id(callId).name("read_file").input(Map.of()).build())
              .build());
      historyTurns.add(
          Msg.builder()
              .role(MsgRole.TOOL)
              .content(
                  ToolResultBlock.builder()
                      .id(callId)
                      .name("read_file")
                      .state(ToolResultState.SUCCESS)
                      .output(
                          TextBlock.builder().text("观察结果 " + i + " " + "数据内容".repeat(450)).build())
                      .build())
              .build());
    }
    AgentState state = AgentState.builder().sessionId("run-1").userId("owner").build();
    state.contextMutable().addAll(historyTurns);
    RuntimeContext ctx = RuntimeContext.builder().agentState(state).build();

    List<Msg> inputMessages = new ArrayList<>();
    inputMessages.add(systemPrompt);
    inputMessages.addAll(historyTurns);
    ReasoningInput input = new ReasoningInput(inputMessages, List.of(), null);
    AtomicReference<ReasoningInput> forwarded = new AtomicReference<>();

    middleware
        .onReasoning(
            null,
            ctx,
            input,
            nextInput -> {
              forwarded.set(nextInput);
              return Flux.empty();
            })
        .blockLast();

    assertThat(forwarded.get()).isNotNull();
    // 首位 SYSTEM 提示词不进入 AgentState.contextMutable()，但保留在 ReasoningInput 首位。
    assertThat(forwarded.get().messages().getFirst()).isEqualTo(systemPrompt);
    assertThat(state.getContext()).noneMatch(msg -> msg.getRole() == MsgRole.SYSTEM);
    assertThat(state.getContext().getFirst().getTextContent()).contains("保留 materialId=m1");
    // 尾部保留的最后一个原子单元保持 ToolUseBlock + ToolResultBlock 完整配对。
    List<Msg> compacted = state.getContext();
    assertThat(compacted.size()).isLessThan(historyTurns.size());
    Msg lastToolResult = compacted.getLast();
    Msg matchingToolCall = compacted.get(compacted.size() - 2);
    assertThat(matchingToolCall.getContentBlocks(ToolUseBlock.class).getFirst().getId())
        .isEqualTo("call-3");
    assertThat(lastToolResult.getContentBlocks(ToolResultBlock.class).getFirst().getId())
        .isEqualTo("call-3");

    ArgumentCaptor<ExecutionItemDetail> detailCaptor =
        ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history).toolExecution(eq(lease), detailCaptor.capture());
    ExecutionItemDetail recorded = detailCaptor.getValue();
    assertThat(recorded.item().kind()).isEqualTo(ExecutionItemKind.COMPACTION.getCode());
    assertThat(recorded.item().name()).isEqualTo(ContextCompactionMiddleware.ITEM_NAME);
    assertThat(recorded.item().status()).isEqualTo("completed");
    assertThat(recorded.item().displayLabel()).isEqualTo("自动压缩上下文");
    assertThat(recorded.item().category()).isEqualTo("compaction");
    assertThat(recorded.item().batchable()).isFalse();
    assertThat(recorded.item().preview()).contains("阈值触发");
    assertThat(recorded.output()).contains("保留 materialId=m1");
    ArgumentCaptor<GenerateOptions> optionsCaptor = ArgumentCaptor.forClass(GenerateOptions.class);
    verify(summaryModel).stream(anyList(), anyList(), optionsCaptor.capture());
    assertThat(optionsCaptor.getValue().getMaxTokens()).isEqualTo(4_096);
  }

  @Test
  void compactionSummaryRaisesMaxTokensTo8192WhenModelCapAllows() {
    Model summaryModel = mock(Model.class);
    when(summaryModel.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "sum-8k",
                    List.of(TextBlock.builder().text("## 交接摘要\n保留推理结论。").build()),
                    null,
                    null,
                    "completed")));
    ModelWindowSpec reasoningWindow =
        new ModelWindowSpec(
            "gemini-2.5-pro", new ModelExecutionOptions(null, 16_384, 180, "explicit", 1_000_000));
    ContextCompactionMiddleware middleware =
        new ContextCompactionMiddleware(
            summaryModel,
            null,
            RunLease.builder().ownerId("owner").taskId("task-8k").runId("run-8k").build(),
            () -> reasoningWindow,
            () -> true,
            Schedulers.immediate(),
            AgentTracer.noop());

    Msg u1 = Msg.builder().role(MsgRole.USER).textContent("第一轮请求").build();
    Msg u2 = Msg.builder().role(MsgRole.USER).textContent("当前最新请求").build();
    AtomicInteger attempts = new AtomicInteger();
    middleware
        .onReasoning(
            null,
            RuntimeContext.empty(),
            new ReasoningInput(List.of(u1, u2), List.of(), null),
            nextInput ->
                attempts.incrementAndGet() == 1
                    ? Flux.error(new ContextWindowOverflowException("provider_overflow"))
                    : Flux.empty())
        .blockLast();

    ArgumentCaptor<GenerateOptions> optionsCaptor = ArgumentCaptor.forClass(GenerateOptions.class);
    verify(summaryModel).stream(anyList(), anyList(), optionsCaptor.capture());
    assertThat(optionsCaptor.getValue().getMaxTokens())
        .isEqualTo(ContextCompactionMiddleware.COMPACTION_MAX_OUTPUT_TOKENS);
    assertThat(optionsCaptor.getValue().getMaxTokens()).isEqualTo(8_192);
  }

  @Test
  void emergencyCompactionRecoversFromOverflowBeforeVisibleOutputAndRetriesOnce() {
    Model summaryModel = mock(Model.class);
    when(summaryModel.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "sum-em",
                    List.of(TextBlock.builder().text("应急交接摘要：仅保留最新动作。").build()),
                    null,
                    null,
                    "completed")));
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    RunLease lease = RunLease.builder().ownerId("owner").taskId("task-2").runId("run-2").build();
    // 超大窗口避免触发前置主动压缩，验证应急超窗兜底路径。
    ModelWindowSpec hugeWindow =
        new ModelWindowSpec(
            "gemini-2.5-pro", new ModelExecutionOptions(null, 8_192, 180, "explicit", 1_000_000));

    ContextCompactionMiddleware middleware =
        new ContextCompactionMiddleware(
            summaryModel,
            history,
            lease,
            () -> hugeWindow,
            () -> true,
            Schedulers.immediate(),
            AgentTracer.noop());

    Msg u1 = Msg.builder().role(MsgRole.USER).textContent("第一轮请求").build();
    Msg a1 = Msg.builder().role(MsgRole.ASSISTANT).textContent("第一轮回复").build();
    Msg u2 = Msg.builder().role(MsgRole.USER).textContent("当前最新请求").build();
    AgentState state = AgentState.builder().sessionId("run-2").userId("owner").build();
    state.contextMutable().addAll(List.of(u1, a1, u2));
    RuntimeContext ctx = RuntimeContext.builder().agentState(state).build();

    AtomicInteger attempts = new AtomicInteger();
    List<AgentEvent> emitted =
        middleware
            .onReasoning(
                null,
                ctx,
                new ReasoningInput(List.of(u1, a1, u2), List.of(), null),
                nextInput -> {
                  if (attempts.incrementAndGet() == 1) {
                    return Flux.error(new ContextWindowOverflowException("provider_overflow"));
                  }
                  assertThat(nextInput.messages()).hasSize(2);
                  assertThat(nextInput.messages().get(0).getTextContent()).contains("应急交接摘要");
                  assertThat(nextInput.messages().get(1)).isEqualTo(u2);
                  return Flux.just(new TextBlockDeltaEvent("reply-1", "block-1", "重试成功"));
                })
            .collectList()
            .block();

    assertThat(attempts).hasValue(2);
    assertThat(emitted).hasSize(1);
    verify(summaryModel, times(1)).stream(anyList(), anyList(), any());
    ArgumentCaptor<ExecutionItemDetail> detailCaptor =
        ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history).toolExecution(eq(lease), detailCaptor.capture());
    assertThat(detailCaptor.getValue().item().preview()).contains("超窗兜底");
  }

  @Test
  void overflowAfterVisibleOutputOrUncompactableContextMapsToScopeRequired() {
    Model summaryModel = mock(Model.class);
    ModelWindowSpec hugeWindow =
        new ModelWindowSpec(
            "gpt-5", new ModelExecutionOptions(null, 8_192, 180, "explicit", 500_000));
    ContextCompactionMiddleware middleware =
        new ContextCompactionMiddleware(
            summaryModel,
            null,
            RunLease.builder().ownerId("owner").taskId("t").runId("r").build(),
            () -> hugeWindow,
            () -> true,
            Schedulers.immediate(),
            AgentTracer.noop());

    // 1. 已经向客户端输出可见文本后超窗 -> 禁止重试，直接转为 AGENT_SCOPE_REQUIRED。
    Msg u1 = Msg.builder().role(MsgRole.USER).textContent("问题 1").build();
    Msg u2 = Msg.builder().role(MsgRole.USER).textContent("问题 2").build();
    assertThatThrownBy(
            () ->
                middleware
                    .onReasoning(
                        null,
                        RuntimeContext.empty(),
                        new ReasoningInput(List.of(u1, u2), List.of(), null),
                        nextInput ->
                            Flux.concat(
                                Flux.just(new TextBlockDeltaEvent("r1", "b1", "已输出片段")),
                                Flux.error(
                                    new ContextWindowOverflowException("provider_overflow"))))
                    .collectList()
                    .block())
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.AGENT_SCOPE_REQUIRED));
    verify(summaryModel, never()).stream(anyList(), anyList(), any());

    // 2. 仅剩 1 个原子单元无法再压缩 -> 转为 AGENT_SCOPE_REQUIRED。
    assertThatThrownBy(
            () ->
                middleware
                    .onReasoning(
                        null,
                        RuntimeContext.empty(),
                        new ReasoningInput(List.of(u1), List.of(), null),
                        nextInput ->
                            Flux.error(new ContextWindowOverflowException("provider_overflow")))
                    .collectList()
                    .block())
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.AGENT_SCOPE_REQUIRED));
  }

  @Test
  void
      selectedTaskModelForCompactionUsesIndependentDelegatedAccountingAndOverflowRecoveryEmitsInternalException() {
    TaskModelSelections selections = mock(TaskModelSelections.class);
    AgentModelFactory factory = mock(AgentModelFactory.class);
    RunLease lease = RunLease.builder().ownerId("owner").taskId("task-3").runId("run-3").build();
    ModelRequestBinding binding =
        ModelRequestBinding.builder()
            .requestId("req-compaction")
            .ownerId("owner")
            .taskId("task-3")
            .runId("run-3")
            .model(new ModelView("m1", "Gemini", "v1", true, "gemini"))
            .options(new ModelExecutionOptions(null, 8_192, 180))
            .remaining(new ExecutionBudgetRemaining(600_000, 100))
            .dispatchAllowed(true)
            .build();
    when(selections.beginDelegatedRequest(eq(lease), anyString())).thenReturn(binding);
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);

    Model raw = mock(Model.class);
    when(raw.getModelName()).thenReturn("gemini-2.5-pro");
    when(raw.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(
                    "c1", List.of(TextBlock.builder().text("ok").build()), null, null, "STOP")));
    when(factory.createBound(eq(binding), any())).thenReturn(raw);

    SelectedTaskModel parent = new SelectedTaskModel(selections, factory, lease);
    parent.setModelGate(new AgentModelGate());
    parent.enableOverflowRecovery();

    SelectedTaskModel compaction = parent.forCompaction();
    List<ChatResponse> reply =
        compaction.stream(
                List.of(Msg.builder().role(MsgRole.USER).textContent("summarize").build()),
                List.of(),
                GenerateOptions.builder().maxTokens(4096).build())
            .collectList()
            .block();
    assertThat(reply).hasSize(1);
    verify(selections).beginDelegatedRequest(eq(lease), anyString());
    verify(selections, never()).endRequest(any(), anyString());

    // 启用超窗恢复的主模型遇到 Gemini 400 INVALID_ARGUMENT token 超限时应抛出 ContextWindowOverflowException。
    when(raw.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.error(
                new ApiException(
                    400,
                    "INVALID_ARGUMENT",
                    "The input token count exceeds the maximum number of tokens allowed")));
    assertThatThrownBy(
            () ->
                parent.stream(
                        List.of(Msg.builder().role(MsgRole.USER).textContent("hi").build()),
                        List.of(),
                        null)
                    .collectList()
                    .block())
        .isInstanceOf(ContextWindowOverflowException.class);
  }

  @Test
  void compactionRunsOnDedicatedSchedulerDowngradesHighEffortAndRejectsTruncatedSummary() {
    assertThat(ContextCompactionMiddleware.compactionReasoningEffort("high")).isEqualTo("low");
    assertThat(ContextCompactionMiddleware.compactionReasoningEffort("medium")).isEqualTo("low");
    assertThat(ContextCompactionMiddleware.compactionReasoningEffort("low")).isEqualTo("low");
    assertThat(ContextCompactionMiddleware.compactionReasoningEffort("none")).isEqualTo("none");
    assertThat(ContextCompactionMiddleware.compactionReasoningEffort(null)).isNull();

    // 1. 验证压缩模型调用运行在独立 compactionScheduler 线程上，且自动将 high 降级为 low。
    AtomicReference<String> summaryThread = new AtomicReference<>();
    Model summaryModel = mock(Model.class);
    when(summaryModel.stream(anyList(), anyList(), any()))
        .thenAnswer(
            inv -> {
              summaryThread.set(Thread.currentThread().getName());
              return Flux.just(
                  new ChatResponse(
                      "sum-1",
                      List.of(TextBlock.builder().text("## 交接摘要\n核心事实已保留。").build()),
                      null,
                      null,
                      "completed"));
            });
    ModelWindowSpec highEffortWindow =
        new ModelWindowSpec(
            "gpt-5", new ModelExecutionOptions("high", 16_384, 180, "explicit", 1_000_000));
    var dedicatedPool =
        java.util.concurrent.Executors.newSingleThreadExecutor(
            runnable -> new Thread(runnable, "dedicated-l2-compaction-thread"));
    try {
      ContextCompactionMiddleware middleware =
          new ContextCompactionMiddleware(
              summaryModel,
              null,
              RunLease.builder().ownerId("owner").taskId("task-ded").runId("run-ded").build(),
              () -> highEffortWindow,
              () -> true,
              Schedulers.immediate(),
              Schedulers.fromExecutorService(dedicatedPool),
              AgentTracer.noop());

      Msg u1 = Msg.builder().role(MsgRole.USER).textContent("第一轮请求").build();
      Msg u2 = Msg.builder().role(MsgRole.USER).textContent("当前请求").build();
      AtomicInteger attempts = new AtomicInteger();
      middleware
          .onReasoning(
              null,
              RuntimeContext.empty(),
              new ReasoningInput(List.of(u1, u2), List.of(), null),
              nextInput ->
                  attempts.incrementAndGet() == 1
                      ? Flux.error(new ContextWindowOverflowException("provider_overflow"))
                      : Flux.empty())
          .blockLast();

      assertThat(summaryThread.get()).isEqualTo("dedicated-l2-compaction-thread");
      ArgumentCaptor<GenerateOptions> optionsCaptor =
          ArgumentCaptor.forClass(GenerateOptions.class);
      verify(summaryModel).stream(anyList(), anyList(), optionsCaptor.capture());
      assertThat(optionsCaptor.getValue().getReasoningEffort()).isEqualTo("low");

      // 2. 摘要返回 MAX_TOKENS 时视为压缩失败，回退为 AGENT_SCOPE_REQUIRED 而非写入截断摘要。
      when(summaryModel.stream(anyList(), anyList(), any()))
          .thenReturn(
              Flux.just(
                  new ChatResponse(
                      "sum-trunc",
                      List.of(TextBlock.builder().text("半截摘要").build()),
                      null,
                      null,
                      "MAX_TOKENS")));
      assertThatThrownBy(
              () ->
                  middleware
                      .onReasoning(
                          null,
                          RuntimeContext.empty(),
                          new ReasoningInput(List.of(u1, u2), List.of(), null),
                          nextInput ->
                              Flux.error(new ContextWindowOverflowException("provider_overflow")))
                      .blockLast())
          .isInstanceOfSatisfying(
              BusinessException.class,
              ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.AGENT_SCOPE_REQUIRED));
    } finally {
      dedicatedPool.shutdownNow();
    }
  }

  @Test
  void imageBudgetKeepsFourOrFewerUntouchedAndReplacesOlderExcessImagesWithPlaceholder() {
    Model summaryModel = mock(Model.class);
    ModelWindowSpec hugeWindow =
        new ModelWindowSpec(
            "gemini-2.5-pro", new ModelExecutionOptions(null, 8_192, 180, "explicit", 1_000_000));
    ContextCompactionMiddleware middleware =
        new ContextCompactionMiddleware(
            summaryModel,
            null,
            RunLease.builder().ownerId("owner").taskId("task-img").runId("run-img").build(),
            () -> hugeWindow,
            () -> true,
            Schedulers.immediate(),
            AgentTracer.noop());

    // 1. 不超过 4 张图片时不改写历史前缀，保护 Prompt Prefix Cache。
    List<Msg> fourImages = new ArrayList<>();
    for (int i = 0; i < 4; i++) {
      fourImages.add(userImageMsg("img-" + i));
    }
    ReasoningInput fourInput = new ReasoningInput(fourImages, List.of(), null);
    AtomicReference<ReasoningInput> fourForwarded = new AtomicReference<>();
    middleware
        .onReasoning(
            null,
            RuntimeContext.empty(),
            fourInput,
            next -> {
              fourForwarded.set(next);
              return Flux.empty();
            })
        .blockLast();
    assertThat(fourForwarded.get()).isSameAs(fourInput);
    assertThat(ContextCompactionMiddleware.countInlineImages(fourForwarded.get().messages()))
        .isEqualTo(4);

    // 2. 超出 4 张（共 6 张，含用户消息与工具回执）时，将最早的 2 张替换为文字占位，保留最新 4 张。
    List<Msg> sixImages = new ArrayList<>();
    sixImages.add(userImageMsg("img-0"));
    sixImages.add(
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .content(ToolUseBlock.builder().id("c1").name("read_file").input(Map.of()).build())
            .build());
    sixImages.add(toolImageMsg("c1", "img-1"));
    for (int i = 2; i < 6; i++) {
      sixImages.add(userImageMsg("img-" + i));
    }
    AgentState state = AgentState.builder().sessionId("run-img").userId("owner").build();
    state.contextMutable().addAll(sixImages);
    RuntimeContext ctx = RuntimeContext.builder().agentState(state).build();
    AtomicReference<ReasoningInput> sixForwarded = new AtomicReference<>();
    middleware
        .onReasoning(
            null,
            ctx,
            new ReasoningInput(sixImages, List.of(), null),
            next -> {
              sixForwarded.set(next);
              return Flux.empty();
            })
        .blockLast();

    List<Msg> result = sixForwarded.get().messages();
    assertThat(ContextCompactionMiddleware.countInlineImages(result)).isEqualTo(4);
    assertThat(result.get(0).getTextContent())
        .contains(ContextCompactionMiddleware.COMPACTED_IMAGE_PLACEHOLDER);
    assertThat(result.get(0).getContentBlocks(ImageBlock.class)).isEmpty();
    ToolResultBlock prunedToolResult =
        result.get(2).getContentBlocks(ToolResultBlock.class).getFirst();
    assertThat(prunedToolResult.getOutput())
        .anyMatch(
            b ->
                b instanceof TextBlock tb
                    && ContextCompactionMiddleware.COMPACTED_IMAGE_PLACEHOLDER.equals(
                        tb.getText()));
    assertThat(prunedToolResult.getOutput()).noneMatch(b -> b instanceof ImageBlock);
    for (int i = 3; i < 7; i++) {
      assertThat(result.get(i).getContentBlocks(ImageBlock.class)).hasSize(1);
    }
    assertThat(ContextCompactionMiddleware.countInlineImages(state.getContext())).isEqualTo(4);
    verify(summaryModel, never()).stream(anyList(), anyList(), any());
  }

  private static Msg userImageMsg(String label) {
    ImageBlock image =
        ImageBlock.builder()
            .source(Base64Source.builder().mediaType("image/png").data("iVBORw0KGgo=").build())
            .build();
    return Msg.builder()
        .role(MsgRole.USER)
        .content(TextBlock.builder().text(label).build(), image)
        .build();
  }

  private static Msg toolImageMsg(String callId, String label) {
    ImageBlock image =
        ImageBlock.builder()
            .source(Base64Source.builder().mediaType("image/png").data("iVBORw0KGgo=").build())
            .build();
    ToolResultBlock block =
        ToolResultBlock.builder()
            .id(callId)
            .name("read_file")
            .state(ToolResultState.SUCCESS)
            .output(List.of(TextBlock.builder().text(label).build(), image))
            .build();
    return Msg.builder().role(MsgRole.TOOL).content(block).build();
  }
}

package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionMiddleware;
import com.donts.backend.agent.infrastructure.engine.delegation.ActiveDelegatedRunRegistry;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.ModelRequestObservation;
import com.donts.backend.agent.infrastructure.engine.model.ModelWindowSpec;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.agent.infrastructure.engine.workflow.DocumentWorkflow;
import com.donts.backend.agent.infrastructure.engine.workflow.DocumentWorkflowExecutor;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolCallParam;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Context;
import io.opentelemetry.context.Scope;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentExecutionTracingIntegrationTest {

  @Test
  void selectedTaskModelEmitsRealModelNameAndPropagatesTracerToDerivedModels() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "test");
      RunLease lease = new RunLease("run-1", "task-1", "conv-1", "owner-1", "sess-1", 1L, 1L);
      TaskModelSelections selections = mock(TaskModelSelections.class);
      AgentModelFactory factory = mock(AgentModelFactory.class);
      ModelView view = new ModelView("profile-1", "Gemini 2.5 Pro", "ver-1", true, "gemini");
      ExecutionBudgetRemaining remaining = new ExecutionBudgetRemaining(60_000L, 10);
      ModelExecutionOptions options = ModelExecutionOptions.defaults();
      ModelRequestBinding binding =
          ModelRequestBinding.builder()
              .requestId("req-1")
              .ownerId("owner-1")
              .taskId("task-1")
              .runId("run-1")
              .selectionRevision(1L)
              .model(view)
              .options(options)
              .remaining(remaining)
              .dispatchAllowed(true)
              .build();
      when(selections.beginRequest(eq(lease), any(), eq(false))).thenReturn(binding);
      when(selections.beginDelegatedRequest(eq(lease), any())).thenReturn(binding);

      Model fakeProviderModel =
          new Model() {
            @Override
            public Flux<ChatResponse> stream(
                List<Msg> messages, List<ToolSchema> tools, GenerateOptions opts) {
              return Flux.just(
                  ChatResponse.builder()
                      .id("resp-real")
                      .content(List.of(TextBlock.builder().text("完整真实回答").build()))
                      .usage(
                          ChatUsage.builder()
                              .inputTokens(120)
                              .cachedTokens(20)
                              .outputTokens(45)
                              .reasoningTokens(15)
                              .build())
                      .finishReason("STOP")
                      .build());
            }

            @Override
            public String getModelName() {
              return "gemini-2.5-pro";
            }
          };
      when(factory.createBound(eq(binding), any(ModelRequestObservation.class)))
          .thenReturn(fakeProviderModel);

      SelectedTaskModel main = new SelectedTaskModel(selections, factory, lease);
      main.setModelGate(new AgentModelGate());
      main.setTracer(tracer);

      List<Msg> prompt = List.of(Msg.builder().role(MsgRole.USER).textContent("问题内容").build());
      main.stream(prompt, List.of(), null).collectList().block();
      main.forCompaction().stream(prompt, List.of(), null).collectList().block();

      assertThat(exporter.getFinishedSpanItems()).hasSize(2);
      SpanData mainGen = exporter.getFinishedSpanItems().get(0);
      SpanData compactionGen = exporter.getFinishedSpanItems().get(1);
      assertThat(
              mainGen
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.model.name")))
          .isEqualTo("gemini-2.5-pro");
      assertThat(mainGen.getAttributes().get(AttributeKey.stringKey("langfuse.observation.input")))
          .contains("问题内容");
      assertThat(mainGen.getAttributes().get(AttributeKey.stringKey("langfuse.observation.output")))
          .contains("完整真实回答");
      assertThat(
              compactionGen
                  .getAttributes()
                  .get(AttributeKey.booleanKey("langfuse.observation.metadata.compaction")))
          .isTrue();
    } finally {
      provider.close();
    }
  }

  @Test
  void delegateTasksToolLinksSubagentSpanUnderParentToolSpanAcrossContextIsolation() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "test");
      RunLease lease = new RunLease("run-2", "task-2", "conv-2", "owner-2", "sess-2", 1L, 1L);
      CapabilitySnapshot snapshot =
          CapabilitySnapshot.builder()
              .taskId("task-2")
              .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
              .admissionGoalRevision(1)
              .toolNames(Set.of(AgentToolNames.DELEGATE_TASKS, AgentToolNames.SEARCH))
              .askToolNames(Set.of())
              .artifactKinds(Set.of())
              .mcpScopes(List.of())
              .skills(List.of())
              .executionInputs(ExecutionInputs.empty())
              .build();
      DelegatedTaskStore store = mock(DelegatedTaskStore.class);
      OpenReference openRef = mock(OpenReference.class);
      var scheduler = Schedulers.boundedElastic();
      @SuppressWarnings("unchecked")
      DelegateTasksTool delegateTasks =
          new DelegateTasksTool(
              store,
              new UnifiedSearchTool(
                  null, mock(ObjectProvider.class), openRef, mock(SearchHandleIndex.class)),
              new DocumentAuthoringTools(null, null, null, null, scheduler),
              new UnifiedReadRefTool(openRef, null, null, mock(ConversationStore.class)),
              mock(ExecutionResults.class),
              mock(TaskBudgetStore.class),
              mock(TaskFence.class),
              new ActiveDelegatedRunRegistry(),
              scheduler,
              tracer);
      DelegatedTaskView child =
          DelegatedTaskView.builder()
              .id("child-1")
              .role("调研员")
              .goal("查资料")
              .status("running")
              .maxIterations(12)
              .build();
      when(store.start(eq(lease), eq("call-del"), anyList()))
          .thenReturn(new DelegatedTaskBatch(List.of(child), true));
      when(store.finish(eq(lease), eq("child-1"), any(DelegatedTaskOutcome.class)))
          .thenAnswer(
              inv -> {
                DelegatedTaskOutcome out = inv.getArgument(2);
                return child.toBuilder().status(out.status()).summary(out.summary()).build();
              });

      Model childModel =
          tracer.wrapModel(
              new Model() {
                @Override
                public Flux<ChatResponse> stream(
                    List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
                  return Flux.just(
                      ChatResponse.builder()
                          .id("child-resp-1")
                          .content(List.of(TextBlock.builder().text("子任务调研结论").build()))
                          .finishReason("STOP")
                          .build());
                }

                @Override
                public String getModelName() {
                  return "gpt-5.4";
                }
              },
              ModelCallTraceContext.builder()
                  .modelName("gpt-5.4")
                  .apiStyle("responses")
                  .metadata(Map.of("delegated", true))
                  .build());

      AgentTool tool =
          delegateTasks.tool(
              lease, snapshot, () -> true, childModel, ModelExecutionOptions.defaults());

      Span parentToolSpan =
          tracer.startSpan(
              TraceRequest.builder()
                  .spanName("execute_tool delegate_tasks")
                  .observationType("tool")
                  .build());
      Context parentCtx =
          parentToolSpan
              .storeInContext(Context.current())
              .with(AgentTracer.ACTIVE_TOOL_SPANS, Map.of("call-del", parentToolSpan));
      ToolCallParam param =
          ToolCallParam.builder()
              .toolUseBlock(
                  ToolUseBlock.builder()
                      .id("call-del")
                      .name("delegate_tasks")
                      .input(Map.of("assignments", List.of(Map.of("goal", "查资料", "role", "调研员"))))
                      .build())
              .input(Map.of("assignments", List.of(Map.of("goal", "查资料", "role", "调研员"))))
              .build();

      ToolResultBlock result;
      try (Scope ignored = parentCtx.makeCurrent()) {
        result = tracer.withOtelContext(tool.callAsync(param), parentCtx).block();
      } finally {
        parentToolSpan.end();
      }
      assertThat(result).isNotNull();

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData parentData = findByName(spans, "execute_tool delegate_tasks");
      SpanData subagentData = findByName(spans, "dontskb.subagent.调研员");
      SpanData childGenData = findByName(spans, "chat gpt-5.4");

      assertThat(subagentData.getTraceId()).isEqualTo(parentData.getTraceId());
      assertThat(subagentData.getParentSpanId()).isEqualTo(parentData.getSpanId());
      assertThat(childGenData.getTraceId()).isEqualTo(parentData.getTraceId());
      assertThat(childGenData.getParentSpanId()).isEqualTo(subagentData.getSpanId());
    } finally {
      provider.close();
    }
  }

  @Test
  void documentWorkflowExecutorEmitsWorkflowRootSpanWithSessionAndUser() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "prod");
      RunLease lease = new RunLease("run-wf", "task-wf", "conv-wf", "owner-wf", "sess-wf", 1L, 1L);
      TaskFence directFence =
          new TaskFence() {
            @Override
            public <T> T fenced(RunLease l, Supplier<T> action) {
              return action.get();
            }

            @Override
            public void assertActive(RunLease l) {}
          };
      String opId = java.util.UUID.randomUUID().toString();
      CreateProposalContent createContent = new CreateProposalContent(opId, "整理笔记", "正文");
      DocumentWorkflow.WorkflowDraft draft =
          new DocumentWorkflow.WorkflowDraft("prop-wf", opId, createContent, null);
      DocumentWorkflowProgress progress = mock(DocumentWorkflowProgress.class);
      when(progress.get(lease, "review_workflow_draft", DocumentWorkflow.WorkflowDraft.class))
          .thenReturn(draft);
      DocumentWorkflowSource source =
          new DocumentWorkflowSource(
              DocumentWorkflowView.builder()
                  .type(DocumentWorkflowInput.ORGANIZE_CAPTURE)
                  .captureId("cap-1")
                  .captureRevision(1L)
                  .build(),
              "digest-wf",
              "note",
              null,
              "auto");
      PreparedProposalBody staged = new PreparedProposalBody("prop-wf", "digest-wf", null);
      ProposalSummary summary =
          ProposalSummary.builder()
              .id("prop-wf")
              .taskId(lease.taskId())
              .kind(ProposalKind.DOCUMENT_CREATE.getCode())
              .targetId(opId)
              .baseRevision(0L)
              .goalRevision(1L)
              .summary("整理笔记")
              .digest("digest-wf")
              .status(ProposalStatus.PENDING.getCode())
              .expiresAt(Instant.now().plusSeconds(300))
              .build();
      ExecutionIdentity identity = mock(ExecutionIdentity.class);
      when(identity.isActive(new SessionReference("owner-wf", "sess-wf"))).thenReturn(true);
      ApprovalService approvalService = mock(ApprovalService.class);
      when(approvalService.stageWorkflowBody(eq(lease), eq("prop-wf"), any())).thenReturn(staged);
      when(approvalService.freezeWorkflow(eq(lease), eq(opId), any(), eq(staged)))
          .thenReturn(summary);
      when(approvalService.tryAutoApplyDocument(lease, "prop-wf"))
          .thenReturn(AutoApplyDocumentResult.APPLIED);

      DocumentWorkflowExecutor executor =
          new DocumentWorkflowExecutor(
              List.of(), progress, approvalService, directFence, identity, tracer);

      CapabilitySnapshot caps =
          CapabilitySnapshot.builder()
              .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
              .taskId(lease.taskId())
              .admissionGoalRevision(1L)
              .toolNames(Set.of())
              .askToolNames(Set.of())
              .artifactKinds(Set.of())
              .mcpScopes(List.of())
              .skills(List.of())
              .sandboxEnabled(false)
              .executionInputs(ExecutionInputs.empty())
              .approvalMode(ApprovalMode.BYPASS)
              .build();
      RunInput runInput =
          RunInput.builder().lease(lease).goal("整理卡片").workflow(source).capabilities(caps).build();

      EngineRunResult outcome = executor.run(runInput, () -> true);
      assertThat(outcome).isInstanceOf(EngineRunResult.Completed.class);

      SpanData span = exporter.getFinishedSpanItems().getFirst();
      assertThat(span.getName()).isEqualTo("dontskb.workflow.organize_capture");
      assertThat(span.getAttributes().get(AttributeKey.stringKey("langfuse.session.id")))
          .isEqualTo("conv-wf");
      assertThat(span.getAttributes().get(AttributeKey.stringKey("langfuse.user.id")))
          .isEqualTo("owner-wf");
      assertThat(span.getAttributes().get(AttributeKey.stringKey("langfuse.observation.output")))
          .contains("文章已创建");
    } finally {
      provider.close();
    }
  }

  @Test
  void contextCompactionMiddlewareNestsCompactionSpanUnderParentTrace() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "test");
      RunLease lease = new RunLease("run-c", "task-c", "conv-c", "owner-c", "sess-c", 1L, 1L);
      Model compactionModel =
          tracer.wrapModel(
              new Model() {
                @Override
                public Flux<ChatResponse> stream(
                    List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
                  return Flux.just(
                      ChatResponse.builder()
                          .id("cmp-1")
                          .content(List.of(TextBlock.builder().text("## 压缩交接摘要\n已保留重点").build()))
                          .finishReason("STOP")
                          .build());
                }

                @Override
                public String getModelName() {
                  return "gpt-5.4-mini";
                }
              },
              ModelCallTraceContext.builder()
                  .modelName("gpt-5.4-mini")
                  .apiStyle("responses")
                  .metadata(Map.of("compaction", true))
                  .build());
      ModelWindowSpec smallWindow =
          new ModelWindowSpec(
              "gpt-5.4-mini", new ModelExecutionOptions(null, 512, 60, "explicit", 8192));
      ContextCompactionMiddleware compaction =
          new ContextCompactionMiddleware(
              compactionModel,
              mock(ExecutionHistoryStore.class),
              lease,
              () -> smallWindow,
              () -> true,
              Schedulers.boundedElastic(),
              Schedulers.boundedElastic(),
              tracer);
      String huge = "上下文内容".repeat(4000);
      List<Msg> historyMsgs =
          List.of(
              Msg.builder().role(MsgRole.USER).textContent(huge).build(),
              Msg.builder().role(MsgRole.ASSISTANT).textContent(huge).build(),
              Msg.builder().role(MsgRole.USER).textContent("问题 2").build(),
              Msg.builder().role(MsgRole.ASSISTANT).textContent("回答 2").build(),
              Msg.builder().role(MsgRole.USER).textContent("问题 3").build(),
              Msg.builder().role(MsgRole.ASSISTANT).textContent("回答 3").build());
      AgentState state = AgentState.builder().sessionId("run-c").userId("owner-c").build();
      state.contextMutable().addAll(historyMsgs);
      RuntimeContext runtimeContext = RuntimeContext.builder().agentState(state).build();

      Span root =
          tracer.startSpan(
              TraceRequest.builder()
                  .spanName("dontskb.agent.run")
                  .observationType("agent")
                  .build());
      try (Scope ignored = root.makeCurrent()) {
        List<AgentEvent> events =
            compaction
                .onReasoning(
                    null,
                    runtimeContext,
                    new ReasoningInput(historyMsgs, List.of(), null),
                    in -> Flux.empty())
                .collectList()
                .block();
        assertThat(events).isEmpty();
      } finally {
        root.end();
      }

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData rootSpan = findByName(spans, "dontskb.agent.run");
      SpanData compactionSpan = findByName(spans, "dontskb.context.compaction");
      SpanData genSpan = findByName(spans, "chat gpt-5.4-mini");
      assertThat(compactionSpan.getParentSpanId()).isEqualTo(rootSpan.getSpanId());
      assertThat(genSpan.getParentSpanId()).isEqualTo(compactionSpan.getSpanId());
    } finally {
      provider.close();
    }
  }

  private static SpanData findByName(List<SpanData> spans, String name) {
    return spans.stream().filter(item -> name.equals(item.getName())).findFirst().orElseThrow();
  }
}

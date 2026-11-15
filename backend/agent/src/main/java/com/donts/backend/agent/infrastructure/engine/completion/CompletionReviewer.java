package com.donts.backend.agent.infrastructure.engine.completion;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskRunContext;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.completion.model.DocumentReadEvidence;
import com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import java.time.Duration;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 组织完成证据、发起无工具复核并解析结果；执行器决定记录和补交次数。
 */
@Component
@RequiredArgsConstructor
public class CompletionReviewer {
  /**
   * 保存任务进度，并管理执行租约和预算。
   */
  private final TaskRunContext tasks;

  /**
   * 创建不可变提案并读取审批结果。
   */
  private final ApprovalService approvals;

  /**
   * 任务材料服务，负责冻结读取证据与有界内容。
   */
  private final KnowledgeMaterials materials;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  /**
   * 完成复核的部署选项；不改变主执行或自动分类的推理模式。
   */
  private final AgentModelProperties properties;

  /**
   * 从同一租约Harness检查点读取原生工具证据，不访问其他会话。
   */
  private final DocumentReadEvidenceReader documentReads;

  /** 复核请求读取当前已确认记忆，不写入框架历史。 */
  private final PersonalMemoryStore memories;

  public RubricCheck review(
      Model model,
      ExecutionLease lease,
      String answer,
      BooleanSupplier keepRunning,
      List<Msg> executionContext) {
    TaskKind kind = lease.requireKind();
    // 1. 从权威任务读取计划与正式证据；有界摘要保留limitations，不推断未读取的正文。
    ConversationSnapshot snapshot = tasks.snapshot(lease.ownerId(), lease.conversationId());
    TaskView task =
        snapshot.tasks().stream()
            .filter(t -> t.id().equals(lease.taskId()))
            .findFirst()
            .orElseThrow();
    boolean writes = EnumSet.of(TaskKind.EDIT, TaskKind.COLLECT, TaskKind.ACTION).contains(kind);
    AgentPrompt scope =
        switch (kind) {
          case EDIT -> AgentPrompt.COMPLETION_SCOPE_EDIT;
          case COLLECT -> AgentPrompt.COMPLETION_SCOPE_CAPTURE;
          case ACTION -> AgentPrompt.COMPLETION_SCOPE_ACTION;
          case AGENT, ANSWER, RESEARCH -> AgentPrompt.COMPLETION_SCOPE_RESEARCH;
        };
    AgentPrompt criteria =
        writes ? AgentPrompt.COMPLETION_WRITE_CRITERIA : AgentPrompt.COMPLETION_RESEARCH_CRITERIA;
    String prompt =
        AgentPrompt.COMPLETION_REVIEW.render(
            Map.of("scope", scope.text(), "criteria", criteria.text()));
    List<?> evidence = writes ? approvals.evidence(lease) : materials.evidence(lease);
    int readBudget = Math.max(0, 48000 - JsonUtils.toJson(evidence).length());
    List<DocumentReadEvidence> readEvidence = documentReads.read(executionContext, readBudget);
    List<ProposalSummary> receipts =
        task.proposals().stream().filter(p -> p.receipt() != null).toList();
    Map<String, Object> reviewData =
        Map.of(
            "goal",
            lease.goal(),
            "plan",
            task.plan(),
            "materials",
            evidence,
            "documentReads",
            readEvidence,
            "receipts",
            receipts,
            "answer",
            answer);
    String data = JsonUtils.toJson(reviewData);
    // 2. 历史复核直接调用同一模型，调用前预留业务预算，不开放工具。
    Msg systemMessage = Msg.builder().role(MsgRole.SYSTEM).textContent(prompt).build();
    Msg userMessage = Msg.builder().role(MsgRole.USER).textContent(data).build();
    List<Msg> messages = List.of(systemMessage, userMessage);
    GenerateOptions.Builder optionBuilder = GenerateOptions.builder().maxTokens(8192);
    {
      com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining remaining =
          tasks.remaining(lease);
      Duration timeout = lease.policy().initialOptions().requestDeadline(remaining.activeMillis());
      io.agentscope.core.model.ExecutionConfig executionConfig =
          io.agentscope.core.model.ExecutionConfig.builder()
              .maxAttempts(1)
              .timeout(timeout)
              .build();
      optionBuilder.executionConfig(executionConfig);
    }
    GenerateOptions options = optionBuilder.build();
    List<ChatResponse> response =
        Flux.defer(
                () -> {
                  if (!keepRunning.getAsBoolean()) {
                    return Flux.error(new CancellationException());
                  }
                  String operation = java.util.UUID.randomUUID().toString();
                  if (!(model instanceof SelectedTaskModel)) {
                    tasks.reserveModel(lease, operation, 8192);
                  }
                  PersonalMemoryContext memory =
                      new PersonalMemoryContext(memories, lease.ownerId());
                  Flux<ChatResponse> stream =
                      model.stream(memory.messages(messages), List.of(), options);
                  if (!(model instanceof SelectedTaskModel)) {
                    if (!(model
                        instanceof
                        io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel)) {
                      stream =
                          stream.doOnNext(
                              part -> {
                                io.agentscope.core.model.ChatUsage usage = part.getUsage();
                                if (usage != null
                                    && usage.getInputTokens() >= 0
                                    && usage.getOutputTokens() >= 0
                                    && usage.getCachedTokens() >= 0
                                    && usage.getCachedTokens() <= usage.getInputTokens()) {
                                  tasks.settleModel(
                                      lease,
                                      operation,
                                      usage.getInputTokens(),
                                      usage.getOutputTokens(),
                                      usage.getCachedTokens());
                                }
                              });
                    }
                    stream =
                        stream.timeout(
                            lease
                                .policy()
                                .initialOptions()
                                .idleDeadline(tasks.remaining(lease).activeMillis()));
                  }
                  return stream;
                })
            .subscribeOn(agentBlockingScheduler)
            .takeUntilOther(
                Flux.interval(Duration.ofSeconds(1))
                    .publishOn(agentBlockingScheduler, 1)
                    .filter(ignored -> !keepRunning.getAsBoolean())
                    .next()
                    .flatMap(ignored -> Mono.error(new CancellationException())))
            .collectList()
            .block(
                lease
                    .policy()
                    .initialOptions()
                    .requestDeadline(tasks.remaining(lease).activeMillis()));
    // 3. 只接受完整且符合约定的JSON，解析失败交由执行器按复核失败处理。
    String text =
        response.stream()
            .flatMap(c -> c.getContent().stream())
            .filter(c -> c instanceof TextBlock)
            .map(c -> ((TextBlock) c).getText())
            .collect(Collectors.joining());
    try {
      return JsonUtils.fromJson(text, RubricCheck.class);
    } catch (RuntimeException _) {
      throw new ResearchCheckException();
    }
  }
}

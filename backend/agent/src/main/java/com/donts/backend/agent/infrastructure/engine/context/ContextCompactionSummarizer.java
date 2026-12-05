package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.model.ModelWindowSpec;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 负责在独立虚拟线程调度器上调用受控摘要模型生成 L2 交接摘要，并严格校验终止状态与输出上限。
 */
@RequiredArgsConstructor
final class ContextCompactionSummarizer {
  /**
   * 单次摘要正文最大字符数，防止异常上游返回过长文本。
   */
  static final int MAX_SUMMARY_CHARS = 12_000;

  /**
   * 终止标记写入异常消息时的最大字符数。
   */
  private static final int MAX_FINISH_REASON_CHARS = 64;

  /**
   * 专用于单次摘要压缩的模型实例（独立记账，不覆写父在途投影）。
   */
  private final Model compactionModel;

  /**
   * 当前运行可信租约。
   */
  private final RunLease lease;

  /**
   * 获取当前生效模型名称与执行选项的供应器。
   */
  private final Supplier<ModelWindowSpec> windowSpecSupplier;

  /**
   * 当前租约与会话活跃状态检查回调。
   */
  private final BooleanSupplier active;

  /**
   * 独立于主阻塞池的 L2 摘要调用调度器。
   */
  private final Scheduler compactionScheduler;

  /**
   * Langfuse OTel 追踪门面。
   */
  private final AgentTracer tracer;

  /**
   * 异步请求摘要模型压缩转录文本，并挂接 OTel 追踪 Span 与严格超时上限。
   *
   * @param transcript 格式化后的前缀历史转录文本
   * @return 脱敏且经过终止核验的交接摘要正文
   */
  Mono<String> summarizeAsync(String transcript) {
    Map<String, Object> metadata = new LinkedHashMap<>();
    if (lease != null) {
      metadata.put("task_id", lease.taskId());
      metadata.put("run_id", lease.runId());
    }
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.context.compaction")
            .observationType("span")
            .input(transcript)
            .metadata(metadata)
            .build();
    return tracer.traceMono(
        traceRequest,
        ignoredSpan ->
            Mono.defer(() -> invokeSummaryModel(transcript)).subscribeOn(compactionScheduler));
  }

  /**
   * 解析当前生效的模型窗口配置，供应器缺失或返回空时回退默认选项。
   *
   * @return 非空模型窗口规格
   */
  ModelWindowSpec resolveWindowSpec() {
    ModelWindowSpec spec = windowSpecSupplier == null ? null : windowSpecSupplier.get();
    return spec == null ? new ModelWindowSpec(null, ModelExecutionOptions.defaults()) : spec;
  }

  private Mono<String> invokeSummaryModel(String transcript) {
    if (active != null && !active.getAsBoolean()) {
      return Mono.error(new CancellationException());
    }
    Msg system =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.CONTEXT_COMPACTION.text())
            .build();
    Msg user = Msg.builder().role(MsgRole.USER).textContent(transcript).build();
    List<Msg> prompt = List.of(system, user);
    ModelWindowSpec spec = resolveWindowSpec();
    int maxTokens =
        spec.options() == null
            ? ContextCompactionMiddleware.COMPACTION_MAX_OUTPUT_TOKENS
            : Math.min(
                ContextCompactionMiddleware.COMPACTION_MAX_OUTPUT_TOKENS,
                spec.options().maxOutputTokens());
    String reasoningEffort =
        ModelReasoningEffortPolicy.compactionEffort(
            spec.options() == null ? null : spec.options().reasoningEffort(),
            spec.effectiveSupportedEfforts());
    GenerateOptions.Builder optionsBuilder = GenerateOptions.builder().maxTokens(maxTokens);
    if (reasoningEffort != null) {
      optionsBuilder.reasoningEffort(reasoningEffort);
    }
    GenerateOptions options = optionsBuilder.build();
    boolean strictTerminal =
        compactionModel instanceof GeminiChatModel
            || compactionModel instanceof OpenAIResponsesChatModel;
    return compactionModel.stream(prompt, List.of(), options)
        .reduce(
            new CompactionSummaryAccumulator(strictTerminal), CompactionSummaryAccumulator::accept)
        .map(CompactionSummaryAccumulator::finish)
        .timeout(ContextCompactionMiddleware.COMPACTION_CALL_TIMEOUT);
  }

  /**
   * L2 自动摘要流式响应累加器，统一核验终止状态与非空摘要。
   */
  private static final class CompactionSummaryAccumulator {
    /**
     * 官方流式提供方是否强制要求完整终止标记。
     */
    private final boolean strictTerminal;

    /**
     * 累积的脱敏前正文缓冲。
     */
    private final StringBuilder text = new StringBuilder();

    /**
     * 是否已观测到合法终止标记。
     */
    private boolean completed;

    private CompactionSummaryAccumulator(boolean strictTerminal) {
      this.strictTerminal = strictTerminal;
    }

    private CompactionSummaryAccumulator accept(ChatResponse chunk) {
      if (chunk == null) {
        return this;
      }
      String finish = chunk.getFinishReason();
      if (finish != null) {
        if (!StringUtils.equalsAnyIgnoreCase(finish, "completed", "stop")) {
          String safeFinish = TraceText.limit(TraceText.scrub(finish), MAX_FINISH_REASON_CHARS);
          throw new IllegalStateException(
              "Incomplete compaction summary reply: finishReason=" + safeFinish);
        }
        completed = true;
      }
      if (CollectionUtils.isEmpty(chunk.getContent())) {
        return this;
      }
      for (ContentBlock block : chunk.getContent()) {
        if (block instanceof ToolUseBlock) {
          throw new IllegalStateException("Unexpected tool call during compaction");
        }
        if (block instanceof TextBlock delta && delta.getText() != null) {
          int remaining = MAX_SUMMARY_CHARS - text.length();
          if (remaining > 0) {
            text.append(TraceText.limit(delta.getText(), remaining));
          }
        }
      }
      return this;
    }

    private String finish() {
      if (strictTerminal && !completed) {
        throw new IllegalStateException("Missing terminal marker in compaction summary");
      }
      String safe = TraceText.limit(TraceText.scrub(text.toString().strip()), MAX_SUMMARY_CHARS);
      if (StringUtils.isBlank(safe)) {
        throw new IllegalStateException("Compaction summary is empty");
      }
      return safe;
    }
  }
}

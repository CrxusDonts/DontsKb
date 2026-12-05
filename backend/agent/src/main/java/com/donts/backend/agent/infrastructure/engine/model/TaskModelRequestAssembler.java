package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelTokenUsage;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.DataBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 任务模型单次请求的输入净化、选项装配、私有推理隔离与响应观测协作者。
 *
 * <p>集中维护跨模型/跨账号私有推理块和 Gemini 思考签名隔离、请求参数合并、Langfuse 追踪上下文组装以及流式响应观测记账。
 */
@RequiredArgsConstructor
final class TaskModelRequestAssembler {
  /**
   * 私有推理状态在会话账本中的类别。
   */
  private static final String PRIVATE_REASONING = "reasoning";

  /**
   * 提供方响应标识在会话账本中的类别。
   */
  private static final String PRIVATE_RESPONSE = "response";

  /**
   * 思考块元数据中记录来源上下文标识的内部键名。
   */
  private static final String PRIVATE_SOURCE_KEY = "dontskb.private_source";

  /**
   * 上游 Responses 请求体中的历史响应引用键名。
   */
  private static final String PREVIOUS_RESPONSE_ID = "previous_response_id";

  /**
   * 请求选择和私有上下文许可账本。
   */
  private final TaskModelSelections selections;

  /**
   * 当前运行租约。
   */
  private final RunLease lease;

  /**
   * 检查消息列表中是否包含任意图片或二进制数据块。
   *
   * @param messages 待发送消息列表
   * @return 包含图片或数据块时返回 true
   */
  boolean containsImage(List<Msg> messages) {
    return messages.stream()
        .flatMap(message -> message.getContent().stream())
        .anyMatch(this::containsImage);
  }

  /**
   * 判断净化后的消息历史是否全部可做纯文本 Token 预估。
   *
   * @param messages 净化后的消息列表
   * @return 全部块均支持文本预估时返回 true
   */
  boolean isTextEstimable(List<Msg> messages) {
    return messages.stream()
        .flatMap(message -> message.getContent().stream())
        .allMatch(this::textEstimable);
  }

  /**
   * 按本次绑定许可过滤跨来源不可回放的思考块及未授权 Gemini 工具签名。
   *
   * @param messages 原始消息列表
   * @param binding 本次不可变请求绑定
   * @return 可安全发送给目标模型的消息列表
   */
  List<Msg> safeHistory(List<Msg> messages, ModelRequestBinding binding) {
    return messages.stream()
        .map(message -> safeMessage(message, binding))
        .filter(message -> !message.getContent().isEmpty())
        .toList();
  }

  /**
   * 合并调用方原始生成选项与本次绑定预算、截止时间和压缩推理强度策略。
   *
   * @param original 调用方传入的生成选项，可为空
   * @param binding 本次不可变请求绑定
   * @param deadline 本次单请求超时上限
   * @param compaction 是否为任务内 L2 上下文压缩模型
   * @return 生效的不可变生成选项
   */
  GenerateOptions requestOptions(
      GenerateOptions original,
      ModelRequestBinding binding,
      Duration deadline,
      boolean compaction) {
    ExecutionConfig execution = ExecutionConfig.builder().maxAttempts(1).timeout(deadline).build();
    int maxTokens =
        original != null && original.getMaxTokens() != null && original.getMaxTokens() > 0
            ? Math.min(binding.options().maxOutputTokens(), original.getMaxTokens())
            : binding.options().maxOutputTokens();
    String effectiveEffort =
        effectiveReasoningEffort(binding.options().reasoningEffort(), original, compaction);
    GenerateOptions.Builder options =
        GenerateOptions.builder()
            .maxTokens(maxTokens)
            .reasoningEffort(effectiveEffort)
            .executionConfig(execution);
    if (original == null) {
      return options.build();
    }
    Map<String, Object> body =
        original.getAdditionalBodyParams() == null
            ? new HashMap<>()
            : new HashMap<>(original.getAdditionalBodyParams());
    Object previous = body.get(PREVIOUS_RESPONSE_ID);
    if (previous != null
        && !selections.allowsPrivateContext(lease, binding, PRIVATE_RESPONSE, previous)) {
      body.remove(PREVIOUS_RESPONSE_ID);
    }
    body.remove("encrypted_content");
    return options
        .temperature(original.getTemperature())
        .topP(original.getTopP())
        .frequencyPenalty(original.getFrequencyPenalty())
        .presencePenalty(original.getPresencePenalty())
        .thinkingBudget(original.getThinkingBudget())
        .toolChoice(original.getToolChoice())
        .topK(original.getTopK())
        .seed(original.getSeed())
        .cacheControl(original.getCacheControl())
        .parallelToolCalls(original.getParallelToolCalls())
        .responseFormat(original.getResponseFormat())
        .additionalBodyParams(body)
        .build();
  }

  /**
   * 为响应中的思考块写入当前绑定上下文来源标记，供后续轮次做同源校验。
   *
   * @param binding 本次请求绑定
   * @param part 提供商返回的响应分片
   * @return 附加来源标记后的响应分片
   */
  ChatResponse tagReasoningSource(ModelRequestBinding binding, ChatResponse part) {
    if (binding.contextSource() == null || part.getContent() == null) {
      return part;
    }
    List<ContentBlock> content =
        part.getContent().stream().map(block -> tagThinkingBlock(binding, block)).toList();
    return new ChatResponse(
        part.getId(), content, part.getUsage(), part.getMetadata(), part.getFinishReason());
  }

  /**
   * 观测单次响应分片，记录非 Responses/Gemini 模型的用量结算并登记私有推理与响应标识。
   *
   * @param binding 本次请求绑定
   * @param part 当前响应分片
   * @param responseIds 已登记的响应标识去重集合
   * @param reasoningItems 已登记的私有推理去重集合
   * @param model 当前底层模型实例
   */
  void observeResponse(
      ModelRequestBinding binding,
      ChatResponse part,
      Set<String> responseIds,
      Set<Object> reasoningItems,
      Model model) {
    if (!(model instanceof GeminiChatModel) && !(model instanceof OpenAIResponsesChatModel)) {
      selections.settle(lease, binding.requestId(), toModelUsage(part.getUsage()));
    }
    if (part.getContent() != null) {
      for (ContentBlock block : part.getContent()) {
        if (block instanceof ToolUseBlock tool && GeminiToolSignature.present(tool)) {
          Map<String, String> signature = GeminiToolSignature.identity(tool);
          if (signature != null && reasoningItems.add(signature)) {
            selections.rememberPrivateContext(lease, binding, PRIVATE_REASONING, signature);
          }
        }
      }
    }
    if (part.getFinishReason() == null) {
      return;
    }
    if (part.getId() != null && responseIds.add(part.getId())) {
      selections.rememberPrivateContext(lease, binding, PRIVATE_RESPONSE, part.getId());
    }
    if (part.getContent() == null) {
      return;
    }
    for (ContentBlock block : part.getContent()) {
      if (block instanceof ThinkingBlock thinking) {
        Object value = privateReasoning(thinking);
        if (reasoningItems.add(value)) {
          selections.rememberPrivateContext(lease, binding, PRIVATE_REASONING, value);
        }
      }
    }
  }

  /**
   * 组装单次模型流式调用的 Langfuse 追踪上下文。
   *
   * @param binding 本次请求绑定
   * @param model 底层模型实例
   * @param observation 单次请求线协议观测器
   * @param delegated 是否为子 Agent 或派生模型
   * @param compaction 是否为任务内 L2 上下文压缩模型
   * @return 不可变模型追踪上下文
   */
  ModelCallTraceContext buildTraceContext(
      ModelRequestBinding binding,
      Model model,
      ModelRequestObservation observation,
      boolean delegated,
      boolean compaction) {
    String modelName = observation.rawRequestedModel();
    if (StringUtils.isBlank(modelName)) {
      modelName = model.getModelName();
    }
    if (StringUtils.isBlank(modelName) && binding.model() != null) {
      modelName = binding.model().name();
    }
    String apiStyle =
        observation.transport() != null
            ? observation.transport()
            : binding.model() == null ? null : binding.model().apiStyle();
    Map<String, Object> metadata = new HashMap<>();
    metadata.put("task_id", lease.taskId());
    metadata.put("run_id", lease.runId());
    metadata.put("delegated", delegated);
    metadata.put("compaction", compaction);
    return ModelCallTraceContext.builder()
        .modelName(modelName)
        .apiStyle(apiStyle)
        .requestId(binding.requestId())
        .responseModelSupplier(observation::rawResponseModel)
        .usageSupplier(observation::tokenBreakdown)
        .metadata(metadata)
        .build();
  }

  private Msg safeMessage(Msg message, ModelRequestBinding binding) {
    List<ContentBlock> content = new ArrayList<>();
    boolean changed = false;
    for (ContentBlock block : message.getContent()) {
      if (block instanceof ThinkingBlock thinking
          && !(ModelStreamSupport.isReplayableThinking(thinking)
              && (sameSource(binding, thinking)
                  || selections.allowsPrivateContext(
                      lease, binding, PRIVATE_REASONING, privateReasoning(thinking))))) {
        changed = true;
        continue;
      }
      ContentBlock safe = safeToolCall(binding, block);
      changed |= safe != block;
      content.add(safe);
    }
    return changed ? message.withContent(content) : message;
  }

  private ContentBlock safeToolCall(ModelRequestBinding binding, ContentBlock block) {
    if (!(block instanceof ToolUseBlock tool) || !GeminiToolSignature.present(tool)) {
      return block;
    }
    Map<String, String> signature = GeminiToolSignature.identity(tool);
    if (signature != null
        && selections.allowsPrivateContext(lease, binding, PRIVATE_REASONING, signature)) {
      return tool;
    }
    return GeminiToolSignature.strip(tool);
  }

  private boolean containsImage(ContentBlock block) {
    if (block instanceof ImageBlock || block instanceof DataBlock) {
      return true;
    }
    return block instanceof ToolResultBlock result
        && result.getOutput() != null
        && result.getOutput().stream().anyMatch(this::containsImage);
  }

  private boolean textEstimable(ContentBlock block) {
    if (block instanceof TextBlock
        || block instanceof ThinkingBlock
        || block instanceof ToolUseBlock) {
      return true;
    }
    if (block instanceof ToolResultBlock result) {
      return result.getOutput().stream().allMatch(this::textEstimable);
    }
    return false;
  }

  private String effectiveReasoningEffort(
      String boundEffort, GenerateOptions original, boolean compaction) {
    if (boundEffort == null) {
      return null;
    }
    if (compaction) {
      if (original != null && original.getReasoningEffort() != null) {
        return original.getReasoningEffort();
      }
      List<String> supportedEfforts =
          selections
              .currentProfile(lease)
              .map(ModelProfileView::effectiveSupportedEfforts)
              .orElse(List.of());
      return ModelReasoningEffortPolicy.compactionEffort(boundEffort, supportedEfforts);
    }
    return boundEffort;
  }

  private boolean sameSource(ModelRequestBinding binding, ThinkingBlock block) {
    return binding.contextSource() != null
        && block.getMetadata() != null
        && binding.contextSource().equals(block.getMetadata().get(PRIVATE_SOURCE_KEY));
  }

  private static ContentBlock tagThinkingBlock(ModelRequestBinding binding, ContentBlock block) {
    if (!(block instanceof ThinkingBlock thinking)) {
      return block;
    }
    Map<String, Object> metadata =
        thinking.getMetadata() == null ? new HashMap<>() : new HashMap<>(thinking.getMetadata());
    metadata.put(PRIVATE_SOURCE_KEY, binding.contextSource());
    return ThinkingBlock.builder().thinking(thinking.getThinking()).metadata(metadata).build();
  }

  private static Object privateReasoning(ThinkingBlock block) {
    if (block.getMetadata() != null) {
      Object encrypted = block.getMetadata().get(ModelStreamSupport.MD_REASONING_ENCRYPTED_CONTENT);
      if (encrypted != null) {
        return encrypted;
      }
    }
    return block;
  }

  private static ModelTokenUsage toModelUsage(ChatUsage usage) {
    if (usage == null) {
      return null;
    }
    return new ModelTokenUsage(
        usage.getInputTokens(), usage.getOutputTokens(), usage.getCachedTokens());
  }
}

package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy.GeminiThinkingMode;
import com.google.genai.types.Content;
import com.google.genai.types.GenerateContentConfig;
import com.google.genai.types.GenerateContentResponse;
import com.google.genai.types.ThinkingConfig;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.extensions.model.gemini.formatter.GeminiChatFormatter;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/** Gemini 工具结果保留结构化回执，图片作为同轮的原生图片输入发送，并原生适配 ThinkingConfig。 */
@RequiredArgsConstructor
final class GeminiVisualFormatter extends GeminiChatFormatter {
  /** 可选的单次请求观测，配置探测不绑定任务。 */
  private final ModelRequestObservation observation;

  /** 模型名称，用于区分 Gemini 3+/4+ thinkingLevel 与 Gemini 2.5 thinkingBudget 线协议。 */
  private final String modelName;

  /** 是否在支持思考的 Gemini 模型上请求思考摘要（includeThoughts）。 */
  private final boolean reasoningSummary;

  GeminiVisualFormatter(ModelRequestObservation observation) {
    this(observation, null, false);
  }

  @Override
  public void applyOptions(
      GenerateContentConfig.Builder configBuilder,
      GenerateOptions options,
      GenerateOptions defaultOptions) {
    super.applyOptions(configBuilder, options, defaultOptions);
    Integer explicitBudget = resolveThinkingBudget(options, defaultOptions);
    if (explicitBudget != null) {
      if (reasoningSummary && explicitBudget > 0) {
        ThinkingConfig explicitConfig =
            ThinkingConfig.builder().thinkingBudget(explicitBudget).includeThoughts(true).build();
        configBuilder.thinkingConfig(explicitConfig);
      }
      return;
    }
    GeminiThinkingMode mode = ModelReasoningEffortPolicy.geminiThinkingMode(modelName);
    if (mode == GeminiThinkingMode.UNSUPPORTED) {
      return;
    }
    String effectiveEffort = resolveReasoningEffort(options, defaultOptions);
    ThinkingConfig config = buildThinkingConfig(mode, effectiveEffort, reasoningSummary);
    if (config != null) {
      configBuilder.thinkingConfig(config);
    }
  }

  private static ThinkingConfig buildThinkingConfig(
      GeminiThinkingMode mode, String rawEffort, boolean includeSummary) {
    String effort =
        StringUtils.isBlank(rawEffort)
            ? null
            : ModelReasoningEffortPolicy.normalizeEffort(rawEffort);
    if (mode == GeminiThinkingMode.THINKING_LEVEL) {
      boolean hasLevel = effort != null && !ModelReasoningEffortPolicy.EFFORT_NONE.equals(effort);
      if (!hasLevel && !includeSummary) {
        return null;
      }
      ThinkingConfig.Builder builder = ThinkingConfig.builder();
      if (hasLevel) {
        builder.thinkingLevel(effort.toUpperCase(Locale.ROOT));
      }
      if (includeSummary) {
        builder.includeThoughts(true);
      }
      return builder.build();
    }
    if (mode == GeminiThinkingMode.THINKING_BUDGET) {
      Integer budget =
          effort == null ? null : ModelReasoningEffortPolicy.geminiThinkingBudget(effort);
      if (budget != null) {
        ThinkingConfig.Builder builder = ThinkingConfig.builder().thinkingBudget(budget);
        if (budget > 0 && includeSummary) {
          builder.includeThoughts(true);
        }
        return builder.build();
      }
      return includeSummary ? ThinkingConfig.builder().includeThoughts(true).build() : null;
    }
    return null;
  }

  private static Integer resolveThinkingBudget(
      GenerateOptions options, GenerateOptions defaultOptions) {
    if (options != null && options.getThinkingBudget() != null) {
      return options.getThinkingBudget();
    }
    return defaultOptions == null ? null : defaultOptions.getThinkingBudget();
  }

  private static String resolveReasoningEffort(
      GenerateOptions options, GenerateOptions defaultOptions) {
    if (options != null && options.getReasoningEffort() != null) {
      return options.getReasoningEffort();
    }
    return defaultOptions == null ? null : defaultOptions.getReasoningEffort();
  }

  @Override
  public ChatResponse parseResponse(GenerateContentResponse response, Instant startTime) {
    String finish =
        response
            .candidates()
            .filter(candidates -> !candidates.isEmpty())
            .flatMap(candidates -> candidates.getFirst().finishReason())
            .map(Object::toString)
            .orElseGet(() -> promptBlockReason(response));
    if (observation != null) {
      observation.acceptGemini(response, finish);
    }
    ChatResponse parsed = super.parseResponse(response, startTime);
    return parsed.getFinishReason() != null || finish == null
        ? parsed
        : new ChatResponse(
            parsed.getId(), parsed.getContent(), parsed.getUsage(), parsed.getMetadata(), finish);
  }

  private static String promptBlockReason(GenerateContentResponse response) {
    return response
        .promptFeedback()
        .flatMap(feedback -> feedback.blockReason())
        .map(Object::toString)
        .filter(
            reason ->
                !"BLOCKED_REASON_UNSPECIFIED".equals(reason)
                    && !"BLOCK_REASON_UNSPECIFIED".equals(reason))
        .orElse(null);
  }

  @Override
  protected List<Content> doFormat(List<Msg> messages) {
    List<Msg> projected = new ArrayList<>(messages.size());
    List<ContentBlock> visuals = new ArrayList<>();
    for (Msg message : messages) {
      if (message.getContent().stream().noneMatch(ToolResultBlock.class::isInstance)) {
        appendVisuals(projected, visuals);
        projected.add(message);
        continue;
      }
      List<ContentBlock> content = new ArrayList<>(message.getContent().size());
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ToolResultBlock result) {
          content.add(projectToolResult(result, visuals));
        } else {
          content.add(block);
        }
      }
      projected.add(message.withContent(content));
    }
    appendVisuals(projected, visuals);
    return super.doFormat(projected);
  }

  private static ToolResultBlock projectToolResult(
      ToolResultBlock result, List<ContentBlock> visuals) {
    List<ImageBlock> images =
        result.getOutput().stream()
            .filter(ImageBlock.class::isInstance)
            .map(ImageBlock.class::cast)
            .toList();
    if (images.isEmpty()) {
      return result;
    }
    TextBlock label = TextBlock.builder().text("工具 " + result.getName() + " 返回的图片（资料）").build();
    visuals.add(label);
    visuals.addAll(images);
    List<ContentBlock> remaining =
        result.getOutput().stream().filter(block -> !(block instanceof ImageBlock)).toList();
    return new ToolResultBlock(
        result.getId(), result.getName(), remaining, result.getMetadata(), result.getState());
  }

  private static void appendVisuals(List<Msg> projected, List<ContentBlock> visuals) {
    if (!visuals.isEmpty()) {
      // 并行工具的回执全部排在图片前，保持调用和回执的顺序。
      Msg images = Msg.builder().role(MsgRole.USER).content(List.copyOf(visuals)).build();
      projected.add(images);
      visuals.clear();
    }
  }
}

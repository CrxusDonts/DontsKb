package com.donts.backend.agent.infrastructure.engine.observability;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.model.ChatUsage;
import io.opentelemetry.api.trace.Span;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 将模型用量转换为 Langfuse 要求的互斥分桶（避免缓存命中与思考 Token 重复计费）及标准 GenAI 计数。
 */
public final class LangfuseUsageDetails {
  /** Langfuse 显式互斥用量 JSON 属性键。 */
  private static final String ATTR_USAGE_DETAILS = "langfuse.observation.usage_details";

  /** OpenTelemetry GenAI 总输入 Token 属性键。 */
  private static final String ATTR_GEN_AI_INPUT = "gen_ai.usage.input_tokens";

  /** OpenTelemetry GenAI 总输出 Token 属性键。 */
  private static final String ATTR_GEN_AI_OUTPUT = "gen_ai.usage.output_tokens";

  /** 总输入 Token（含缓存命中）。 */
  private final int totalInput;

  /** 总输出 Token（含推理思考）。 */
  private final int totalOutput;

  /** 缓存命中的输入 Token（总输入的子集）。 */
  private final int cachedInput;

  /** 推理思考的输出 Token（总输出的子集）。 */
  private final int reasoningOutput;

  /**
   * 模型调用的原始汇总用量，其中 {@code cachedInput} 为 {@code totalInput} 的子集，
   * {@code reasoningOutput} 为 {@code totalOutput} 的子集。
   *
   * @param totalInput 输入总 Token 数
   * @param totalOutput 输出总 Token 数
   * @param cachedInput 缓存命中输入 Token 数，可为空
   * @param reasoningOutput 推理思考输出 Token 数，可为空
   */
  public record TokenBreakdown(
      Integer totalInput, Integer totalOutput, Integer cachedInput, Integer reasoningOutput) {}

  private LangfuseUsageDetails(
      int totalInput, int totalOutput, int cachedInput, int reasoningOutput) {
    this.totalInput = Math.max(0, totalInput);
    this.totalOutput = Math.max(0, totalOutput);
    this.cachedInput = Math.min(this.totalInput, Math.max(0, cachedInput));
    this.reasoningOutput = Math.min(this.totalOutput, Math.max(0, reasoningOutput));
  }

  /**
   * 从 AgentScope {@link ChatUsage} 构造互斥用量模型。
   *
   * @param usage 框架返回的用量对象，可为空
   * @return 有效用量对象，缺少正数统计时返回 null
   */
  public static LangfuseUsageDetails fromChatUsage(ChatUsage usage) {
    if (usage == null) {
      return null;
    }
    if (usage.getInputTokens() <= 0 && usage.getOutputTokens() <= 0) {
      return null;
    }
    return new LangfuseUsageDetails(
        usage.getInputTokens(),
        usage.getOutputTokens(),
        usage.getCachedTokens(),
        usage.getReasoningTokens());
  }

  /**
   * 从原始提供商汇总分项构造互斥用量模型。
   *
   * @param breakdown 原始用量汇总，可为空
   * @return 有效用量对象，缺失输入/输出统计时返回 null
   */
  public static LangfuseUsageDetails fromBreakdown(TokenBreakdown breakdown) {
    if (breakdown == null || (breakdown.totalInput() == null && breakdown.totalOutput() == null)) {
      return null;
    }
    int input = breakdown.totalInput() == null ? 0 : breakdown.totalInput();
    int output = breakdown.totalOutput() == null ? 0 : breakdown.totalOutput();
    if (input <= 0 && output <= 0) {
      return null;
    }
    int cached = breakdown.cachedInput() == null ? 0 : breakdown.cachedInput();
    int reasoning = breakdown.reasoningOutput() == null ? 0 : breakdown.reasoningOutput();
    return new LangfuseUsageDetails(input, output, cached, reasoning);
  }

  /**
   * 将互斥分桶与总计属性写入目标 Generation Span。
   *
   * @param span 目标 Span
   */
  public void applyTo(Span span) {
    if (span == null) {
      return;
    }
    int uncachedInput = totalInput - cachedInput;
    int nonReasoningOutput = totalOutput - reasoningOutput;
    Map<String, Integer> buckets = new LinkedHashMap<>();
    buckets.put("input", uncachedInput);
    if (cachedInput > 0) {
      buckets.put("input_cache_read", cachedInput);
    }
    buckets.put("output", nonReasoningOutput);
    if (reasoningOutput > 0) {
      buckets.put("output_reasoning", reasoningOutput);
    }
    buckets.put("total", totalInput + totalOutput);
    span.setAttribute(ATTR_USAGE_DETAILS, JsonUtils.toJson(buckets));
    span.setAttribute(ATTR_GEN_AI_INPUT, (long) totalInput);
    span.setAttribute(ATTR_GEN_AI_OUTPUT, (long) totalOutput);
  }
}

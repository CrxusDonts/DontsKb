package com.donts.backend.agent.infrastructure.engine.observability;

import java.util.Map;
import java.util.function.Supplier;
import lombok.Builder;

/**
 * 单次模型生成调用（Generation Span）的追踪上下文。
 *
 * @param modelName 真实请求的模型名称（如 gemini-2.5-pro / gpt-5.4）
 * @param apiStyle 模型传输协议标识（gemini / responses）
 * @param requestId 可选服务端模型请求唯一标识
 * @param responseModelSupplier 可选回调，用于在响应结束后读取上游实际返回的模型版本号
 * @param usageSupplier 可选回调，用于在响应结束后读取上游精确用量分项（优先于框架 ChatUsage）
 * @param metadata 可选附加业务元数据（如 delegated / compaction / task_id）
 */
@Builder
public record ModelCallTraceContext(
    String modelName,
    String apiStyle,
    String requestId,
    Supplier<String> responseModelSupplier,
    Supplier<LangfuseUsageDetails.TokenBreakdown> usageSupplier,
    Map<String, Object> metadata) {}

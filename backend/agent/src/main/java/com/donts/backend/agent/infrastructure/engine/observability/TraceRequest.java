package com.donts.backend.agent.infrastructure.engine.observability;

import java.util.Map;
import lombok.Builder;

/**
 * 创建 Langfuse 业务根 Span 或子 Span 的不可变参数对象。
 *
 * @param spanName OTel Span 名称
 * @param traceName 可选 Langfuse Trace 名称（仅根 Span 写入）
 * @param observationType Langfuse 观察类型（如 agent / span / tool）
 * @param sessionId 可选会话聚合标识（映射到 langfuse.session.id）
 * @param userId 可选账号归属标识（映射到 langfuse.user.id）
 * @param input 可选完整输入载荷（字符串直接写入，对象序列化为 JSON）
 * @param metadata 可选平铺业务元数据键值对（严禁包含凭据）
 */
@Builder
public record TraceRequest(
    String spanName,
    String traceName,
    String observationType,
    String sessionId,
    String userId,
    Object input,
    Map<String, Object> metadata) {}

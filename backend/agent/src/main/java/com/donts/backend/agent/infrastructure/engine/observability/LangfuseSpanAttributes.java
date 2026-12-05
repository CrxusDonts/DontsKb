package com.donts.backend.agent.infrastructure.engine.observability;

import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * Langfuse OpenTelemetry Span 的通用属性写入与载荷格式化辅助。
 *
 * <p>集中负责会话/用户/环境标签、业务元数据映射、输入输出载荷序列化及终态级别与状态码回写。
 */
final class LangfuseSpanAttributes {
  /**
   * Langfuse 会话聚合键。
   */
  private static final String ATTR_SESSION_ID = "langfuse.session.id";

  /**
   * Langfuse 用户归属键。
   */
  private static final String ATTR_USER_ID = "langfuse.user.id";

  /**
   * Langfuse Trace 名称键。
   */
  private static final String ATTR_TRACE_NAME = "langfuse.trace.name";

  /**
   * Langfuse 环境标识键。
   */
  private static final String ATTR_ENVIRONMENT = "langfuse.environment";

  private LangfuseSpanAttributes() {}

  /**
   * 将业务请求描述与环境标识写入新创建的 Span。
   *
   * @param span 目标 Span
   * @param request 追踪请求描述
   * @param environment 可选环境标识
   */
  static void applyTraceRequest(Span span, TraceRequest request, String environment) {
    if (StringUtils.isNotBlank(request.observationType())) {
      span.setAttribute(AgentTracer.ATTR_OBS_TYPE, request.observationType());
    }
    if (StringUtils.isNotBlank(request.traceName())) {
      span.setAttribute(ATTR_TRACE_NAME, request.traceName());
    }
    if (StringUtils.isNotBlank(request.sessionId())) {
      span.setAttribute(ATTR_SESSION_ID, request.sessionId());
    }
    if (StringUtils.isNotBlank(request.userId())) {
      span.setAttribute(ATTR_USER_ID, request.userId());
    }
    applyEnvironment(span, environment);
    if (request.input() != null) {
      span.setAttribute(AgentTracer.ATTR_OBS_INPUT, formatPayload(request.input()));
    }
    applyMetadata(span, request.metadata());
  }

  /**
   * 将正常或受控结束时的输出、观察级别与状态码写入目标 Span。
   *
   * @param span 目标 Span
   * @param output 可选输出载荷
   * @param level 可选观察级别（缺省为 DEFAULT）
   * @param statusMessage 可选状态说明
   */
  static void applyFinish(Span span, Object output, String level, String statusMessage) {
    if (output != null) {
      span.setAttribute(AgentTracer.ATTR_OBS_OUTPUT, formatPayload(output));
    }
    String effectiveLevel = StringUtils.isNotBlank(level) ? level : AgentTracer.LEVEL_DEFAULT;
    span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, effectiveLevel);
    if (StringUtils.isNotBlank(statusMessage)) {
      span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, statusMessage);
    }
    if (AgentTracer.LEVEL_ERROR.equals(effectiveLevel)) {
      span.setStatus(
          StatusCode.ERROR, StringUtils.isNotBlank(statusMessage) ? statusMessage : "error");
    } else {
      span.setStatus(StatusCode.OK);
    }
  }

  /**
   * 当环境标识非空白时写入 {@code langfuse.environment} 属性。
   *
   * @param span 目标 Span
   * @param environment 可选环境标识
   */
  static void applyEnvironment(Span span, String environment) {
    if (StringUtils.isNotBlank(environment)) {
      span.setAttribute(ATTR_ENVIRONMENT, environment);
    }
  }

  /**
   * 将结构化元数据映射展开写入 {@code langfuse.observation.metadata.*} 属性。
   *
   * @param span 目标 Span
   * @param metadata 可选元数据映射
   */
  static void applyMetadata(Span span, Map<String, Object> metadata) {
    if (CollectionUtils.isEmpty(metadata)) {
      return;
    }
    for (Map.Entry<String, Object> entry : metadata.entrySet()) {
      if (entry.getKey() == null || entry.getValue() == null) {
        continue;
      }
      String key = AgentTracer.ATTR_OBS_META_PREFIX + entry.getKey();
      Object value = entry.getValue();
      if (value instanceof Boolean boolVal) {
        span.setAttribute(key, boolVal);
      } else if (value instanceof Integer intVal) {
        span.setAttribute(key, intVal.longValue());
      } else if (value instanceof Long longVal) {
        span.setAttribute(key, longVal);
      } else if (value instanceof Double doubleVal) {
        span.setAttribute(key, doubleVal);
      } else {
        span.setAttribute(key, String.valueOf(value));
      }
    }
  }

  private static String formatPayload(Object payload) {
    if (payload instanceof String text) {
      return text;
    }
    return LangfusePayloadSerializer.serializeJson(payload);
  }
}

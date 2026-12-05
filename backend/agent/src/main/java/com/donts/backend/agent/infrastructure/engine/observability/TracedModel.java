package com.donts.backend.agent.infrastructure.engine.observability;

import io.agentscope.core.message.Msg;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import reactor.core.publisher.Flux;

/**
 * 面向独立 ReActAgent 调用点（如收集卡片联网理解）的受控 Model 追踪装饰器；
 * 仅在完成底层协议判定与流包装后再挂载，避免屏蔽 {@code instanceof GeminiChatModel} 等检查。
 */
final class TracedModel implements Model {
  /** 被装饰的底层模型实例。 */
  private final Model delegate;

  /** 统一追踪门面。 */
  private final AgentTracer tracer;

  /** 当前模型调用的追踪上下文。 */
  private final ModelCallTraceContext context;

  TracedModel(Model delegate, AgentTracer tracer, ModelCallTraceContext context) {
    this.delegate = delegate;
    this.tracer = tracer;
    this.context = context;
  }

  @Override
  public Flux<ChatResponse> stream(
      List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
    return tracer.traceModelStream(
        context, messages, tools, options, delegate.stream(messages, tools, options));
  }

  @Override
  public String getModelName() {
    return delegate.getModelName();
  }

  @Override
  public int getContextWindowSize() {
    return delegate.getContextWindowSize();
  }

  @Override
  public boolean supportsNativeStructuredOutput() {
    return delegate.supportsNativeStructuredOutput();
  }

  @Override
  public boolean supportsNativeStructuredOutputWithTools() {
    return delegate.supportsNativeStructuredOutputWithTools();
  }

  @Override
  public boolean supportsToolChoiceSpecific() {
    return delegate.supportsToolChoiceSpecific();
  }
}

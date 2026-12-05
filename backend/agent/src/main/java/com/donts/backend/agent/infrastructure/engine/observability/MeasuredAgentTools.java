package com.donts.backend.agent.infrastructure.engine.observability;

import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.permission.PermissionDecision;
import io.agentscope.core.permission.PermissionRule;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.opentelemetry.context.Context;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import reactor.core.publisher.Mono;

/**
 * 为直接注册到 AgentScope 的工具添加单工具真实毫秒耗时埋点，
 * 完整保留 {@link ToolBase} 的并发安全、只读与权限回调元信息，并按 {@code callId} 精准写入对应工具 Span。
 */
public final class MeasuredAgentTools {
  private MeasuredAgentTools() {}

  /**
   * 包装任意 {@link AgentTool}，在每次执行收口时将单工具真实耗时上报给 {@link AgentTracer}。
   *
   * @param delegate 原始工具实例，可为空
   * @return 带耗时埋点的包装工具；入参为空时返回 {@code null}
   */
  public static AgentTool wrap(AgentTool delegate) {
    if (delegate == null) {
      return null;
    }
    if (delegate instanceof ToolBase base) {
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(base.getName())
              .description(base.getDescription())
              .inputSchema(base.getParameters())
              .readOnly(base.isReadOnly())
              .concurrencySafe(base.isConcurrencySafe())
              .externalTool(base.isExternalTool())
              .stateInjected(base.isStateInjected())
              .returnDirect(base.isReturnDirect());
      if (base.isMcp()) {
        definition.mcp(base.getMcpName());
      }
      return new ToolBase(definition) {
        @Override
        public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
          return wrapTimedCall(base, param);
        }

        @Override
        public Mono<PermissionDecision> checkPermissions(
            Map<String, Object> input, PermissionContextState state) {
          return base.checkPermissions(input, state);
        }

        @Override
        public boolean matchRule(String ruleContent, Map<String, Object> input) {
          return base.matchRule(ruleContent, input);
        }

        @Override
        public List<PermissionRule> generateSuggestions(Map<String, Object> input) {
          return base.generateSuggestions(input);
        }
      };
    }
    return new AgentTool() {
      @Override
      public String getName() {
        return delegate.getName();
      }

      @Override
      public String getDescription() {
        return delegate.getDescription();
      }

      @Override
      public Map<String, Object> getParameters() {
        return delegate.getParameters();
      }

      @Override
      public Boolean getStrict() {
        return delegate.getStrict();
      }

      @Override
      public Map<String, Object> getOutputSchema() {
        return delegate.getOutputSchema();
      }

      @Override
      public boolean isReadOnly() {
        return delegate.isReadOnly();
      }

      @Override
      public boolean isTimeoutManaged() {
        return delegate.isTimeoutManaged();
      }

      @Override
      public boolean isReturnDirect() {
        return delegate.isReturnDirect();
      }

      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return wrapTimedCall(delegate, param);
      }
    };
  }

  private static Mono<ToolResultBlock> wrapTimedCall(AgentTool delegate, ToolCallParam param) {
    return Mono.deferContextual(
        ctxView -> {
          Context otelContext = AgentTracer.resolveOtelContext(ctxView);
          long startedNanos = System.nanoTime();
          String callId =
              param == null || param.getToolUseBlock() == null
                  ? null
                  : param.getToolUseBlock().getId();
          try {
            return delegate
                .callAsync(param)
                .doFinally(
                    ignored -> {
                      long actualMs =
                          Math.max(
                              0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos));
                      AgentTracer.recordToolActualDuration(otelContext, callId, actualMs);
                    });
          } catch (RuntimeException | Error ex) {
            long actualMs =
                Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos));
            AgentTracer.recordToolActualDuration(otelContext, callId, actualMs);
            throw ex;
          }
        });
  }
}

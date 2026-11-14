package com.donts.backend.agent.infrastructure.mcp.transport;

import io.modelcontextprotocol.json.TypeRef;
import io.modelcontextprotocol.spec.McpClientTransport;
import io.modelcontextprotocol.spec.McpSchema;
import io.modelcontextprotocol.spec.McpSchema.JSONRPCMessage;
import io.modelcontextprotocol.spec.McpSchema.JSONRPCNotification;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Mono;

/**
 * 产品目录只由显式探测更新；阻止SDK收到变更通知后隐式执行无界全量发现。
 */
@RequiredArgsConstructor
public final class ExplicitCatalogMcpTransport implements McpClientTransport {
  /**
   * SDK会据此自动发现目录的通知；产品只接受显式工具目录探测。
   */
  private static final Set<String> IMPLICIT_DISCOVERY_NOTIFICATIONS =
      Set.of(
          McpSchema.METHOD_NOTIFICATION_TOOLS_LIST_CHANGED,
          McpSchema.METHOD_NOTIFICATION_RESOURCES_LIST_CHANGED,
          McpSchema.METHOD_NOTIFICATION_PROMPTS_LIST_CHANGED);

  /**
   * 保留原生HTTP传输的会话、协议版本、取消和关闭行为。
   */
  private final McpClientTransport delegate;

  @Override
  public Mono<Void> connect(Function<Mono<JSONRPCMessage>, Mono<JSONRPCMessage>> handler) {
    return delegate.connect(
        message ->
            message.flatMap(
                value -> {
                  if (value instanceof JSONRPCNotification notification
                      && IMPLICIT_DISCOVERY_NOTIFICATIONS.contains(notification.method())) {
                    return Mono.empty();
                  }
                  return handler.apply(Mono.just(value));
                }));
  }

  @Override
  public void setExceptionHandler(Consumer<Throwable> handler) {
    delegate.setExceptionHandler(handler);
  }

  @Override
  public Mono<Void> closeGracefully() {
    return delegate.closeGracefully();
  }

  @Override
  public void close() {
    delegate.close();
  }

  @Override
  public Mono<Void> sendMessage(JSONRPCMessage message) {
    return delegate.sendMessage(message);
  }

  @Override
  public <T> T unmarshalFrom(Object value, TypeRef<T> type) {
    return delegate.unmarshalFrom(value, type);
  }

  @Override
  public List<String> protocolVersions() {
    return delegate.protocolVersions();
  }
}

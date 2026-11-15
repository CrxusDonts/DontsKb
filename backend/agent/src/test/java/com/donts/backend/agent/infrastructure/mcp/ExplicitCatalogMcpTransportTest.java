package com.donts.backend.agent.infrastructure.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.infrastructure.mcp.transport.ExplicitCatalogMcpTransport;
import io.modelcontextprotocol.spec.McpClientTransport;
import io.modelcontextprotocol.spec.McpSchema.JSONRPCMessage;
import io.modelcontextprotocol.spec.McpSchema.JSONRPCNotification;
import io.modelcontextprotocol.spec.McpSchema.JSONRPCResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

class ExplicitCatalogMcpTransportTest {
  @Test
  void directoryNotificationsCannotReachNativeAutoDiscoveryButResponsesAndProgressStillDo() {
    List<JSONRPCMessage> received = new ArrayList<>();
    JSONRPCMessage progress =
        new JSONRPCNotification("2.0", "notifications/progress", Map.of("progress", 1));
    JSONRPCMessage response =
        new JSONRPCResponse("2.0", "request", Map.of("content", List.of()), null);
    List<JSONRPCMessage> incoming =
        List.of(
            new JSONRPCNotification("2.0", "notifications/tools/list_changed", null),
            new JSONRPCNotification("2.0", "notifications/resources/list_changed", null),
            new JSONRPCNotification("2.0", "notifications/prompts/list_changed", null),
            progress,
            response);
    McpClientTransport delegate = mock(McpClientTransport.class);
    when(delegate.connect(any()))
        .thenAnswer(
            invocation -> {
              Function<Mono<JSONRPCMessage>, Mono<JSONRPCMessage>> handler =
                  invocation.getArgument(0);
              return Flux.fromIterable(incoming)
                  .concatMap(value -> handler.apply(Mono.just(value)))
                  .then();
            });
    ExplicitCatalogMcpTransport transport = new ExplicitCatalogMcpTransport(delegate);
    transport.connect(message -> message.doOnNext(received::add)).block(Duration.ofSeconds(1));
    assertThat(received).containsExactly(progress, response);
  }
}

package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.model.*;
import io.agentscope.core.message.*;
import io.agentscope.core.model.transport.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class ModelNetworkBoundaryTest {
  @Test
  void literalPrivateEndpointIsRejectedBeforeAnyAuthorizedHttpDispatch() {
    var p = new AgentModelProperties();
    p.setEnabled(true);
    var settings = mock(ModelSettings.class);
    var config =
        ModelConfiguration.builder()
            .id("private-version")
            .ownerId("owner")
            .revision(1)
            .baseUrl("https://169.254.169.254/v1")
            .modelName("m")
            .enabled(true)
            .credential("encrypted")
            .build();
    when(settings.pinned("owner", config.id())).thenReturn(Optional.of(config));
    when(settings.key(config)).thenReturn("synthetic-key");
    var dispatched = new AtomicInteger();
    // 测试中也拒绝访问元数据地址，防止回归时连接真实基础设施。
    var client =
        new okhttp3.OkHttpClient.Builder()
            .addInterceptor(
                chain -> {
                  dispatched.incrementAndGet();
                  throw new java.io.IOException("synthetic no-dispatch boundary");
                })
            .build();
    var transport = new OkHttpTransport(client, HttpTransportConfig.defaults());
    try (var factory = new AgentModelFactory(p, transport, settings)) {
      var lease =
          ExecutionLease.builder()
              .ownerId("owner")
              .modelId(config.id())
              .modelVersion(config.id())
              .build();
      assertThatThrownBy(
              () ->
                  factory.create(lease).stream(
                          List.of(Msg.builder().role(MsgRole.USER).textContent("x").build()),
                          List.of(),
                          null)
                      .collectList()
                      .block(Duration.ofSeconds(5)))
          .isInstanceOf(RuntimeException.class);
      assertThat(dispatched).hasValue(0);
    } finally {
      transport.close();
    }
  }
}

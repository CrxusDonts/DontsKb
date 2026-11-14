package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxLeaseWatch;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;

class SandboxLeaseWatchTest {
  @Test
  void initializationCanBlockWhileLeaseContinuesBeingChecked() throws Exception {
    var renewed = new CountDownLatch(2);
    try (var watch =
        new SandboxLeaseWatch(
            () -> {
              renewed.countDown();
              return true;
            })) {
      assertThat(renewed.await(5, TimeUnit.SECONDS)).isTrue();
    }
  }
}

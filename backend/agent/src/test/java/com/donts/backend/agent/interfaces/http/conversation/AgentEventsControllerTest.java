package com.donts.backend.agent.interfaces.http.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.agent.application.conversation.port.ConversationEventObserver;
import com.donts.backend.agent.application.conversation.port.ConversationEventObserver.Subscription;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class AgentEventsControllerTest {
  @Test
  void eventsSetsAntiBufferingHeadersAndFlushesImmediateHeartbeatWhenIdle() throws Exception {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore store = mock(ConversationStore.class);
    ConversationEventObserver observer = mock(ConversationEventObserver.class);
    SessionReference session = new SessionReference("owner-1", "digest-1");
    when(identity.capture()).thenReturn(session);
    AtomicBoolean active = new AtomicBoolean(true);
    when(identity.isActive(session)).thenAnswer(inv -> active.get());
    when(store.events("owner-1", "conv-1", 5L)).thenReturn(List.of());

    CountDownLatch awaited = new CountDownLatch(1);
    Subscription subscription =
        new Subscription() {
          @Override
          public boolean await(Duration timeout) throws InterruptedException {
            awaited.countDown();
            active.set(false);
            return false;
          }

          @Override
          public void close() {}
        };
    when(observer.register("conv-1")).thenReturn(subscription);

    AgentEventsController controller = new AgentEventsController(identity, store, observer);
    var mvc = MockMvcBuilders.standaloneSetup(controller).build();

    long startNanos = System.nanoTime();
    MvcResult pending =
        mvc.perform(get("/api/v1/agent/conversations/conv-1/events").param("after", "5"))
            .andExpect(request().asyncStarted())
            .andReturn();
    assertThat(awaited.await(3, TimeUnit.SECONDS)).isTrue();
    MvcResult completed =
        mvc.perform(asyncDispatch(pending)).andExpect(status().isOk()).andReturn();
    long elapsedMillis = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNanos);

    assertThat(completed.getResponse().getHeader("Cache-Control"))
        .isEqualTo("no-cache, no-transform");
    assertThat(completed.getResponse().getHeader("X-Accel-Buffering")).isEqualTo("no");
    assertThat(completed.getResponse().getContentAsString())
        .contains("event:heartbeat")
        .contains("{\"sequence\":5}");
    assertThat(elapsedMillis).isLessThan(3000L);
    // 初始连接只查询一次事件流，不再在首帧前重复查询。
    verify(store, times(1)).events("owner-1", "conv-1", 5L);
  }

  @Test
  void eventsReleasesObserverPermitWhenSubscriptionRegistrationThrows() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore store = mock(ConversationStore.class);
    ConversationEventObserver observer = mock(ConversationEventObserver.class);
    SessionReference session = new SessionReference("owner-1", "digest-1");
    when(identity.capture()).thenReturn(session);
    when(observer.register("conv-1")).thenThrow(new IllegalStateException("observer boom"));

    AgentEventsController controller = new AgentEventsController(identity, store, observer);
    jakarta.servlet.http.HttpServletResponse response =
        mock(jakarta.servlet.http.HttpServletResponse.class);

    // 连续失败 70 次（大于 MAX_CONCURRENT_OBSERVERS=64），每次均须释放信号量许可而不触发 429 RATE_LIMITED。
    for (int i = 0; i < 70; i++) {
      assertThatThrownBy(() -> controller.events("conv-1", 0L, response))
          .isInstanceOf(IllegalStateException.class)
          .hasMessage("observer boom");
    }
  }
}

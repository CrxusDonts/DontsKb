package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.infrastructure.engine.LeaseStream;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.Msg;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class NativeTaskResultTest {
  @Test
  void explicitIncompleteProviderResultCannotCompleteProductTask() {
    var stream = mock(LeaseStream.class, CALLS_REAL_METHODS);
    var output = new AtomicReference<String>();
    var event =
        new AgentResultEvent(
            Msg.builder()
                .textContent("partial")
                .metadata(Map.of("openai.response.status", "incomplete"))
                .build());
    assertThatThrownBy(
            () ->
                ReflectionTestUtils.invokeMethod(
                    stream,
                    "consume",
                    event,
                    mock(RunInput.class),
                    mock(RunControl.class),
                    mock(StreamSink.class),
                    output,
                    new StringBuilder(),
                    new AtomicReference<EngineRunResult>(),
                    new AtomicBoolean(),
                    new AtomicBoolean()))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("Provider result is not completed");
    assertThat(output.get()).isNull();
  }

  @Test
  void officialCompletedResultIsAcceptedWithoutFinishReasonTranslation() {
    var stream = mock(LeaseStream.class, CALLS_REAL_METHODS);
    var output = new AtomicReference<String>();
    var event =
        new AgentResultEvent(
            Msg.builder()
                .textContent("complete")
                .metadata(Map.of("openai.response.status", "completed"))
                .build());
    ReflectionTestUtils.invokeMethod(
        stream,
        "consume",
        event,
        mock(RunInput.class),
        mock(RunControl.class),
        mock(StreamSink.class),
        output,
        new StringBuilder(),
        new AtomicReference<EngineRunResult>(),
        new AtomicBoolean(),
        new AtomicBoolean());
    assertThat(output).hasValue("complete");
  }
}

package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.SandboxCommands;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommand;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.error.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class SandboxCommandReplayTest {
  @Test
  void unknownDispatchIsNeverRepeatedAndKnownResponseReplaysExactOriginalResult() {
    var tasks = mock(TaskStore.class);
    var store = mock(SandboxCommandStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var current = new AtomicReference<SandboxCommand>();
    when(store.find(any(), any(), anyLong(), any()))
        .thenAnswer(c -> Optional.ofNullable(current.get()));
    doAnswer(
            c -> {
              current.set(c.getArgument(2));
              return null;
            })
        .when(store)
        .insert(any(), any(), any());
    doAnswer(
            c -> {
              current.set(c.getArgument(2));
              return null;
            })
        .when(store)
        .save(any(), any(), any());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var commands = new SandboxCommands(tasks, store);
    assertThat(commands.begin(lease, "sandbox", "call", "hash").state()).isEqualTo("dispatched");
    assertThatThrownBy(() -> commands.begin(lease, "sandbox", "call", "hash"))
        .isInstanceOf(RuntimeException.class);
    verify(store, times(1)).insert(any(), any(), any());
    commands.finish(
        lease,
        "sandbox",
        SandboxCommand.builder()
            .callId("call")
            .inputHash("hash")
            .state("succeeded")
            .exitCode(0)
            .stdout("original-result")
            .stderr("")
            .build());
    assertThat(commands.begin(lease, "sandbox", "call", "hash").stdout())
        .isEqualTo("original-result");
    assertThatThrownBy(() -> commands.begin(lease, "sandbox", "call", "different"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void fenceFailureBeforeDispatchDoesNotCreateUnknownOperation() {
    var tasks = mock(TaskStore.class);
    var store = mock(SandboxCommandStore.class);
    when(tasks.fenced(any(), any())).thenThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST));
    var commands = new SandboxCommands(tasks, store);
    assertThatThrownBy(
            () -> commands.begin(ExecutionLease.builder().build(), "sandbox", "call", "hash"))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(store);
  }
}

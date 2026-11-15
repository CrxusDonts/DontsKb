package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.TavilyResearch;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class TavilyToolsTest {
  final TavilyGateway gateway = mock(TavilyGateway.class);
  final TavilyResearch research = mock(TavilyResearch.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final TaskStore tasks = mock(TaskStore.class);
  final TavilyTools tools =
      new TavilyTools(gateway, research, materials, tasks, Schedulers.immediate());
  final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .taskId("task")
          .runId("run")
          .goalRevision(1)
          .kind(TaskKind.AGENT)
          .build();

  @BeforeEach
  void setup() {
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(materials.external(eq(lease), anyString(), anyString(), anyString(), anyString()))
        .thenAnswer(
            i -> {
              MaterialView metadata =
                  MaterialView.builder()
                      .id(i.getArgument(1))
                      .title(i.getArgument(3))
                      .externalSource(i.getArgument(2))
                      .characters(((String) i.getArgument(4)).length())
                      .build();
              return new MaterialContent(metadata, i.getArgument(4), null);
            });
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    Toolkit toolkit = tools.toolkit(lease, () -> true);
    ToolUseBlock use = ToolUseBlock.builder().id("call").name(name).input(input).build();
    ToolCallParam params = ToolCallParam.builder().toolUseBlock(use).input(input).build();
    return toolkit.getTool(name).callAsync(params).block();
  }

  @Test
  void missingKeyDoesNotAdvertiseAnyTavilyCapability() {
    assertThat(tools.toolkit(lease, () -> true).getToolNames()).isEmpty();
    when(gateway.available(any(), any())).thenReturn(true);
    assertThat(tools.toolkit(lease, () -> true).getToolNames())
        .containsExactlyInAnyOrderElementsOf(TavilyOperation.NAMES);
  }

  @Test
  void successfulReadIsFrozenAsOwnerTaskEvidenceAndReturnedWithItsCitationIdentity() {
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", "source evidence"));
    ToolResultBlock result = call("tavily_search", Map.of("query", "Java 25"));
    assertThat(result.getOutput().toString()).contains("source evidence", "materialId");
    verify(materials)
        .external(
            eq(lease), anyString(), startsWith("tavily:"), anyString(), eq("source evidence"));
  }

  @Test
  void leaseFailurePreventsSendingAnyInformationToTheProvider() {
    when(gateway.available(any(), any())).thenReturn(true);
    doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST)).when(tasks).fenced(any(), any());
    assertThatThrownBy(() -> call("tavily_search", Map.of("query", "private question")))
        .isInstanceOf(BusinessException.class);
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void unknownArgumentsCannotInjectAProviderEndpointOrASecret() {
    when(gateway.available(any(), any())).thenReturn(true);
    ToolResultBlock result =
        call("tavily_search", Map.of("query", "q", "endpoint", "http://localhost/"));
    assertThat(result.getOutput().toString()).contains("invalid_input");
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void lostLeaseAfterProviderResponseCannotPublishEvidence() {
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenAnswer(
            i -> {
              doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST))
                  .when(tasks)
                  .fenced(any(), any());
              return new TavilyResponse(null, "completed", "should not publish");
            });
    assertThatThrownBy(() -> call("tavily_search", Map.of("query", "q")))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(materials);
  }
}

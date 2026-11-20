package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.FencedTaskMaterials;
import com.donts.backend.agent.application.task.port.TaskExecutionContext;
import com.donts.backend.agent.application.tavily.TavilyResearch;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class CaptureExtractTest {
  final TavilyGateway gateway = mock(TavilyGateway.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final FencedTaskMaterials tasks = mock(FencedTaskMaterials.class);
  final TaskExecutionContext execution = mock(TaskExecutionContext.class);
  final TavilyTools tavily =
      new TavilyTools(
          gateway, mock(TavilyResearch.class), materials, tasks, Schedulers.immediate());
  final ExecutionLease lease = ExecutionLease.builder().ownerId("owner").taskId("task").build();
  final String url = "https://example.com/article";

  @Test
  void successfulExtractionIsFrozenAndReusedWithoutSecondRequest() {
    String evidence =
        "{\"sources\":[{\"url\":\"https://example.com/article\",\"content\":\"正文\"}],\"limitations\":[]}";
    MaterialContent material = mock(MaterialContent.class);
    when(tasks.material(eq(lease), startsWith("tavily:extract:capture:")))
        .thenReturn(Optional.empty(), Optional.of(material));
    when(gateway.available("owner", "task")).thenReturn(true);
    when(gateway.execute(eq("owner"), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", evidence));
    when(materials.webpage(
            eq(lease),
            anyString(),
            startsWith("tavily:extract:capture:"),
            anyString(),
            eq(evidence),
            argThat(
                card ->
                    card != null
                        && card.kind()
                            == com.donts.backend.agent.application.material.dto.MaterialCardKind
                                .WEB_PAGE
                        && "example.com".equals(card.subtitle())
                        && "https://example.com/article".equals(card.url()))))
        .thenReturn(material);
    when(materials.content("owner", material)).thenReturn(evidence);
    assertEquals(evidence, tavily.captureExtract(lease, url, () -> true, execution).orElseThrow());
    assertEquals(evidence, tavily.captureExtract(lease, url, () -> true, execution).orElseThrow());
    verify(gateway, times(1)).execute(eq("owner"), any(), any(), any(), any());
    verify(execution, times(1))
        .reserveTool(
            eq(lease), eq("tavily_extract"), anyString(), anyString(), eq(false), eq(false));
    verify(execution)
        .toolExecution(eq(lease), argThat(detail -> "completed".equals(detail.item().status())));
  }

  @Test
  void emptyExtractIsNotFrozenAsEvidence() {
    when(gateway.available("owner", "task")).thenReturn(true);
    when(gateway.execute(eq("owner"), any(), any(), any(), any()))
        .thenReturn(
            new TavilyResponse(
                null, "completed", "{\"sources\":[{\"content\":\" \"}],\"limitations\":[]}"));
    assertThrows(
        TavilyCallException.class, () -> tavily.captureExtract(lease, url, () -> true, execution));
    verifyNoInteractions(materials);
    verify(execution)
        .toolExecution(
            eq(lease), argThat(detail -> "empty_content".equals(detail.item().errorCode())));
  }
}

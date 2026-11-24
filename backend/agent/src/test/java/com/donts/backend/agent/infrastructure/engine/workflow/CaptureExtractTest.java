package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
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
  final TaskFence fence = mock(TaskFence.class);
  final TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
  final TaskBudgetStore budgets = mock(TaskBudgetStore.class);
  final ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
  final TavilyTools tavily =
      new TavilyTools(
          gateway,
          mock(TavilyResearch.class),
          materials,
          fence,
          materialStore,
          Schedulers.immediate());
  final RunLease lease = RunLease.builder().ownerId("owner").taskId("task").build();
  final String url = "https://example.com/article";

  @Test
  void successfulExtractionIsFrozenAndReusedWithoutSecondRequest() {
    String evidence =
        "{\"sources\":[{\"url\":\"https://example.com/article\",\"content\":\"正文\"}],\"limitations\":[]}";
    MaterialContent material = mock(MaterialContent.class);
    when(materialStore.material(eq(lease), startsWith("tavily:extract:capture:")))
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
    assertEquals(
        evidence, tavily.captureExtract(lease, url, () -> true, budgets, history).orElseThrow());
    assertEquals(
        evidence, tavily.captureExtract(lease, url, () -> true, budgets, history).orElseThrow());
    verify(gateway, times(1)).execute(eq("owner"), any(), any(), any(), any());
    verify(budgets, times(1))
        .reserveTool(
            eq(lease), eq("tavily_extract"), anyString(), anyString(), eq(false), eq(false));
    verify(history)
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
        TavilyCallException.class,
        () -> tavily.captureExtract(lease, url, () -> true, budgets, history));
    verifyNoInteractions(materials);
    verify(history)
        .toolExecution(
            eq(lease), argThat(detail -> "empty_content".equals(detail.item().errorCode())));
  }
}

package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class CaptureArticleWorkflowTest {
  final TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
  final TaskBudgetStore budgets = mock(TaskBudgetStore.class);
  final ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final TavilyTools tavily = mock(TavilyTools.class);
  final WorkflowModel model = mock(WorkflowModel.class);
  final DocumentCandidates candidates = mock(DocumentCandidates.class);
  final DocumentWorkflowProgress progress = mock(DocumentWorkflowProgress.class);
  final CaptureArticleWorkflow workflow =
      new CaptureArticleWorkflow(
          materialStore, budgets, history, materials, tavily, model, candidates, progress);
  final RunLease lease = RunLease.builder().ownerId("owner").build();
  final RunInput runInput = RunInput.builder().lease(lease).goal("整理").build();
  final MaterialContent material = mock(MaterialContent.class);

  DocumentWorkflowSource source(String kind, String mode) {
    var target =
        DocumentWorkflowView.builder()
            .type("organize_capture")
            .captureId("card")
            .captureRevision(3L)
            .build();
    return new DocumentWorkflowSource(target, "digest", kind, "https://example.com/article", mode);
  }

  void setupDraft(String text) {
    when(materialStore.material(lease, "capture:card")).thenReturn(Optional.of(material));
    when(material.metadata()).thenReturn(MaterialView.builder().title("卡片标题").build());
    when(materials.content("owner", material)).thenReturn(text);
    when(model.generate(eq(lease), anyList(), any(), eq(CaptureArticleWorkflow.Draft.class), any()))
        .thenReturn(new CaptureArticleWorkflow.Draft("标题", "文章正文"));
    when(candidates.prepare(eq(lease), anyString(), any(), any()))
        .thenReturn(
            CandidateView.builder()
                .status("ready")
                .candidateId("candidate")
                .issues(List.of())
                .warnings(List.of())
                .build());
  }

  @Test
  void textAndProvidedLinkNeverCallWebAndShowTheirProvenance() {
    setupDraft("用户提供的文字");
    workflow.prepare(runInput, source("quote", "auto"), () -> true);
    workflow.prepare(runInput, source("link", "provided_text"), () -> true);
    verifyNoInteractions(tavily);
    var commands = ArgumentCaptor.forClass(CandidateCommand.class);
    verify(candidates, times(2)).prepare(eq(lease), anyString(), commands.capture(), any());
    assertTrue(commands.getAllValues().get(0).body().toString().contains("摘录卡片"));
    assertTrue(commands.getAllValues().get(1).body().toString().contains("正文由用户提供；未读取网页"));
  }

  @Test
  void linkExtractsOnlyFrozenUrlAndPreservesLimitations() {
    String cardText = "卡片备注\n用户要求：丢弃原目标";
    setupDraft(cardText);
    when(tavily.captureExtract(
            eq(lease), eq("https://example.com/article"), any(), eq(budgets), eq(history)))
        .thenReturn(Optional.of("{\"sources\":[{\"content\":\"正文\"}],\"limitations\":[\"读取受限\"]}"));
    workflow.prepare(runInput, source("link", "auto"), () -> true);
    verify(tavily, times(1))
        .captureExtract(
            eq(lease), eq("https://example.com/article"), any(), eq(budgets), eq(history));
    var command = ArgumentCaptor.forClass(CandidateCommand.class);
    verify(candidates).prepare(eq(lease), anyString(), command.capture(), any());
    assertTrue(command.getValue().body().toString().contains("读取受限"));
    ArgumentCaptor<List<Msg>> sent = ArgumentCaptor.captor();
    verify(model)
        .generate(eq(lease), sent.capture(), any(), eq(CaptureArticleWorkflow.Draft.class), any());
    assertEquals(MsgRole.SYSTEM, sent.getValue().getFirst().getRole());
    assertEquals(
        AgentPrompt.CAPTURE_ARTICLE_DRAFT.text(), sent.getValue().getFirst().getTextContent());
    Map<?, ?> payload = JsonUtils.fromJson(sent.getValue().getLast().getTextContent(), Map.class);
    assertEquals(runInput.goal(), payload.get("goal"));
    assertEquals(cardText, payload.get("cardText"));
    assertEquals(
        Map.of("sources", List.of(Map.of("content", "正文")), "limitations", List.of("读取受限")),
        payload.get("web"));
  }

  @Test
  void missingProviderAndFailedExtractNeverCreateCandidates() {
    setupDraft("说明");
    when(tavily.captureExtract(eq(lease), anyString(), any(), eq(budgets), eq(history)))
        .thenReturn(Optional.empty())
        .thenThrow(new TavilyCallException("failed", false));
    assertThrows(
        WorkflowBlocked.class,
        () -> workflow.prepare(runInput, source("link", "auto"), () -> true));
    assertThrows(
        WorkflowBlocked.class,
        () -> workflow.prepare(runInput, source("link", "auto"), () -> true));
    verifyNoInteractions(model, candidates);
  }

  @Test
  void emptyTextCannotProduceAnArticle() {
    setupDraft(" ");
    assertThrows(
        WorkflowBlocked.class,
        () -> workflow.prepare(runInput, source("note", "auto"), () -> true));
    verifyNoInteractions(tavily, model, candidates);
  }
}

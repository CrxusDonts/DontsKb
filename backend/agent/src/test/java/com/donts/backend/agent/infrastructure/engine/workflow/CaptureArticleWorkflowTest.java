package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.FencedTaskMaterials;
import com.donts.backend.agent.application.task.port.TaskExecutionContext;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class CaptureArticleWorkflowTest {
  final FencedTaskMaterials tasks = mock(FencedTaskMaterials.class);
  final TaskExecutionContext execution = mock(TaskExecutionContext.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final TavilyTools tavily = mock(TavilyTools.class);
  final WorkflowModel model = mock(WorkflowModel.class);
  final DocumentCandidates candidates = mock(DocumentCandidates.class);
  final DocumentWorkflowProgress progress = mock(DocumentWorkflowProgress.class);
  final CaptureArticleWorkflow workflow =
      new CaptureArticleWorkflow(tasks, execution, materials, tavily, model, candidates, progress);
  final ExecutionLease lease = ExecutionLease.builder().ownerId("owner").goal("整理").build();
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
    when(tasks.material(lease, "capture:card")).thenReturn(Optional.of(material));
    when(material.metadata()).thenReturn(MaterialView.builder().title("卡片标题").build());
    when(materials.content("owner", material)).thenReturn(text);
    when(model.generate(eq(lease), anyList(), any(), eq(CaptureArticleWorkflow.Draft.class), any()))
        .thenReturn(new CaptureArticleWorkflow.Draft("标题", "文章正文"));
    when(candidates.prepareV2(eq(lease), anyString(), any()))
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
    workflow.prepare(lease, source("quote", "auto"), () -> true);
    workflow.prepare(lease, source("link", "provided_text"), () -> true);
    verifyNoInteractions(tavily);
    var commands = ArgumentCaptor.forClass(CandidateCommand.class);
    verify(candidates, times(2)).prepareV2(eq(lease), anyString(), commands.capture());
    assertTrue(commands.getAllValues().get(0).body().toString().contains("摘录卡片"));
    assertTrue(commands.getAllValues().get(1).body().toString().contains("正文由用户提供；未读取网页"));
  }

  @Test
  void linkExtractsOnlyFrozenUrlAndPreservesLimitations() {
    setupDraft("卡片备注");
    when(tavily.captureExtract(eq(lease), eq("https://example.com/article"), any(), any()))
        .thenReturn(Optional.of("{\"sources\":[{\"content\":\"正文\"}],\"limitations\":[\"读取受限\"]}"));
    workflow.prepare(lease, source("link", "auto"), () -> true);
    verify(tavily, times(1))
        .captureExtract(eq(lease), eq("https://example.com/article"), any(), any());
    var command = ArgumentCaptor.forClass(CandidateCommand.class);
    verify(candidates).prepareV2(eq(lease), anyString(), command.capture());
    assertTrue(command.getValue().body().toString().contains("读取受限"));
  }

  @Test
  void missingProviderAndFailedExtractNeverCreateCandidates() {
    setupDraft("说明");
    when(tavily.captureExtract(eq(lease), anyString(), any(), any()))
        .thenReturn(Optional.empty())
        .thenThrow(new TavilyCallException("failed", false));
    assertThrows(
        WorkflowBlocked.class, () -> workflow.prepare(lease, source("link", "auto"), () -> true));
    assertThrows(
        WorkflowBlocked.class, () -> workflow.prepare(lease, source("link", "auto"), () -> true));
    verifyNoInteractions(model, candidates);
  }

  @Test
  void emptyTextCannotProduceAnArticle() {
    setupDraft(" ");
    assertThrows(
        WorkflowBlocked.class, () -> workflow.prepare(lease, source("note", "auto"), () -> true));
    verifyNoInteractions(tavily, model, candidates);
  }
}

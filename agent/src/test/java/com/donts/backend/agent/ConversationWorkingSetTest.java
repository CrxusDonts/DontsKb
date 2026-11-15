package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.ConversationWorkingSet;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class ConversationWorkingSetTest {
  @Test
  void freezesActualDocumentIdentityAndRevisionWithoutCreatingAuthority() {
    var store = mock(ConversationWorkingSetStore.class);
    var material =
        MaterialView.builder().id("m").documentId("doc").title("真实文章").revision(7).build();
    var task =
        TaskView.builder()
            .id("first")
            .goalRevision(2)
            .status("completed")
            .materials(List.of(material))
            .proposals(List.of())
            .codeArtifacts(List.of())
            .updatedAt(Instant.EPOCH)
            .build();
    when(store.tasks("owner", "conversation")).thenReturn(List.of(task));
    var result = new ConversationWorkingSet(store).freeze("owner", "conversation");
    assertThat(result.entries()).hasSize(1);
    assertThat(result.entries().getFirst().objectId()).isEqualTo("doc");
    assertThat(result.entries().getFirst().revision()).isEqualTo(7);
    assertThat(result.entries().getFirst().materialId()).isEqualTo("m");
    verify(store).tasks("owner", "conversation");
  }

  @Test
  void keepsLatestDocumentFactAndExposesOmissionWithoutPartialObjects() {
    var store = mock(ConversationWorkingSetStore.class);
    var earlier = MaterialView.builder().id("old").documentId("doc").title("旧").revision(1).build();
    var latest = MaterialView.builder().id("new").documentId("doc").title("新").revision(2).build();
    var first =
        TaskView.builder()
            .id("first")
            .goalRevision(1)
            .status("completed")
            .materials(List.of(earlier))
            .proposals(List.of())
            .codeArtifacts(List.of())
            .build();
    var second =
        TaskView.builder()
            .id("second")
            .goalRevision(1)
            .status("completed")
            .materials(List.of(latest))
            .proposals(List.of())
            .codeArtifacts(List.of())
            .build();
    when(store.tasks("owner", "c")).thenReturn(List.of(first, second));
    var result = new ConversationWorkingSet(store).freeze("owner", "c");
    assertThat(result.entries()).hasSize(1);
    assertThat(result.entries().getFirst().revision()).isEqualTo(2);
    assertThat(result.entries().getFirst().title()).isEqualTo("新");
    var many =
        java.util.stream.IntStream.range(0, 18)
            .mapToObj(
                i ->
                    MaterialView.builder()
                        .id("m" + i)
                        .documentId("d" + i)
                        .title("标题")
                        .revision(i)
                        .build())
            .toList();
    when(store.tasks("owner", "c"))
        .thenReturn(
            List.of(
                TaskView.builder()
                    .id("many")
                    .goalRevision(1)
                    .status("completed")
                    .materials(many)
                    .proposals(List.of())
                    .codeArtifacts(List.of())
                    .build()));
    var bounded = new ConversationWorkingSet(store).freeze("owner", "c");
    assertThat(bounded.entries()).hasSize(16);
    assertThat(bounded.omitted()).isEqualTo(2);
    assertThat(bounded.omissionReason()).isNotBlank();
    assertThat(
            com.donts.backend.common.json.JsonUtils.toJson(bounded)
                .getBytes(java.nio.charset.StandardCharsets.UTF_8)
                .length)
        .isLessThanOrEqualTo(8192);
  }

  @Test
  void includesRealDocumentReadAndTheDecidedProposalWithoutGrantingApproval() {
    var store = mock(ConversationWorkingSetStore.class);
    var read =
        com.donts.backend.agent.application.conversation.dto.WorkingSetEntry.builder()
            .kind("document")
            .objectId("doc")
            .title("实际读取")
            .revision(5L)
            .taskId("old")
            .goalRevision(1)
            .build();
    when(store.documentReads("owner", "conversation")).thenReturn(List.of(read));
    var proposal =
        com.donts.backend.agent.application.approval.dto.ProposalSummary.builder()
            .id("proposal")
            .taskId("old")
            .kind("document_edit")
            .targetId("doc")
            .goalRevision(1)
            .status("rejected")
            .summary("删除第三段")
            .build();
    var task =
        TaskView.builder()
            .id("old")
            .goalRevision(1)
            .status("blocked")
            .materials(List.of())
            .proposals(List.of(proposal))
            .codeArtifacts(List.of())
            .build();
    when(store.tasks("owner", "conversation")).thenReturn(List.of(task));
    var result = new ConversationWorkingSet(store).freeze("owner", "conversation");
    assertThat(result.entries())
        .extracting("kind")
        .containsExactlyInAnyOrder("document", "proposal");
    assertThat(result.entries())
        .filteredOn(entry -> "proposal".equals(entry.kind()))
        .singleElement()
        .satisfies(
            entry -> {
              assertThat(entry.status()).isEqualTo("rejected");
              assertThat(entry.reason()).isNull();
            });
  }

  @Test
  void resumeReusesTheExactPreviouslyFrozenTaskContext() throws Exception {
    var store = mock(ConversationWorkingSetStore.class);
    var prior =
        new com.donts.backend.agent.application.conversation.dto.FrozenConversationContext(
            com.donts.backend.agent.domain.task.model.HistoryWindow.freeze(
                List.of(
                    new com.donts.backend.agent.domain.task.model.ConversationExchange(
                        "old", "q", "a"))),
            new com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot(
                List.of(), 1, "limit"));
    when(store.frozen("owner", "task", 3)).thenReturn(java.util.Optional.of(prior));
    var method =
        ConversationWorkingSet.class.getMethod(
            "freezeForTask",
            String.class,
            String.class,
            String.class,
            long.class,
            com.donts.backend.agent.domain.task.model.HistoryWindow.class);
    var result =
        method.invoke(
            new ConversationWorkingSet(store),
            "owner",
            "conversation",
            "task",
            3L,
            com.donts.backend.agent.domain.task.model.HistoryWindow.freeze(List.of()));
    assertThat(result).isEqualTo(prior);
    verify(store, never()).tasks(anyString(), anyString());
    verify(store, never()).freeze(anyString(), anyString(), anyLong(), any());
  }

  @Test
  void latestFactFollowsActualTouchTimeAcrossReadAndMaterialSources() {
    var store = mock(ConversationWorkingSetStore.class);
    var read =
        com.donts.backend.agent.application.conversation.dto.WorkingSetEntry.builder()
            .kind("document")
            .objectId("doc")
            .title("早前读取")
            .revision(1L)
            .taskId("old")
            .goalRevision(1)
            .touchedAt(Instant.parse("2026-01-01T00:00:00Z"))
            .build();
    var material =
        MaterialView.builder().id("m").documentId("doc").title("后续材料").revision(2).build();
    var task =
        TaskView.builder()
            .id("new")
            .goalRevision(1)
            .status("completed")
            .materials(List.of(material))
            .proposals(List.of())
            .codeArtifacts(List.of())
            .updatedAt(Instant.parse("2026-02-01T00:00:00Z"))
            .build();
    when(store.tasks("owner", "c")).thenReturn(List.of(task));
    when(store.documentReads("owner", "c")).thenReturn(List.of(read));
    var result = new ConversationWorkingSet(store).freeze("owner", "c");
    assertThat(result.entries())
        .singleElement()
        .satisfies(entry -> assertThat(entry.revision()).isEqualTo(2));
  }

  @Test
  void keepsCaptureAndProposalTypeWithActualReceipts() {
    var store = mock(ConversationWorkingSetStore.class);
    var capture =
        MaterialView.builder()
            .id("material")
            .captureId("capture")
            .title("收集卡片")
            .revision(3)
            .build();
    var proposal =
        com.donts.backend.agent.application.approval.dto.ProposalSummary.builder()
            .id("proposal")
            .taskId("task")
            .kind("document_edit")
            .targetId("doc")
            .status("rejected")
            .goalRevision(1)
            .build();
    var task =
        TaskView.builder()
            .id("task")
            .goalRevision(1)
            .status("blocked")
            .materials(List.of(capture))
            .proposals(List.of(proposal))
            .codeArtifacts(List.of())
            .build();
    when(store.tasks("owner", "c")).thenReturn(List.of(task));
    var entries = new ConversationWorkingSet(store).freeze("owner", "c").entries();
    assertThat(entries)
        .filteredOn(entry -> "capture".equals(entry.kind()))
        .singleElement()
        .satisfies(
            entry -> {
              assertThat(entry.objectId()).isEqualTo("capture");
              assertThat(entry.materialId()).isEqualTo("material");
            });
    assertThat(entries)
        .filteredOn(entry -> "proposal".equals(entry.kind()))
        .extracting("proposalKind")
        .containsExactly("document_edit");
  }

  @Test
  void rejectsIncompleteFactIdentitiesInsteadOfFabricatingObjects() {
    assertThatThrownBy(
            () ->
                com.donts.backend.agent.application.conversation.dto.WorkingSetEntry.builder()
                    .kind("document")
                    .objectId("doc")
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
  }
}

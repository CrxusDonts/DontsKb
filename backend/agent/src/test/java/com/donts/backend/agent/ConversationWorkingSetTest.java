package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.ConversationWorkingSet;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;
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
            .updatedAt(Instant.EPOCH)
            .build();
    when(store.tasks("owner", "conversation")).thenReturn(List.of(task));
    var result = new ConversationWorkingSet(store, null, null).freeze("owner", "conversation");
    assertThat(result.refs()).isNotEmpty();
    assertThat(result.refs())
        .anySatisfy(
            visible -> {
              assertThat(visible.handle()).isNotBlank();
              assertThat(visible.ref()).isInstanceOf(DocumentRef.class);
              var docRef = (DocumentRef) visible.ref();
              assertThat(docRef.documentId()).isEqualTo("doc");
              assertThat(docRef.revision()).isEqualTo(7L);
            });
    verify(store).tasks("owner", "conversation");
  }

  @Test
  void keepsLatestDocumentFactAndExposesOmissionWithoutPartialObjects() {
    var store = mock(ConversationWorkingSetStore.class);
    var earlier =
        WorkRefSummary.builder()
            .ref(new DocumentRef("doc", 1L))
            .title("旧")
            .versionLabel("r1")
            .sourceTaskId("first")
            .goalRevision(1)
            .touchedAt(Instant.parse("2026-01-01T00:00:00Z"))
            .build();
    var latest =
        WorkRefSummary.builder()
            .ref(new DocumentRef("doc", 2L))
            .title("新")
            .versionLabel("r2")
            .sourceTaskId("second")
            .goalRevision(1)
            .touchedAt(Instant.parse("2026-02-01T00:00:00Z"))
            .build();
    when(store.documentReads("owner", "c")).thenReturn(List.of(earlier, latest));
    var result = new ConversationWorkingSet(store, null, null).freeze("owner", "c");
    assertThat(result.refs()).hasSize(1);
    assertThat(((DocumentRef) result.refs().getFirst().ref()).revision()).isEqualTo(2L);
    assertThat(result.refs().getFirst().title()).isEqualTo("新");

    var many =
        IntStream.range(0, 18)
            .mapToObj(
                i ->
                    WorkRefSummary.builder()
                        .ref(new DocumentRef("d" + i, i))
                        .title("标题" + i)
                        .versionLabel("r" + i)
                        .sourceTaskId("many")
                        .goalRevision(1)
                        .touchedAt(Instant.ofEpochSecond(i))
                        .build())
            .toList();
    when(store.documentReads("owner", "c")).thenReturn(many);
    var bounded = new ConversationWorkingSet(store, null, null).freeze("owner", "c");
    assertThat(bounded.refs()).hasSize(16);
    assertThat(bounded.omitted()).isEqualTo(2);
    assertThat(bounded.omissionReason()).isNotBlank();
    assertThat(JsonUtils.toJson(bounded).getBytes(StandardCharsets.UTF_8).length)
        .isLessThanOrEqualTo(8192);
  }

  @Test
  void includesRealDocumentReadAndTheDecidedProposalWithoutGrantingApproval() {
    var store = mock(ConversationWorkingSetStore.class);
    var read =
        WorkRefSummary.builder()
            .ref(new DocumentRef("doc", 5L))
            .title("实际读取")
            .versionLabel("r5")
            .sourceTaskId("old")
            .goalRevision(1)
            .touchedAt(Instant.EPOCH)
            .build();
    when(store.documentReads("owner", "conversation")).thenReturn(List.of(read));
    var proposal =
        ProposalSummary.builder()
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
            .build();
    when(store.tasks("owner", "conversation")).thenReturn(List.of(task));
    var result = new ConversationWorkingSet(store, null, null).freeze("owner", "conversation");
    assertThat(result.refs())
        .anySatisfy(v -> assertThat(v.ref()).isInstanceOf(DocumentRef.class))
        .anySatisfy(
            v -> {
              assertThat(v.ref()).isInstanceOf(ProposalRef.class);
              assertThat(v.status()).isEqualTo("rejected");
            });
  }

  @Test
  void resumeReusesTheExactPreviouslyFrozenTaskContext() {
    var store = mock(ConversationWorkingSetStore.class);
    var prior =
        new FrozenConversationContext(
            HistoryWindow.freeze(List.of(new ConversationExchange("old", "q", "a"))),
            new ConversationContextSnapshot(List.of(), 1, "limit"));
    when(store.frozen("owner", "task", 3)).thenReturn(Optional.of(prior));
    var result =
        new ConversationWorkingSet(store, null, null)
            .freezeForTask("owner", "conversation", "task", 3L, HistoryWindow.freeze(List.of()));
    assertThat(result).isEqualTo(prior);
    verify(store, never()).tasks(anyString(), anyString());
    verify(store, never()).freeze(anyString(), anyString(), anyLong(), any());
  }

  @Test
  void latestFactFollowsActualTouchTimeAcrossReadAndMaterialSources() {
    var store = mock(ConversationWorkingSetStore.class);
    var read =
        WorkRefSummary.builder()
            .ref(new DocumentRef("doc", 1L))
            .title("早前读取")
            .versionLabel("r1")
            .sourceTaskId("old")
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
            .updatedAt(Instant.parse("2026-02-01T00:00:00Z"))
            .build();
    when(store.tasks("owner", "c")).thenReturn(List.of(task));
    when(store.documentReads("owner", "c")).thenReturn(List.of(read));
    var result = new ConversationWorkingSet(store, null, null).freeze("owner", "c");
    assertThat(result.refs())
        .filteredOn(v -> v.ref() instanceof DocumentRef)
        .singleElement()
        .satisfies(v -> assertThat(((DocumentRef) v.ref()).revision()).isEqualTo(2L));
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
        ProposalSummary.builder()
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
            .build();
    when(store.tasks("owner", "c")).thenReturn(List.of(task));
    var refs = new ConversationWorkingSet(store, null, null).freeze("owner", "c").refs();
    assertThat(refs)
        .filteredOn(v -> v.ref() instanceof CaptureRef)
        .singleElement()
        .satisfies(v -> assertThat(((CaptureRef) v.ref()).captureId()).isEqualTo("capture"));
    assertThat(refs)
        .filteredOn(v -> v.ref() instanceof ProposalRef)
        .singleElement()
        .satisfies(
            v -> assertThat(((ProposalRef) v.ref()).proposalKind()).isEqualTo("document_edit"));
  }

  @Test
  void rejectsIncompleteFactIdentitiesInsteadOfFabricatingObjects() {
    assertThatThrownBy(() -> WorkRefSummary.builder().title("无引用").build())
        .isInstanceOf(BusinessException.class);
  }
}

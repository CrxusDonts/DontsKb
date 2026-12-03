package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.application.content.*;
import com.donts.backend.knowledge.application.contentdraft.*;
import com.donts.backend.knowledge.application.document.*;
import com.donts.backend.knowledge.application.exchange.markdown.*;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import com.donts.backend.knowledge.domain.content.model.*;
import com.donts.backend.knowledge.infrastructure.content.markdown.*;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

class CandidateReadTest {
  final String doc = "11111111-1111-4111-8111-111111111111";
  final TaskFence tasks = mock(TaskFence.class);
  final KnowledgeApi knowledge = mock(KnowledgeApi.class);
  final KnowledgeEditApi edits = mock(KnowledgeEditApi.class);
  final DocumentCandidateTest.MemoryStore store = new DocumentCandidateTest.MemoryStore();
  final ContentDrafts drafts =
      new ContentDrafts(
          new MarkdownExchangeService(
              new CommonMarkMarkdownCodec(),
              mock(DocumentService.class),
              mock(ObjectProvider.class)),
          new DocumentAssetValidator(mock(ObjectProvider.class)));
  final DocumentCandidates candidates =
      new DocumentCandidates(
          store,
          drafts,
          knowledge,
          edits,
          mock(ApprovalService.class),
          mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
          tasks,
          mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class));
  final DocumentReadTools readTools =
      new DocumentReadTools(candidates, knowledge, tasks, Schedulers.immediate(), null);
  final RunLease lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();

  @BeforeEach
  void setup() {
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    var use =
        ToolUseBlock.builder().id(UUID.randomUUID().toString()).name(name).input(input).build();
    var references =
        new com.donts.backend.agent.application.content.ModelReferences(
            new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
              final Map<String, com.donts.backend.agent.application.content.dto.ModelReference>
                  rows = new HashMap<>();

              public com.donts.backend.agent.application.content.dto.ModelReference insert(
                  com.donts.backend.agent.application.content.dto.ModelReference row) {
                rows.put(row.ref(), row);
                return row;
              }

              public Optional<com.donts.backend.agent.application.content.dto.ModelReference> find(
                  String ref) {
                return Optional.ofNullable(rows.get(ref));
              }
            },
            tasks);
    var current =
        new CandidateToolFixtures(
            readTools,
            candidates,
            references,
            tasks,
            Schedulers.immediate(),
            new com.donts.backend.agent.application.content.artifact.ModelArtifactReferences(
                references,
                mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class)),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    return current
        .toolkit(lease, () -> true)
        .getTool(name)
        .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
        .block();
  }

  Map<?, ?> data(ToolResultBlock result) {
    return JsonUtils.fromJson(((TextBlock) result.getOutput().getFirst()).getText(), Map.class);
  }

  KnowledgeApi.DocumentSnapshot snapshot(long revision, DocumentContent body) {
    return KnowledgeApi.DocumentSnapshot.builder()
        .id(doc)
        .title("文章")
        .content(body)
        .revision(revision)
        .tags(List.of())
        .build();
  }

  DocumentContent text(String value) {
    return new DocumentContent(
        4, new DocNode(List.of(new ParagraphNode("p", List.of(new TextNode(value, null))))));
  }

  @Test
  void malformedJsonCursorIsARecoverableToolResult() {
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot(1, text("正文")));
    ToolResultBlock result =
        call(
            "read_document_blocks",
            Map.of(
                "documentId",
                doc,
                "cursor",
                Base64.getUrlEncoder()
                    .withoutPadding()
                    .encodeToString("not-json".getBytes(StandardCharsets.UTF_8))));
    assertThat(result.getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(data(result).toString()).contains("INVALID_CURSOR");
  }

  @Test
  void correctingAReadOnlyArgumentErrorDoesNotCreateUnfinishedWriteWork() {
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot(1, text("只读正文")));
    assertThat(call("read_document_blocks", Map.of("documentId", doc, "view", "wrong")).getState())
        .isEqualTo(ToolResultState.ERROR);
    assertThat(
            data(call("read_document_blocks", Map.of("documentId", doc, "view", "native")))
                .toString())
        .contains("只读正文");
    assertThatCode(() -> candidates.requireSettled(lease)).doesNotThrowAnyException();
    assertThat(store.repairs).isZero();
  }

  @Test
  void outlineIsPagedNativeIsNeverCutAndStaleCursorDoesNotSpendContentRepairBudget() {
    List<EditorNode> nodes = new ArrayList<>();
    for (int i = 0; i < 100; i++)
      nodes.add(new ParagraphNode("p" + i, List.of(new TextNode("x".repeat(2000), null))));
    DocumentContent content = new DocumentContent(4, new DocNode(nodes));
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot(1, content));
    var first = data(call("read_document_blocks", Map.of("documentId", doc)));
    assertThat((List<?>) first.get("blocks")).hasSize(64);
    String cursor = (String) first.get("cursor");
    assertThat(cursor).isNotBlank();
    var nativeResult =
        data(call("read_document_blocks", Map.of("documentId", doc, "view", "native")));
    assertThat(nativeResult.get("status")).isEqualTo("scope_required");
    assertThat(nativeResult.containsKey("node")).isFalse();
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot(2, content));
    var stale = data(call("read_document_blocks", Map.of("documentId", doc, "cursor", cursor)));
    assertThat(stale.get("status")).isEqualTo("conflict");
    assertThat(stale.toString()).contains("REVISION_CONFLICT");
    assertThat(store.repairs).isZero();
  }

  @Test
  void outlineExcerptNeverSplitsAUnicodeSurrogatePair() {
    when(knowledge.readSnapshot("owner", doc)).thenReturn(snapshot(1, text("a".repeat(95) + "😀")));
    Map<?, ?> block =
        (Map<?, ?>)
            ((List<?>) data(call("read_document_blocks", Map.of("documentId", doc))).get("blocks"))
                .getFirst();
    assertThat(StandardCharsets.UTF_8.newEncoder().canEncode((String) block.get("textExcerpt")))
        .isTrue();
  }

  @Test
  void editAcceptsThePublicLongRevisionRatherThanNarrowingItToInt() {
    long revision = 3_000_000_000L;
    var current = snapshot(revision, text("原文"));
    when(knowledge.readSnapshot("owner", doc)).thenReturn(current);
    var preview =
        ContentEditPreview.builder()
            .documentId(doc)
            .baseRevision(revision)
            .digest("a".repeat(64))
            .changedBlockIds(List.of("p"))
            .warnings(List.of())
            .build();
    var prepared =
        new KnowledgeEditApi.PreparedEdit(
            current, new KnowledgeEditApi.ProposedDocument("文章", text("新文")), preview);
    when(edits.preview(eq("owner"), eq(doc), argThat(p -> p.baseRevision() == revision)))
        .thenReturn(prepared);
    var result =
        data(
            call(
                "prepare_document_edit",
                Map.of(
                    "documentId",
                    doc,
                    "baseRevision",
                    revision,
                    "operations",
                    List.of(
                        Map.of(
                            "type",
                            "replace_text",
                            "blockId",
                            "p",
                            "text",
                            "原文",
                            "replacement",
                            "新文")))));
    assertThat(result.get("status")).isEqualTo("ready");
    verify(edits).preview(eq("owner"), eq(doc), argThat(p -> p.baseRevision() == revision));
  }

  @Test
  void richMarkdownFormatsAreAvailableOnDemandForChatAndDocuments() {
    for (String family : List.of("media", "all")) {
      var formats =
          data(call("get_document_capabilities", Map.of("family", family))).get("richMarkdown");
      assertThat((String) formats)
          .contains(
              "dontskb-chart",
              "horizontal-bar",
              "dontskb-metrics",
              "dontskb-timeline",
              "dontskb-tabs",
              "[!NOTE|TIP|WARNING]");
    }
    assertThat(data(call("get_document_capabilities", Map.of())).get("richMarkdown")).isNull();
    assertThat(
            data(call("get_document_capabilities", Map.of("family", "table"))).get("richMarkdown"))
        .isNull();
  }

  @Test
  void canDiscoverOnlyTheRequestedNativeContentFamily() {
    var result = call("get_document_capabilities", Map.of("family", "table"));
    assertThat(result.getState()).isNotEqualTo(ToolResultState.ERROR);
    assertThat((List<?>) data(result).get("details")).hasSize(4);
    assertThat(data(result).containsKey("artifactPreparation")).isFalse();
    assertThat(data(result).containsKey("richMarkdown")).isFalse();
    assertThat(store.repairs).isZero();
  }
}

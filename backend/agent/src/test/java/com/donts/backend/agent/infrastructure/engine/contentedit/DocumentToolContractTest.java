package com.donts.backend.agent.infrastructure.engine.contentedit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.infrastructure.engine.NativeToolFailure;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import reactor.core.scheduler.Schedulers;

class DocumentToolContractTest {
  @Test
  @SuppressWarnings("unchecked")
  void eachTypeIsDescribedOnceAndExactArgumentCombinationsAreEnforced() {
    for (boolean sandbox : List.of(false, true)) {
      var edits = new DocumentOperationSchema(sandbox);
      var items = (Map<String, Object>) edits.schema().get("items");
      var branches = (List<Map<String, Object>>) items.get("anyOf");
      var names =
          branches.stream()
              .map(
                  branch -> {
                    var fields = (Map<String, Object>) branch.get("properties");
                    var type = (Map<String, Object>) fields.get("type");
                    return ((List<String>) type.get("enum")).getFirst();
                  })
              .toList();
      assertThat(names)
          .containsExactlyInAnyOrder(
              "replace_text",
              "replace_block",
              "insert_after",
              "insert_before",
              "delete_block",
              "edit_table");
      assertThat(items.toString().contains("sandboxPath")).isEqualTo(sandbox);
      assertThat(branches.get(names.indexOf("replace_text")).get("required"))
          .isEqualTo(List.of("type", "oldText", "newText"));
      var table = branches.get(names.indexOf("edit_table"));
      assertThat(table.get("required")).isEqualTo(List.of("type", "action", "blockId"));
      assertThat(table.get("description").toString()).contains("delete_row(blockId,index)");
      var delete = Map.of("type", "edit_table", "blockId", "b", "action", "delete_row", "index", 1);
      assertThat(edits.parse(List.of(delete), false)).hasSize(1);
      var mixed =
          Map.of(
              "type", "replace_block", "blockId", "b", "markdown", "正文", "sandboxPath", "draft.md");
      assertThatThrownBy(() -> edits.parse(List.of(mixed), false))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("operations[0]");
    }
  }

  @Test
  void editsResolveTheSameConversationHandleAndRejectWrongRevisionsBeforeBypass() {
    var lease = new RunLease("r", "t", "c", "owner", "session", 1, 1);
    var authoring = mock(DocumentAuthoringService.class);
    var reads = mock(ConversationDocumentReads.class);
    when(reads.resolve(lease, "d1")).thenReturn(Optional.of(new DocumentRef("doc", 3)));
    var tools =
        new DocumentAuthoringTools(
            authoring,
            mock(KnowledgeApi.class),
            mock(TaskFence.class),
            reads,
            Schedulers.immediate());
    var edit =
        tools.toolkit(lease, () -> true, ApprovalMode.BYPASS, null, null).getTool("edit_doc");
    var use = ToolUseBlock.builder().id("call").name("edit_doc").input(Map.of()).build();
    for (String target : List.of("d9", "c1", "d1")) {
      var input =
          Map.<String, Object>of(
              "documentId", target, "baseRevision", 2, "title", "改名", "operations", List.of());
      var result =
          edit.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build()).block();
      assertThat(result.getState()).isEqualTo(ToolResultState.ERROR);
      assertThat(NativeToolFailure.traceCode(result.getMetadata()))
          .isEqualTo(target.equals("d1") ? "revision_conflict" : "not_found");
    }
    verifyNoInteractions(authoring);
    when(authoring.edit(any(), any(), any(), any(), any()))
        .thenReturn(
            DocumentWriteResult.Applied.builder()
                .documentId("doc")
                .revision(4L)
                .title("改名")
                .changedBlockIds(List.of())
                .build());
    var input =
        Map.<String, Object>of(
            "documentId", "d1", "baseRevision", 3, "title", "改名", "operations", List.of());
    var result =
        edit.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build()).block();
    assertThat(result.getState()).isEqualTo(ToolResultState.SUCCESS);
    verify(authoring)
        .edit(
            eq(lease),
            eq("call"),
            argThat(cmd -> "doc".equals(cmd.documentId()) && cmd.baseRevision() == 3),
            eq(ApprovalMode.BYPASS),
            isNull());
  }

  static Stream<Map<String, Object>> invalidOperations() {
    return Stream.of(
        Map.of("type", "replace_text", "oldText", "本地"),
        Map.of("type", "replace_text", "oldText", "本地", "replacement", "测试"),
        Map.of("type", "replace_text", "oldText", "本地", "newText", 42),
        Map.of("type", "replace_text", "oldText", "本地", "newText", "", "blockID", "b1"),
        Map.of("type", "delete_block", "blockIds", List.of("b1", 2)),
        Map.of("type", "delete_block", "blockId", "b1", "blockIds", List.of("b2")),
        Map.of("type", "insert_before", "markdown", "正文"),
        Map.of("type", "insert_after", "afterBlockId", "b1", "sandboxPath", "not-enabled"),
        Map.of("type", "replace_block", "blockId", "b1"),
        Map.of(
            "type",
            "edit_table",
            "blockId",
            "b1",
            "action",
            "delete_row",
            "index",
            new BigDecimal("1.00000000000000000001")),
        Map.of(
            "type",
            "edit_table",
            "blockId",
            "b1",
            "action",
            "delete_row",
            "index",
            1,
            "header",
            false),
        Map.of("type", "insert_after", "afterBlockId", "b1", "appendToEnd", true, "markdown", "正文"),
        Map.of("type", "edit_table", "blockId", "b1", "action", "delete_row"));
  }

  @ParameterizedTest
  @MethodSource("invalidOperations")
  void invalidEditsNeverReachBypass(Map<String, Object> operation) {
    var lease = new RunLease("r", "t", "c", "owner", "session", 1, 1);
    var authoring = mock(DocumentAuthoringService.class);
    var applied =
        DocumentWriteResult.Applied.builder()
            .documentId("d")
            .revision(2L)
            .title("测试")
            .changedBlockIds(List.of("b1"))
            .build();
    when(authoring.edit(any(), any(), any(), any(), any())).thenReturn(applied);
    var tools =
        new DocumentAuthoringTools(
            authoring,
            mock(KnowledgeApi.class),
            mock(TaskFence.class),
            null,
            Schedulers.immediate());
    var toolkit = tools.toolkit(lease, () -> true, ApprovalMode.BYPASS, null, null);
    var input =
        Map.<String, Object>of(
            "documentId", "d", "baseRevision", 1, "operations", List.of(operation));
    var use = ToolUseBlock.builder().id("call").name("edit_doc").input(input).build();
    var params = ToolCallParam.builder().toolUseBlock(use).input(input).build();
    var result = toolkit.getTool("edit_doc").callAsync(params).block();
    assertThat(result.getState()).isEqualTo(ToolResultState.ERROR);
    verifyNoInteractions(authoring);
  }
}

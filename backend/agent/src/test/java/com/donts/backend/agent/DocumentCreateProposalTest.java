package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import io.agentscope.core.message.ToolUseBlock;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

class DocumentCreateProposalTest {
  @Test
  void validatesNonblankInputsAndCodePointLimitsBeforePreparingAnything() {
    var approvals = mock(ApprovalService.class);
    var tools = new EditTools(mock(KnowledgeApi.class), approvals, Schedulers.immediate());
    var lease =
        ExecutionLease.builder().kind(TaskKind.AGENT).taskId("task").goalRevision(1).build();
    for (var input :
        List.<Map<String, Object>>of(
            Map.of("title", "", "markdown", "正文"),
            Map.of("title", "  ", "markdown", "正文"),
            Map.of("title", "题".repeat(201), "markdown", "正文"),
            Map.of("title", "标题", "markdown", ""),
            Map.of("title", "标题", "markdown", "文".repeat(20001)),
            Map.of("title", "标题", "markdown", "正文", "operationId", UUID.randomUUID().toString()),
            Map.of("title", "标题", "markdown", "正文", "parentId", "model-supplied"))) {
      var call =
          ToolUseBlock.builder().id("call").name("prepare_document_create").input(input).build();
      assertThatThrownBy(() -> tools.prepare(lease, call))
          .isInstanceOfSatisfying(
              BusinessException.class,
              e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
    verifyNoInteractions(approvals);
  }

  @Test
  @SuppressWarnings("unchecked")
  void validToolInputUsesStableServerOperationAndOffloadsFrozenBodyWithoutKnowledgeWrites() {
    var store = mock(ApprovalStore.class);
    var edits = mock(KnowledgeEditApi.class);
    var knowledge = mock(KnowledgeApi.class);
    var upload = mock(AssetUploadApi.class);
    var provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(upload);
    var approvals =
        new ApprovalService(
            store,
            mock(ExternalActionStore.class),
            edits,
            knowledge,
            mock(TaskStore.class),
            provider);
    var tools = new EditTools(knowledge, approvals, Schedulers.immediate());
    var lease =
        ExecutionLease.builder()
            .kind(TaskKind.AGENT)
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .build();
    var proposal = ProposalSummary.builder().id("proposal").kind("document_create").build();
    when(store.prepareCreate(eq(lease), eq("call"), any())).thenReturn(proposal);
    var content = ArgumentCaptor.forClass(CreateProposalContent.class);
    when(store.body("owner", "proposal")).thenAnswer(i -> JsonUtils.toJson(content.getValue()));
    var asset = AssetView.builder().id("asset").build();
    when(upload.uploadOnce(
            eq("owner"), eq("proposal"), eq("agent-proposal.json"), eq("application/json"), any()))
        .thenReturn(asset);
    var call =
        ToolUseBlock.builder()
            .id("call")
            .name("prepare_document_create")
            .input(Map.of("title", "标题", "markdown", "文".repeat(10000)))
            .build();
    // 捕获提案输入，让模拟存储在转存时返回同一份内容。
    when(store.prepareCreate(eq(lease), eq("call"), content.capture())).thenReturn(proposal);
    tools.prepare(lease, call);
    tools.prepare(lease, call);
    assertThat(content.getAllValues()).hasSize(2);
    assertThat(content.getAllValues().get(0)).isEqualTo(content.getAllValues().get(1));
    assertThat(UUID.fromString(content.getValue().operationId())).isNotNull();
    assertThat(content.getValue().markdown()).isEqualTo("文".repeat(10000));
    var bytes = ArgumentCaptor.forClass(byte[].class);
    verify(upload, times(2))
        .uploadOnce(
            eq("owner"),
            eq("proposal"),
            eq("agent-proposal.json"),
            eq("application/json"),
            bytes.capture());
    assertThat(new String(bytes.getValue(), StandardCharsets.UTF_8))
        .isEqualTo(JsonUtils.toJson(content.getValue()));
    verify(store, times(2)).offload(lease, "proposal", "asset");
    verifyNoInteractions(edits, knowledge);
  }

  @Test
  void titlePreviewUsesTheSavedNormalizationAndRejectsUnsaveableTitles() {
    String operation = UUID.randomUUID().toString();
    assertThat(new CreateProposalContent(operation, " 标题 ", "正文").title()).isEqualTo("标题");
    for (String title : List.of("标题\n换行", "\uD800")) {
      assertThatThrownBy(() -> new CreateProposalContent(operation, title, "正文"))
          .isInstanceOf(BusinessException.class);
    }
  }

  @Test
  void longRunOfBlankLinesWithinBudgetProducesOnlyTwoParagraphs() {
    var input =
        new CreateProposalContent(
            UUID.randomUUID().toString(), "标题", "a" + "\n".repeat(19000) + "b");
    assertThat(input.content().editor().children())
        .extracting(n -> n.children().getFirst().text())
        .containsExactly("a", "b");
  }

  @Test
  void literalParagraphsAndStableBlockIdsSurviveFrozenJsonRoundTripAtInputLimits() {
    var input =
        new CreateProposalContent(
            UUID.randomUUID().toString(), "😀".repeat(200), "  第一段 **原样**\r\n单换行\r\n \t\r\n第二段  ");
    var content = input.content();
    assertThat(content.editor().children())
        .extracting(n -> n.type())
        .containsExactly(EditorNodeType.PARAGRAPH, EditorNodeType.PARAGRAPH);
    assertThat(content.editor().children())
        .extracting(n -> n.children().getFirst().text())
        .containsExactly("  第一段 **原样**\n单换行", "第二段  ");
    var frozen = JsonUtils.fromJson(JsonUtils.toJson(input), CreateProposalContent.class);
    assertThat(frozen.content()).isEqualTo(content);
    assertThat(
            new CreateProposalContent(UUID.randomUUID().toString(), "标题", "😀".repeat(20000))
                .content()
                .plainText())
        .isEqualTo("😀".repeat(20000));
  }
}

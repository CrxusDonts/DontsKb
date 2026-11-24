package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class DocumentCreateProposalTest {
  @Test
  void createProposalContentValidatesNonblankInputsAndCodePointLimits() {
    String op = UUID.randomUUID().toString();
    assertThatThrownBy(() -> new CreateProposalContent(op, "", "正文"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> new CreateProposalContent(op, "  ", "正文"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> new CreateProposalContent(op, "题".repeat(201), "正文"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> new CreateProposalContent(op, "标题", ""))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> new CreateProposalContent(op, "标题", "文".repeat(20001)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  @Test
  @SuppressWarnings("unchecked")
  void validCreateProposalOffloadsFrozenBodyWithoutKnowledgeWrites() {
    var store = mock(ApprovalStore.class);
    var knowledge = mock(KnowledgeApi.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any()))
        .thenAnswer(i -> ((java.util.function.Supplier<?>) i.getArgument(1)).get());
    var upload = mock(AssetUploadApi.class);
    var provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(upload);
    var approvals =
        new ApprovalService(
            store,
            mock(ProposalDecisions.class),
            mock(ExternalActionStore.class),
            knowledge,
            mock(CaptureAgentApi.class),
            fence,
            provider);
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var proposal = ProposalSummary.builder().id("proposal").kind("document_create").build();
    var commandCaptor = ArgumentCaptor.forClass(PrepareProposalCommand.class);
    when(store.prepare(commandCaptor.capture())).thenReturn(proposal);
    when(store.body("owner", "proposal"))
        .thenAnswer(
            i ->
                JsonUtils.toJson(
                    ((DocumentCreateContent) commandCaptor.getValue().content()).payload()));
    var asset = AssetView.builder().id("asset").build();
    when(upload.uploadOnce(
            eq("owner"), eq("proposal"), eq("agent-proposal.json"), eq("application/json"), any()))
        .thenReturn(asset);
    var draft = new CreateProposalContent(UUID.randomUUID().toString(), "标题", "文".repeat(10000));
    var first = approvals.freezeCreate(lease, "call", draft);
    approvals.offloadCandidate(lease, first);
    var second = approvals.freezeCreate(lease, "call", draft);
    approvals.offloadCandidate(lease, second);
    assertThat(commandCaptor.getAllValues()).hasSize(2);
    CreateProposalContent firstContent =
        ((DocumentCreateContent) commandCaptor.getAllValues().get(0).content()).payload();
    CreateProposalContent secondContent =
        ((DocumentCreateContent) commandCaptor.getAllValues().get(1).content()).payload();
    assertThat(firstContent).isEqualTo(secondContent);
    assertThat(UUID.fromString(firstContent.operationId())).isNotNull();
    assertThat(firstContent.markdown()).isEqualTo("文".repeat(10000));
    var bytes = ArgumentCaptor.forClass(byte[].class);
    verify(upload, times(2))
        .uploadOnce(
            eq("owner"),
            eq("proposal"),
            eq("agent-proposal.json"),
            eq("application/json"),
            bytes.capture());
    assertThat(new String(bytes.getValue(), StandardCharsets.UTF_8))
        .isEqualTo(JsonUtils.toJson(firstContent));
    verify(store, times(2)).offload(lease, "proposal", "asset");
    verifyNoInteractions(knowledge);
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

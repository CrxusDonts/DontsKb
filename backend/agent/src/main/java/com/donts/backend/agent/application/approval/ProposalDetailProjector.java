package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.McpAccessProposalContent;
import com.donts.backend.agent.application.approval.dto.McpActionDetail;
import com.donts.backend.agent.application.approval.dto.McpActionProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.SystemActionChange;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.approval.dto.UserInputProposalContent;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi.PreparedEdit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;

/** 冻结提案只读详情投影与权威完成证据裁剪协作者。 */
@RequiredArgsConstructor
final class ProposalDetailProjector {
  /** 提案持久化读取端口。 */
  private final ApprovalStore approvals;

  /** 知识库正文 Markdown 渲染入口。 */
  private final KnowledgeApi knowledge;

  /**
   * 按代理项安全截断文本前缀，避免在 UTF-16 高代理处切分。
   *
   * @param text 原始文本
   * @param limit 最大 char 长度
   * @return 截断后的文本前缀
   */
  static String excerpt(String text, int limit) {
    int end = Math.min(text.length(), limit);
    if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    return text.substring(0, end);
  }

  /**
   * 按可信账号归属读取强类型冻结提案内容并投影为完整待审批详情。
   *
   * @param owner 可信账号标识
   * @param id 提案标识
   * @return 提案完整详情
   */
  ProposalDetail detail(String owner, String id) {
    ProposalSummary proposal = approvals.inspect(owner, id);
    ProposalContent content = approvals.readContent(owner, id);
    return switch (content) {
      case McpActionProposalContent mcp -> {
        McpActionContent action = mcp.action();
        String arguments = JsonUtils.toCanonicalJson(action.arguments());
        McpActionDetail actionDetail =
            new McpActionDetail(
                action.connectionName(), action.tool(), action.risk(), action.arguments());
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(action.connectionName() + " / " + action.tool())
            .beforeMarkdown("风险：" + action.risk())
            .afterTitle("批准后的完整参数")
            .afterMarkdown(arguments)
            .beforeContent(null)
            .afterContent(null)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .mcpAction(actionDetail)
            .build();
      }
      case CaptureNoteContent capture -> {
        Note note = capture.note();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle("新建条目")
            .beforeMarkdown("")
            .afterTitle(note.title())
            .afterMarkdown(note.text())
            .beforeContent(null)
            .afterContent(null)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .build();
      }
      case McpAccessProposalContent access ->
          ProposalDetail.builder()
              .proposal(proposal)
              .mcpAccess(access.access())
              .changedBlockIds(List.of())
              .warnings(List.of())
              .artifacts(List.of())
              .build();
      case UserInputProposalContent ignored -> {
        UserInputDetail userInput = approvals.userInput(owner, id);
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(userInput.title())
            .beforeMarkdown("")
            .afterMarkdown("")
            .userInput(userInput)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .build();
      }
      case DocumentCreateContent createContent -> {
        CreateProposalContent create = createContent.payload();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle("新建页面")
            .beforeMarkdown("")
            .afterTitle(create.title())
            .afterMarkdown(create.markdown())
            .beforeContent(null)
            .afterContent(create.content())
            .changedBlockIds(
                create.content().editor().children().stream().map(n -> n.blockId()).toList())
            .warnings(List.of())
            .artifacts(List.of())
            .build();
      }
      case DocumentEditContent editContent -> {
        PreparedEdit prepared = editContent.payload().prepared();
        String beforeMarkdown = knowledge.renderMarkdown(prepared.before().content()).markdown();
        String afterMarkdown = knowledge.renderMarkdown(prepared.candidate().content()).markdown();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(prepared.before().title())
            .beforeMarkdown(beforeMarkdown)
            .afterTitle(prepared.candidate().title())
            .afterMarkdown(afterMarkdown)
            .beforeContent(prepared.before().content())
            .afterContent(prepared.candidate().content())
            .changedBlockIds(prepared.preview().changedBlockIds())
            .warnings(prepared.preview().warnings())
            .artifacts(List.of())
            .build();
      }
      case SystemActionProposalContent systemAction -> {
        SystemActionDetail detail = systemAction.payload().detail();
        yield ProposalDetail.builder()
            .proposal(proposal)
            .beforeTitle(detail.targetLabel() != null ? detail.targetLabel() : detail.title())
            .beforeMarkdown(renderSystemActionBefore(detail))
            .afterTitle(detail.title())
            .afterMarkdown(renderSystemActionAfter(detail))
            .beforeContent(null)
            .afterContent(null)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .artifacts(List.of())
            .systemAction(detail)
            .build();
      }
    };
  }

  private static String renderSystemActionBefore(SystemActionDetail detail) {
    StringBuilder sb = new StringBuilder();
    sb.append("领域：").append(detail.domain()).append(" · 动作：").append(detail.action());
    for (SystemActionChange change : detail.changes()) {
      if (change.before() != null) {
        sb.append('\n').append(change.label()).append("：").append(change.before());
      }
    }
    return sb.toString();
  }

  private static String renderSystemActionAfter(SystemActionDetail detail) {
    StringBuilder sb = new StringBuilder(detail.summary());
    for (SystemActionChange change : detail.changes()) {
      if (change.after() != null) {
        sb.append('\n').append(change.label()).append("：").append(change.after());
      }
    }
    return sb.toString();
  }

  /**
   * 仅输出本次目标修订已有权威回执的提案证据。
   *
   * @param lease 当前运行租约
   * @return 权威完成证据列表
   */
  List<Object> evidence(RunLease lease) {
    List<ProposalSummary> taskProposals = approvals.listForTask(lease.ownerId(), lease.taskId());
    return taskProposals.stream()
        .filter(
            p ->
                p.goalRevision() == lease.goalRevision()
                    && p.receipt() != null
                    && !ProposalKind.USER_INPUT.getCode().equals(p.kind())
                    && !ProposalKind.MCP_ACCESS.getCode().equals(p.kind()))
        .map(p -> completionEvidence(lease.ownerId(), p))
        .toList();
  }

  private Object completionEvidence(String owner, ProposalSummary proposal) {
    // 1. 从已冻结提案读取变更，块身份列表遵循独立的序列化预算。
    ProposalContent content = approvals.readContent(owner, proposal.id());
    String change =
        content instanceof DocumentEditContent edit
            ? JsonUtils.toJson(edit.payload().plan())
            : approvals.body(owner, proposal.id());
    List<String> ids = new ArrayList<>();
    for (String id : proposal.receipt().changedBlockIds()) {
      ids.add(id);
      if (JsonUtils.toJson(ids).length() > 1024) {
        ids.removeLast();
        break;
      }
    }
    // 2. 摘要逐步收缩以满足整体预算，并显式声明截断及未做全文验证的限制。
    int limit = 1000;
    Map<String, Object> evidence;
    do {
      evidence =
          Map.of(
              "proposalId",
              proposal.id(),
              "kind",
              proposal.kind(),
              "summary",
              excerpt(proposal.summary(), 256),
              "changedBlockIds",
              List.copyOf(ids),
              "approvedChangeExcerpt",
              excerpt(change, limit),
              "limitations",
              List.of(
                  "仅提供已批准变更的摘要与变化身份；完整结果以独立权威回执为准，未复核整篇原生正文。",
                  change.length() > limit
                          || ids.size() < proposal.receipt().changedBlockIds().size()
                      ? "变更摘要或身份列表已截断，不能据此声称全文语义正确。"
                      : "变更计划摘要未截断。"));
      limit /= 2;
    } while (JsonUtils.toJson(evidence).length() > 4000 && limit > 0);
    return evidence;
  }
}

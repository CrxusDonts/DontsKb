package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi.PreparedEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class ApprovalService {
  /**
   * 外部 MCP 操作提案的稳定类型编码。
   */
  private static final String VALUE_MCP_ACTION = "mcp_action";

  /**
   * 新建收集条目提案的稳定类型编码。
   */
  private static final String CAPTURE = "capture_note";

  /** 新建知识页面提案的稳定类型编码。 */
  private static final String CREATE = "document_create";

  /**
   * 提案准备、确认与权威回执的存储端口。
   */
  private final ApprovalStore approvals;

  /**
   * 经用户批准的外部操作准备与核实端口。
   */
  private final ExternalActionStore external;

  /**
   * 知识模块公开的正文预览与编辑入口。
   */
  private final KnowledgeEditApi edits;

  /**
   * 知识模块公开的快照读取与正文呈现入口。
   */
  private final KnowledgeApi knowledge;

  /**
   * 具有持久化租约隔离的任务与材料存储端口。
   */
  private final TaskStore tasks;

  /**
   * 可选的幂等附件上传入口，用于卸载超过内联预算的正文。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  private static String excerpt(String text, int limit) {
    int end = Math.min(text.length(), limit);
    if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    return text.substring(0, end);
  }

  private static String uuid(String value) {
    try {
      return UUID.fromString(value).toString();
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public ProposalSummary prepareEdit(
      ExecutionLease lease, String call, String document, ContentEditPlan plan) {
    // 1. 通用任务和历史编辑任务可生成正文提案；相同工具调用必须绑定相同目标与计划。
    TaskKind.fromCode(lease.kind());
    if (!lease.kind().equals("edit") && !lease.kind().equals(TaskKind.AGENT.getCode())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Optional<ProposalSummary> existing =
        approvals.byCall(lease.ownerId(), lease.taskId(), lease.goalRevision(), call);
    if (existing.isPresent()) {
      String originalBody = approvals.body(lease.ownerId(), existing.get().id());
      EditProposalContent original = JsonUtils.fromJson(originalBody, EditProposalContent.class);
      if (!existing.get().targetId().equals(document)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      String originalPlanJson = JsonUtils.toJson(original.plan());
      String submittedPlanJson = JsonUtils.toJson(plan);
      if (!originalPlanJson.equals(submittedPlanJson)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return tasks.fenced(lease, existing::get);
    }
    // 2. 在当前租约隔离内冻结预览和提案，旧执行者不能产生可批准的新结果。
    ProposalSummary proposal =
        tasks.fenced(
            lease,
            () -> {
              PreparedEdit prepared = edits.preview(lease.ownerId(), document, plan);
              EditProposalContent content = new EditProposalContent(plan, prepared);
              return approvals.prepare(lease, call, document, content);
            });
    return offload(lease, proposal);
  }

  private ProposalSummary offload(ExecutionLease lease, ProposalSummary proposal) {
    // 3. 大正文以稳定提案身份幂等卸载，失去租约时不生成另一份提案副本。
    String body = approvals.body(lease.ownerId(), proposal.id());
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > 16384) {
      AssetUploadApi api = uploads.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      AssetView asset =
          api.uploadOnce(
              lease.ownerId(), proposal.id(), "agent-proposal.json", "application/json", bytes);
      approvals.offload(lease, proposal.id(), asset.id());
    }
    return proposal;
  }

  public ProposalSummary prepareCreate(
      ExecutionLease lease, String call, CreateProposalContent content) {
    if (!TaskKind.AGENT.getCode().equals(lease.kind())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 只冻结待批准输入；校验原生树预算，不调用编辑预览或正式创建。
    content.content();
    ProposalSummary proposal = approvals.prepareCreate(lease, call, content);
    return offload(lease, proposal);
  }

  /** 候选已由产品校验；仅冻结PG提案，调用方可与候选状态同事务提交。 */
  public ProposalSummary freezeCreate(
      ExecutionLease lease, String call, CreateProposalContent content) {
    if (!lease.kind().equals(TaskKind.AGENT.getCode())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    content.content();
    return approvals.prepareCreate(lease, call, content);
  }

  /** 冻结此前检查的确切候选，不重新解释操作或调用预览。 */
  public ProposalSummary freezeEdit(
      ExecutionLease lease, String call, String document, EditProposalContent content) {
    if (!lease.kind().equals(TaskKind.AGENT.getCode())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return approvals.prepare(lease, call, document, content);
  }

  /** PG提案与候选提交后再执行不可变材料上传，不把外部I/O放进JDBC事务。 */
  public ProposalSummary offloadCandidate(ExecutionLease lease, ProposalSummary proposal) {
    tasks.fenced(lease, () -> true);
    return offload(lease, proposal);
  }

  public ProposalSummary prepareAction(
      ExecutionLease lease, String call, McpActionContent content) {
    return external.prepare(lease, call, content);
  }

  public ProposalSummary reconcile(
      SessionReference session, String id, String operation, String digest) {
    String clientOperationId = uuid(operation);
    return external.reconcile(session, id, clientOperationId, digest);
  }

  public ProposalSummary prepareCapture(ExecutionLease lease, String call, Note note) {
    return approvals.prepareCapture(lease, call, note);
  }

  public boolean tryAutoCapture(ExecutionLease lease, String id) {
    return approvals.autoCapture(lease, id);
  }

  public ProposalSummary inspect(String owner, String id) {
    return approvals.inspect(owner, id);
  }

  public ProposalDetail detail(String owner, String id) {
    // 先校验归属，再按冻结提案类型呈现完整待批准内容；不接受客户端重拼写入命令。
    ProposalSummary proposal = inspect(owner, id);
    if (proposal.kind().equals(VALUE_MCP_ACTION)) {
      String body = approvals.body(owner, id);
      McpActionContent a = JsonUtils.fromJson(body, McpActionContent.class);
      String arguments = JsonUtils.toCanonicalJson(a.arguments());
      return ProposalDetail.builder()
          .proposal(proposal)
          .beforeTitle(a.connectionName() + " / " + a.tool())
          .beforeMarkdown(
              "资源：" + a.resourceId() + "\n基准版本：" + a.baseRevision() + "\n风险：" + a.risk())
          .afterTitle("批准后的完整参数")
          .afterMarkdown(arguments)
          .beforeContent(null)
          .afterContent(null)
          .changedBlockIds(List.of())
          .warnings(List.of())
          .build();
    }
    if (proposal.kind().equals(CAPTURE)) {
      String body = approvals.body(owner, id);
      Note note = JsonUtils.fromJson(body, Note.class);
      return ProposalDetail.builder()
          .proposal(proposal)
          .beforeTitle("新建条目")
          .beforeMarkdown("")
          .afterTitle(note.title())
          .afterMarkdown(note.text())
          .beforeContent(null)
          .afterContent(null)
          .changedBlockIds(List.of())
          .warnings(List.of())
          .build();
    }
    if (proposal.kind().equals(CREATE)) {
      CreateProposalContent content =
          JsonUtils.fromJson(approvals.body(owner, id), CreateProposalContent.class);
      return ProposalDetail.builder()
          .proposal(proposal)
          .beforeTitle("新建页面")
          .beforeMarkdown("")
          .afterTitle(content.title())
          .afterMarkdown(content.markdown())
          .beforeContent(null)
          .afterContent(content.content())
          .changedBlockIds(
              content.content().editor().children().stream().map(n -> n.blockId()).toList())
          .warnings(List.of())
          .build();
    }
    String body = approvals.body(owner, id);
    EditProposalContent content = JsonUtils.fromJson(body, EditProposalContent.class);
    PreparedEdit prepared = content.prepared();
    String beforeMarkdown = knowledge.renderMarkdown(prepared.before().content()).markdown();
    String afterMarkdown = knowledge.renderMarkdown(prepared.candidate().content()).markdown();
    return ProposalDetail.builder()
        .proposal(proposal)
        .beforeTitle(prepared.before().title())
        .beforeMarkdown(beforeMarkdown)
        .afterTitle(prepared.candidate().title())
        .afterMarkdown(afterMarkdown)
        .beforeContent(prepared.before().content())
        .afterContent(prepared.candidate().content())
        .changedBlockIds(prepared.preview().changedBlockIds())
        .warnings(prepared.preview().warnings())
        .build();
  }

  public List<Object> evidence(ExecutionLease lease) {
    // 仅输出本次目标修订已有权威回执的提案，旧目标或未应用提案不构成完成证据。
    ConversationSnapshot snapshot = tasks.snapshot(lease.ownerId(), lease.conversationId());
    TaskView task =
        snapshot.tasks().stream()
            .filter(t -> t.id().equals(lease.taskId()))
            .findFirst()
            .orElseThrow();
    return task.proposals().stream()
        .filter(p -> p.goalRevision() == lease.goalRevision() && p.receipt() != null)
        .map(p -> completionEvidence(lease.ownerId(), p))
        .toList();
  }

  private Object completionEvidence(String owner, ProposalSummary proposal) {
    // 1. 从已冻结提案读取变更，块身份列表遵循独立的序列化预算。
    String body = approvals.body(owner, proposal.id());
    String change;
    if (proposal.kind().equals("document_edit")) {
      EditProposalContent content = JsonUtils.fromJson(body, EditProposalContent.class);
      change = JsonUtils.toJson(content.plan());
    } else {
      change = body;
    }
    ArrayList<String> ids = new ArrayList<String>();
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

  public ProposalSummary confirm(
      SessionReference session, String id, String operation, String digest) {
    // 按归属检查后的冻结类型路由批准；各端口继续校验会话、摘要、幂等与版本。
    ProposalSummary actionProposal = approvals.inspect(session.ownerId(), id);
    if (actionProposal.kind().equals(VALUE_MCP_ACTION)) {
      String clientOperationId = uuid(operation);
      return external.approve(session, id, clientOperationId, digest);
    }
    ProposalSummary captureProposal = approvals.inspect(session.ownerId(), id);
    if (captureProposal.kind().equals(CAPTURE)) {
      String clientOperationId = uuid(operation);
      return approvals.confirmCapture(session, id, clientOperationId, digest);
    }
    String clientOperationId = uuid(operation);
    String body = approvals.body(session.ownerId(), id);
    if (actionProposal.kind().equals(CREATE)) {
      CreateProposalContent content = JsonUtils.fromJson(body, CreateProposalContent.class);
      return approvals.confirmCreate(session, id, clientOperationId, digest, content);
    }
    EditProposalContent content = JsonUtils.fromJson(body, EditProposalContent.class);
    return approvals.confirm(session, id, clientOperationId, digest, content);
  }

  public ProposalSummary reject(
      SessionReference session, String id, String operation, String digest) {
    String clientOperationId = uuid(operation);
    return approvals.reject(session, id, clientOperationId, digest);
  }

  public ProposalSummary operation(String owner, String operation) {
    String clientOperationId = uuid(operation);
    return approvals.operation(owner, clientOperationId);
  }
}

package com.donts.backend.agent.application.mcp;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.LockedProposalContext;
import com.donts.backend.agent.application.approval.dto.McpAccessDetail;
import com.donts.backend.agent.application.approval.dto.McpAccessProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.mcp.dto.McpBusinessGrantView;
import com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.mcp.service.McpBusinessResource;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 不可变的 MCP 访问请求与用户批准后恢复原任务的事务边界。 */
@Service
@RequiredArgsConstructor
public class McpAccessRequests {
  /** 通用提案持久化和会话任务事件。 */
  private final ApprovalStore approvals;

  /** 账号授权和本次任务范围的原子写入。 */
  private final McpBusinessAccess access;

  /** 原运行围栏核验。 */
  private final McpBusinessAccessStore business;

  /** 可信设备身份。 */
  private final ExecutionIdentity identity;

  public ProposalSummary prepare(RunLease lease, String callId, String service, String reason) {
    return prepare(lease, callId, service, reason, null);
  }

  public ProposalSummary prepare(
      RunLease lease, String callId, String service, String reason, String suggestedResource) {
    String cleanService = clean(service, 80);
    String cleanReason = clean(reason, 400);
    String suggestion =
        suggestedResource == null || suggestedResource.isBlank()
            ? null
            : McpBusinessResource.normalize(cleanService, suggestedResource);
    McpAccessProposalContent content =
        new McpAccessProposalContent(new McpAccessDetail(cleanService, cleanReason, suggestion));
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(callId)
            .baseRevision(0L)
            .summary("批准连接访问")
            .content(content)
            .build();
    return approvals.prepare(command);
  }

  @Transactional
  public ProposalSummary authorize(
      SessionReference session,
      String proposalId,
      String operationId,
      String digest,
      String connectionId,
      String resource) {
    String operation = uuid(operationId);
    String connection = uuid(connectionId);
    String target = clean(resource, 150);
    LockedProposalContext ctx = approvals.lockForDecision(session.ownerId(), proposalId);
    ProposalSummary proposal = ctx.proposal();
    if (!(ctx.content() instanceof McpAccessProposalContent pending)
        || digest == null
        || !digest.equals(proposal.digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!session.digest().equals(ctx.taskSessionDigest()) || !identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    String fingerprint =
        ContentDigests.sha256(JsonUtils.toCanonicalJson(List.of(digest, connection, target)));
    String action = ApprovalAction.AUTHORIZE_MCP.getCode();
    Optional<ProposalSummary> retry =
        approvals.checkOperation(
            session.ownerId(), operation, proposalId, action + ":" + fingerprint);
    if (retry.isPresent()) {
      return retry.get();
    }
    if (!ProposalStatus.PENDING.getCode().equals(proposal.status())
        || !TaskStatus.WAITING_CONFIRMATION.getCode().equals(ctx.taskStatus())
        || ctx.taskGoalRevision() != proposal.goalRevision()
        || !business.sameFence(session.ownerId(), proposal.id())
        || !proposal.expiresAt().isAfter(Instant.now())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    McpBusinessGrantView grant =
        access.authorize(
            session, proposal.taskId(), pending.access().service(), connection, target);
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.MCP_ACCESS.getCode())
            .targetId(grant.id())
            .operationId(operation)
            .revision(1L)
            .resultHash(
                ContentDigests.sha256(
                    JsonUtils.toCanonicalJson(List.of(grant.connectionId(), grant.resource()))))
            .changedBlockIds(List.of())
            .build();
    approvals.markResolved(proposal.id(), ProposalStatus.APPLIED, receipt, null);
    approvals.recordOperation(
        session.ownerId(), operation, proposal.id(), ApprovalAction.AUTHORIZE_MCP, fingerprint);
    approvals.requeueIfIdleAndNotify(
        session.ownerId(),
        proposal.taskId(),
        proposal.goalRevision(),
        ConversationEventKind.RESULT);
    return approvals.inspect(session.ownerId(), proposal.id());
  }

  private static String clean(String value, int max) {
    if (value == null || value.isBlank() || value.length() > max || value.indexOf(0) >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.strip();
  }

  private static String uuid(String value) {
    try {
      return UUID.fromString(value).toString();
    } catch (RuntimeException failure) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}

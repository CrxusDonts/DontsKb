package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.dto.SystemActionProposalContent;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.capture.api.CaptureAgentApi.Snapshot;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi.EditReceipt;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;

/** 提案正式业务写入与 Bypass/设备授权自动应用协作者（由事务化 {@link ProposalDecisions} 内部调用）。 */
@RequiredArgsConstructor
final class ProposalWriteApplier {
  /** 提案持久化端口。 */
  private final ApprovalStore approvals;

  /** 知识库公开创建入口。 */
  private final KnowledgeApi knowledge;

  /** 知识库公开基准修订校验与正文提交入口。 */
  private final KnowledgeEditApi edits;

  /** 收集模块公开条目创建入口。 */
  private final CaptureAgentApi captures;

  /** 设备会话级收集自动授权存储端口。 */
  private final CaptureGrantStore captureGrants;

  /** 可信设备会话与撤销状态核验入口。 */
  private final ExecutionIdentity identity;

  /** 通用系统操作领域执行器注册表。 */
  private final SystemActionExecutorRegistry systemActions;

  boolean autoCaptureInsideFence(RunLease lease, String proposalId, boolean bypass) {
    // 1. 核对提案归属当前运行目标修订且确为收集条目类型。
    ProposalSummary proposal = approvals.inspect(lease.ownerId(), proposalId);
    if (!proposal.taskId().equals(lease.taskId())
        || proposal.goalRevision() != lease.goalRevision()
        || ProposalKind.fromCode(proposal.kind()) != ProposalKind.CAPTURE_NOTE) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status = ProposalStatus.fromCode(proposal.status());
    if (status == ProposalStatus.APPLIED) {
      return true;
    }
    if (status != ProposalStatus.PENDING) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String grantId = null;
    if (bypass) {
      requireActiveLeaseSession(lease);
    } else {
      // 2. 仅消费准入时冻结且当前设备仍有效的收集授权；无有效授权则暂停等待人工确认。
      Optional<String> grant = captureGrants.lockActive(lease);
      if (grant.isEmpty()) {
        return false;
      }
      grantId = grant.get();
    }
    if (!proposal.expiresAt().isAfter(Instant.now())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 3. 通过公开收集 API 创建条目并同事务提交回执、授权/自动批准记录与事件。
    ProposalContent content = approvals.readContent(lease.ownerId(), proposalId);
    if (!(content instanceof CaptureNoteContent captureContent)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    OperationReceipt receipt = applyCapture(lease.ownerId(), proposalId, captureContent.note());
    if (bypass) {
      approvals.markAutoApplied(proposalId, receipt);
    } else {
      approvals.markResolved(proposalId, ProposalStatus.APPLIED, receipt, null);
      approvals.recordUsedGrant(proposalId, grantId);
    }
    approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.APPROVAL);
    return true;
  }

  AutoApplyDocumentResult autoApplyDocumentInsideFence(RunLease lease, String proposalId) {
    requireActiveLeaseSession(lease);
    ProposalSummary proposal = approvals.inspect(lease.ownerId(), proposalId);
    ProposalKind kind = ProposalKind.fromCode(proposal.kind());
    if (!proposal.taskId().equals(lease.taskId())
        || proposal.goalRevision() != lease.goalRevision()
        || (kind != ProposalKind.DOCUMENT_CREATE && kind != ProposalKind.DOCUMENT_EDIT)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status = ProposalStatus.fromCode(proposal.status());
    if (status == ProposalStatus.APPLIED) {
      return AutoApplyDocumentResult.APPLIED;
    }
    if (status == ProposalStatus.CONFLICTED) {
      return AutoApplyDocumentResult.CONFLICTED;
    }
    if (status != ProposalStatus.PENDING || !proposal.expiresAt().isAfter(Instant.now())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalContent content = approvals.readContent(lease.ownerId(), proposalId);
    OperationReceipt receipt =
        switch (content) {
          case DocumentCreateContent createContent ->
              applyDocumentCreate(lease.ownerId(), createContent.payload());
          case DocumentEditContent editContent -> {
            if (!edits.currentRevision(
                lease.ownerId(), editContent.documentId(), proposal.baseRevision())) {
              approvals.markResolved(proposalId, ProposalStatus.CONFLICTED, null, null);
              approvals.invalidatePending(proposal.taskId(), ProposalStatus.CANCELLED);
              yield null;
            }
            yield applyDocumentEdit(
                lease.ownerId(), editContent.documentId(), editContent.payload());
          }
          default -> throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        };
    if (receipt == null) {
      return AutoApplyDocumentResult.CONFLICTED;
    }
    approvals.markAutoApplied(proposalId, receipt);
    approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.APPROVAL);
    return AutoApplyDocumentResult.APPLIED;
  }

  OperationReceipt createAutoApprovedCreateInsideFence(
      RunLease lease, String callId, CreateProposalContent content) {
    requireActiveLeaseSession(lease);
    content.content();
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(callId)
            .targetId(content.operationId())
            .baseRevision(0L)
            .summary("新建页面：" + content.title())
            .content(new DocumentCreateContent(content))
            .build();
    ProposalSummary proposal = approvals.prepare(command);
    if (ProposalStatus.APPLIED.getCode().equals(proposal.status()) && proposal.receipt() != null) {
      return proposal.receipt();
    }
    OperationReceipt receipt = applyDocumentCreate(lease.ownerId(), content);
    approvals.markAutoApplied(proposal.id(), receipt);
    approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.APPROVAL);
    return receipt;
  }

  Optional<OperationReceipt> createAutoApprovedEditInsideFence(
      RunLease lease, String callId, String documentId, EditProposalContent content) {
    requireActiveLeaseSession(lease);
    if (!edits.currentRevision(lease.ownerId(), documentId, content.plan().baseRevision())) {
      return Optional.empty();
    }
    String summary = "修改文章：" + content.prepared().before().title();
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(callId)
            .targetId(documentId)
            .baseRevision(content.plan().baseRevision())
            .summary(summary)
            .content(new DocumentEditContent(documentId, content))
            .build();
    ProposalSummary proposal = approvals.prepare(command);
    if (ProposalStatus.APPLIED.getCode().equals(proposal.status()) && proposal.receipt() != null) {
      return Optional.of(proposal.receipt());
    }
    OperationReceipt receipt = applyDocumentEdit(lease.ownerId(), documentId, content);
    approvals.markAutoApplied(proposal.id(), receipt);
    approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.APPROVAL);
    return Optional.of(receipt);
  }

  OperationReceipt applyDocumentCreate(String ownerId, CreateProposalContent create) {
    DocumentSnapshot saved =
        knowledge.createDocument(
            ownerId, create.operationId(), create.title(), create.content(), null, null);
    String resultHash =
        ContentDigests.sha256(
            JsonUtils.toCanonicalJson(Map.of("title", saved.title(), "content", saved.content())));
    return OperationReceipt.builder()
        .action(ProposalKind.DOCUMENT_CREATE.getCode())
        .targetId(saved.id())
        .operationId(create.operationId())
        .revision(saved.revision())
        .resultHash(resultHash)
        .changedBlockIds(
            saved.content().editor().children().stream().map(n -> n.blockId()).toList())
        .build();
  }

  OperationReceipt applyDocumentEdit(String ownerId, String documentId, EditProposalContent edit) {
    CommitContentEdit command =
        new CommitContentEdit(edit.plan(), edit.prepared().preview().digest());
    EditReceipt saved = edits.commit(ownerId, documentId, command);
    return OperationReceipt.builder()
        .action(ProposalKind.DOCUMENT_EDIT.getCode())
        .targetId(saved.documentId())
        .operationId(saved.operationId())
        .revision(saved.revision())
        .resultHash(saved.resultHash())
        .changedBlockIds(saved.changedBlockIds())
        .segment(edit.segment())
        .build();
  }

  OperationReceipt applyCapture(String ownerId, String proposalId, Note note) {
    // 使用提案标识作为业务幂等键，收集条目创建与提案回执在调用方事务中原子提交。
    Snapshot saved = captures.createNote(ownerId, proposalId, note);
    return OperationReceipt.builder()
        .action(ProposalKind.CAPTURE_NOTE.getCode())
        .targetId(saved.id())
        .operationId(proposalId)
        .revision(saved.revision())
        .resultHash(ContentDigests.sha256(JsonUtils.toJson(saved)))
        .changedBlockIds(List.of())
        .build();
  }

  OperationReceipt applySystemAction(
      String ownerId, String proposalId, SystemActionPayload payload) {
    return systemActions.execute(ownerId, proposalId, payload);
  }

  OperationReceipt createAutoApprovedSystemActionInsideFence(
      RunLease lease, String callId, SystemActionPayload payload) {
    if (payload == null
        || payload.detail() == null
        || payload.detail().requiresExplicitApproval()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    requireActiveLeaseSession(lease);
    PrepareProposalCommand command =
        PrepareProposalCommand.builder()
            .lease(lease)
            .callId(callId)
            .targetId(payload.targetId())
            .baseRevision(0L)
            .summary(
                ProposalDetailProjector.excerpt(
                    payload.detail().title() + "：" + payload.detail().summary(), 200))
            .content(new SystemActionProposalContent(payload))
            .build();
    ProposalSummary proposal = approvals.prepare(command);
    if (ProposalStatus.APPLIED.getCode().equals(proposal.status()) && proposal.receipt() != null) {
      return proposal.receipt();
    }
    OperationReceipt receipt = systemActions.execute(lease.ownerId(), proposal.id(), payload);
    approvals.markAutoApplied(proposal.id(), receipt);
    approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.APPROVAL);
    return receipt;
  }

  private void requireActiveLeaseSession(RunLease lease) {
    if (!identity.isActive(new SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }
}

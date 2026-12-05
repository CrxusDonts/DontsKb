package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.LockedProposalContext;
import com.donts.backend.agent.application.approval.dto.McpAccessProposalContent;
import com.donts.backend.agent.application.approval.dto.McpActionProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputProtocol;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskStatus;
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
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 提案决断与正式业务写入编排服务：通过穷尽 switch(ProposalContent) 协调知识文档、收集条目、
 * 作品绑定、外部 MCP 派发与用户澄清恢复，保持会话行锁、幂等表、设备会话复核与状态事件的单一事务原子性。
 */
@Service
@RequiredArgsConstructor
public class ProposalDecisions {
  /** 修订冲突阻断原因编码。 */
  private static final String REASON_REVISION_CONFLICT = "revision_conflict";

  /** 用户拒绝提案阻断原因编码。 */
  private static final String REASON_PROPOSAL_REJECTED = "proposal_rejected";

  /** 文档确认幂等重放时可直接返回的非待批终态集合。 */
  private static final EnumSet<ProposalStatus> DOCUMENT_IDEMPOTENT_STATUSES =
      EnumSet.of(ProposalStatus.APPLIED, ProposalStatus.CONFLICTED, ProposalStatus.EXPIRED);

  /** 收集/用户交互确认幂等重放时可直接返回的终态集合。 */
  private static final EnumSet<ProposalStatus> GENERAL_TERMINAL_STATUSES =
      EnumSet.of(
          ProposalStatus.APPLIED,
          ProposalStatus.EXPIRED,
          ProposalStatus.REJECTED,
          ProposalStatus.CANCELLED);

  /** 提案纯持久化端口。 */
  private final ApprovalStore approvals;

  /** 外部 MCP 操作审批与核实端口。 */
  private final ExternalActionStore external;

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

  /** 运行租约围栏端口（用于自动收集应用）。 */
  private final TaskFence fence;

  /**
   * 批准一条待确认提案，按强类型 ProposalContent 穷尽分派正式业务写入并在同一事务提交回执与续跑状态。
   *
   * @param session 发起批准的可信设备会话
   * @param proposalId 提案标识
   * @param operationId 幂等操作标识（已校验为 UUID）
   * @param digest 必须匹配的提案正文摘要
   * @return 决断后的提案公开摘要
   */
  @Transactional
  public ProposalSummary confirm(
      SessionReference session, String proposalId, String operationId, String digest) {
    // 1. 先检查提案类型；MCP 外部操作有独立的异步派发队列与连接锁协议，用户澄清禁止走 confirm。
    ProposalSummary initial = approvals.inspect(session.ownerId(), proposalId);
    ProposalKind initialKind = ProposalKind.fromCode(initial.kind());
    if (initialKind == ProposalKind.USER_INPUT || initialKind == ProposalKind.MCP_ACCESS) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (initialKind == ProposalKind.MCP_ACTION) {
      return external.approve(session, proposalId, operationId, digest);
    }

    // 2. 在会话锁内核对决策幂等表与提案摘要；终态提案按类型规则幂等返回。
    LockedProposalContext ctx = approvals.lockForDecision(session.ownerId(), proposalId);
    String fingerprint = ApprovalAction.CONFIRM.getCode() + ":" + digest;
    approvals.checkOperation(session.ownerId(), operationId, proposalId, fingerprint);
    ProposalSummary proposal = ctx.proposal();
    if (digest == null || !digest.equals(proposal.digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status = ProposalStatus.fromCode(proposal.status());
    if (status != ProposalStatus.PENDING) {
      EnumSet<ProposalStatus> allowedTerminal =
          ctx.content().kind() == ProposalKind.CAPTURE_NOTE
              ? GENERAL_TERMINAL_STATUSES
              : DOCUMENT_IDEMPOTENT_STATUSES;
      if (allowedTerminal.contains(status)) {
        return proposal;
      }
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }

    // 3. 复核发起设备与任务绑定设备的有效性、任务等待状态及目标修订；超期提案直接过期阻塞。
    validateActiveDecisionState(session, ctx, digest);
    if (!proposal.expiresAt().isAfter(Instant.now())) {
      approvals.recordOperation(
          session.ownerId(), operationId, proposalId, ApprovalAction.CONFIRM, digest);
      return failAndBlock(
          session.ownerId(),
          proposal,
          ProposalStatus.EXPIRED,
          TaskBlockerCode.PROPOSAL_EXPIRED.getCode());
    }

    // 4. 穷尽分派强类型 ProposalContent 执行正式业务写入并产出权威回执。
    OperationReceipt receipt = executeConfirmWrite(session, ctx, operationId, digest);
    if (receipt == null) {
      // 编辑基准修订冲突已在分支内记录 CONFLICTED 并阻塞任务。
      return approvals.inspect(session.ownerId(), proposalId);
    }

    // 5. 在同一事务内保存提案 APPLIED 回执、幂等操作记录，并按工作流/普通任务规则完结或重新入队。
    approvals.markResolved(proposalId, ProposalStatus.APPLIED, receipt, null);
    approvals.recordOperation(
        session.ownerId(), operationId, proposalId, ApprovalAction.CONFIRM, digest);
    if (ctx.workflowBacked()
        && (ctx.content().kind() == ProposalKind.DOCUMENT_CREATE
            || ctx.content().kind() == ProposalKind.DOCUMENT_EDIT)) {
      String answer = ctx.content().kind() == ProposalKind.DOCUMENT_CREATE ? "文章已创建。" : "图表已更新。";
      String evidence = JsonUtils.toJson(Map.of("policy", "document_workflow", "receipt", receipt));
      approvals.completeWorkflowTask(
          session.ownerId(), proposal.taskId(), proposal.goalRevision(), answer, evidence);
    } else {
      approvals.requeueIfIdleAndNotify(
          session.ownerId(),
          proposal.taskId(),
          proposal.goalRevision(),
          ConversationEventKind.RESULT);
    }
    return approvals.inspect(session.ownerId(), proposalId);
  }

  /**
   * 尝试在运行租约内自动应用收集提案；当 bypass 为 true 时跳过设备级授权检查并标记 autoApproved，
   * 否则仅消费本设备有效收集授权，未命中返回 false 等待人工确认。
   *
   * @param lease 当前运行租约
   * @param proposalId 收集提案标识
   * @param bypass 是否为 Bypass 模式
   * @return 自动应用成功返回 true
   */
  @Transactional
  public boolean autoCapture(RunLease lease, String proposalId, boolean bypass) {
    return fence.fenced(
        lease,
        () -> {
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
            if (!identity.isActive(new SessionReference(lease.ownerId(), lease.sessionDigest()))) {
              throw new BusinessException(ErrorCode.UNAUTHENTICATED);
            }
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
          OperationReceipt receipt =
              applyCaptureWrite(lease.ownerId(), proposalId, captureContent.note());
          if (bypass) {
            approvals.markAutoApplied(proposalId, receipt);
          } else {
            approvals.markResolved(proposalId, ProposalStatus.APPLIED, receipt, null);
            approvals.recordUsedGrant(proposalId, grantId);
          }
          approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.RESULT);
          return true;
        });
  }

  /**
   * Bypass 模式下在运行租约内自动应用文档新建/编辑提案。
   * 遇编辑基准修订冲突时仅标记提案 CONFLICTED 并作废同任务其他待批提案，由执行引擎交回 TaskRunner 收口。
   *
   * @param lease 当前运行租约
   * @param proposalId 文档提案标识
   * @return 自动应用结果（已应用或修订冲突）
   */
  @Transactional
  public AutoApplyDocumentResult autoApplyDocument(RunLease lease, String proposalId) {
    return fence.fenced(
        lease,
        () -> {
          if (!identity.isActive(new SessionReference(lease.ownerId(), lease.sessionDigest()))) {
            throw new BusinessException(ErrorCode.UNAUTHENTICATED);
          }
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
                    applyDocumentCreateWrite(lease.ownerId(), proposalId, createContent.payload());
                case DocumentEditContent editContent -> {
                  if (!edits.currentRevision(
                      lease.ownerId(), editContent.documentId(), proposal.baseRevision())) {
                    approvals.markResolved(proposalId, ProposalStatus.CONFLICTED, null, null);
                    approvals.invalidatePending(proposal.taskId(), ProposalStatus.CANCELLED);
                    yield null;
                  }
                  yield applyDocumentEditWrite(
                      lease.ownerId(), proposalId, editContent.documentId(), editContent.payload());
                }
                default -> throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
              };
          if (receipt == null) {
            return AutoApplyDocumentResult.CONFLICTED;
          }
          approvals.markAutoApplied(proposalId, receipt);
          approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.RESULT);
          return AutoApplyDocumentResult.APPLIED;
        });
  }

  /**
   * Bypass 模式下单事务创建自动批准的新建文档提案并立即调用 KnowledgeApi 落盘。
   *
   * @param lease 当前运行租约
   * @param callId 工具调用标识
   * @param content 新建文档提案内容
   * @return 权威落盘回执
   */
  @Transactional
  public OperationReceipt createAutoApprovedCreate(
      RunLease lease, String callId, CreateProposalContent content) {
    return fence.fenced(
        lease,
        () -> {
          if (!identity.isActive(new SessionReference(lease.ownerId(), lease.sessionDigest()))) {
            throw new BusinessException(ErrorCode.UNAUTHENTICATED);
          }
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
          if (ProposalStatus.APPLIED.getCode().equals(proposal.status())
              && proposal.receipt() != null) {
            return proposal.receipt();
          }
          OperationReceipt receipt =
              applyDocumentCreateWrite(lease.ownerId(), proposal.id(), content);
          approvals.markAutoApplied(proposal.id(), receipt);
          approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.RESULT);
          return receipt;
        });
  }

  /**
   * Bypass 模式下单事务校验修订、创建自动批准的文档编辑提案并立即调用 KnowledgeEditApi 落盘；
   * 基准修订已漂移时零写入并返回空。
   *
   * @param lease 当前运行租约
   * @param callId 工具调用标识
   * @param documentId 目标文档标识
   * @param content 文档编辑提案内容
   * @return 权威落盘回执，基准修订漂移时返回空
   */
  @Transactional
  public Optional<OperationReceipt> createAutoApprovedEdit(
      RunLease lease, String callId, String documentId, EditProposalContent content) {
    return fence.fenced(
        lease,
        () -> {
          if (!identity.isActive(new SessionReference(lease.ownerId(), lease.sessionDigest()))) {
            throw new BusinessException(ErrorCode.UNAUTHENTICATED);
          }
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
          if (ProposalStatus.APPLIED.getCode().equals(proposal.status())
              && proposal.receipt() != null) {
            return Optional.of(proposal.receipt());
          }
          OperationReceipt receipt =
              applyDocumentEditWrite(lease.ownerId(), proposal.id(), documentId, content);
          approvals.markAutoApplied(proposal.id(), receipt);
          approvals.appendTaskEvent(lease.ownerId(), lease.taskId(), ConversationEventKind.RESULT);
          return Optional.of(receipt);
        });
  }

  /**
   * 拒绝一条待审批提案，作废同任务其余待批提案并将任务置为受阻态。
   *
   * @param session 可信设备会话
   * @param proposalId 提案标识
   * @param operationId 幂等操作标识
   * @param digest 必须匹配的提案摘要
   * @return 拒绝后的提案摘要
   */
  @Transactional
  public ProposalSummary reject(
      SessionReference session, String proposalId, String operationId, String digest) {
    // 1. 锁定所属会话并核对拒绝操作幂等记录与摘要。
    LockedProposalContext ctx = approvals.lockForDecision(session.ownerId(), proposalId);
    String fingerprint = ApprovalAction.REJECT.getCode() + ":" + digest;
    approvals.checkOperation(session.ownerId(), operationId, proposalId, fingerprint);
    ProposalSummary proposal = ctx.proposal();
    if (ctx.content() instanceof McpAccessProposalContent
        && !session.digest().equals(ctx.taskSessionDigest())) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (digest == null || !digest.equals(proposal.digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status = ProposalStatus.fromCode(proposal.status());
    if (status == ProposalStatus.REJECTED) {
      return proposal;
    }
    // 2. 核对设备会话与任务状态后，同事务拒绝提案、作废其余提案并阻塞任务。
    validateActiveDecisionState(session, ctx, digest);
    if (status != ProposalStatus.PENDING) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    approvals.recordOperation(
        session.ownerId(), operationId, proposalId, ApprovalAction.REJECT, digest);
    approvals.markResolved(proposalId, ProposalStatus.REJECTED, null, null);
    if (ctx.content() instanceof McpAccessProposalContent) {
      approvals.requeueIfIdleAndNotify(
          session.ownerId(),
          proposal.taskId(),
          proposal.goalRevision(),
          ConversationEventKind.APPROVAL);
      return approvals.inspect(session.ownerId(), proposalId);
    }
    approvals.invalidatePending(proposal.taskId(), ProposalStatus.CANCELLED);
    approvals.blockTask(
        session.ownerId(),
        proposal.taskId(),
        REASON_PROPOSAL_REJECTED,
        ConversationEventKind.APPROVAL);
    return approvals.inspect(session.ownerId(), proposalId);
  }

  /**
   * 提交用户对结构化澄清问题的答复或跳过决定，保存回执并在无剩余待决提案时恢复任务继续执行。
   *
   * @param session 可信设备会话
   * @param proposalId 提案标识
   * @param operationId 幂等操作标识
   * @param digest 必须匹配的提案摘要
   * @param skipped 是否选择跳过
   * @param answers 用户回答列表
   * @return 更新后的提案摘要
   */
  @Transactional
  public ProposalSummary respond(
      SessionReference session,
      String proposalId,
      String operationId,
      String digest,
      boolean skipped,
      List<UserInputAnswer> answers) {
    // 1. 锁定所属会话并确认提案为 USER_INPUT 且摘要匹配。
    LockedProposalContext ctx = approvals.lockForDecision(session.ownerId(), proposalId);
    ProposalSummary proposal = ctx.proposal();
    if (!(ctx.content() instanceof UserInputProposalContent userInputContent)
        || digest == null
        || !digest.equals(proposal.digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 规范化用户提交内容并计算含答复体的操作指纹，防止同操作键覆盖不同回答。
    UserInputContent prompt = userInputContent.prompt();
    UserInputResponse normalizedNoTs =
        UserInputProtocol.normalizeSubmission(prompt, skipped, answers, null);
    String canonicalPayload =
        JsonUtils.toJson(
            Map.of("skipped", normalizedNoTs.skipped(), "answers", normalizedNoTs.answers()));
    String submissionDigest = ContentDigests.sha256(digest + ":" + canonicalPayload);
    approvals.checkOperation(
        session.ownerId(),
        operationId,
        proposalId,
        ApprovalAction.RESPOND.getCode() + ":" + submissionDigest);

    ProposalStatus status = ProposalStatus.fromCode(proposal.status());
    if (GENERAL_TERMINAL_STATUSES.contains(status)) {
      return proposal;
    }
    // 3. 核对会话、任务等待态与过期时间；有效答复持久化后唤醒任务继续执行。
    validateActiveDecisionState(session, ctx, digest);
    if (status != ProposalStatus.PENDING) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Instant now = Instant.now();
    if (!proposal.expiresAt().isAfter(now)) {
      approvals.recordOperation(
          session.ownerId(), operationId, proposalId, ApprovalAction.RESPOND, submissionDigest);
      return failAndBlock(
          session.ownerId(),
          proposal,
          ProposalStatus.EXPIRED,
          TaskBlockerCode.PROPOSAL_EXPIRED.getCode());
    }
    UserInputResponse finalResponse =
        normalizedNoTs.toBuilder().respondedAt(now.toString()).build();
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.USER_INPUT.getCode())
            .targetId(proposal.id())
            .operationId(operationId)
            .revision(1L)
            .resultHash(ContentDigests.sha256(canonicalPayload))
            .changedBlockIds(List.of())
            .build();
    approvals.markResolved(proposalId, ProposalStatus.APPLIED, receipt, finalResponse);
    approvals.recordOperation(
        session.ownerId(), operationId, proposalId, ApprovalAction.RESPOND, submissionDigest);
    approvals.requeueIfIdleAndNotify(
        session.ownerId(),
        proposal.taskId(),
        proposal.goalRevision(),
        ConversationEventKind.RESULT);
    return approvals.inspect(session.ownerId(), proposalId);
  }

  private OperationReceipt executeConfirmWrite(
      SessionReference session, LockedProposalContext ctx, String operationId, String digest) {
    ProposalSummary proposal = ctx.proposal();
    return switch (ctx.content()) {
      case DocumentCreateContent createContent ->
          applyDocumentCreateWrite(session.ownerId(), proposal.id(), createContent.payload());
      case DocumentEditContent editContent -> {
        // 既有文章编辑严格复核基准修订，修订漂移时标记 CONFLICTED 并阻塞任务，不覆盖他人修改。
        if (!edits.currentRevision(
            session.ownerId(), editContent.documentId(), proposal.baseRevision())) {
          approvals.recordOperation(
              session.ownerId(), operationId, proposal.id(), ApprovalAction.CONFIRM, digest);
          failAndBlock(
              session.ownerId(), proposal, ProposalStatus.CONFLICTED, REASON_REVISION_CONFLICT);
          yield null;
        }
        yield applyDocumentEditWrite(
            session.ownerId(), proposal.id(), editContent.documentId(), editContent.payload());
      }
      case CaptureNoteContent captureContent ->
          applyCaptureWrite(session.ownerId(), proposal.id(), captureContent.note());
      case McpActionProposalContent ignored ->
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      case McpAccessProposalContent ignored ->
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      case UserInputProposalContent ignored ->
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    };
  }

  private OperationReceipt applyDocumentCreateWrite(
      String ownerId, String proposalId, CreateProposalContent create) {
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

  private OperationReceipt applyDocumentEditWrite(
      String ownerId, String proposalId, String documentId, EditProposalContent edit) {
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

  private OperationReceipt applyCaptureWrite(String ownerId, String proposalId, Note note) {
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

  private void validateActiveDecisionState(
      SessionReference session, LockedProposalContext ctx, String digest) {
    if (!identity.isActive(session)
        || !identity.isActive(new SessionReference(session.ownerId(), ctx.taskSessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (TaskStatus.fromCode(ctx.taskStatus()) != TaskStatus.WAITING_CONFIRMATION
        || ctx.taskGoalRevision() != ctx.proposal().goalRevision()
        || !digest.equals(ctx.proposal().digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private ProposalSummary failAndBlock(
      String ownerId, ProposalSummary proposal, ProposalStatus status, String reason) {
    approvals.markResolved(proposal.id(), status, null, null);
    approvals.invalidatePending(proposal.taskId(), ProposalStatus.CANCELLED);
    approvals.blockTask(ownerId, proposal.taskId(), reason, ConversationEventKind.APPROVAL);
    return approvals.inspect(ownerId, proposal.id());
  }
}

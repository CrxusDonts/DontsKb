package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.dto.ExternalOperationStatus;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.model.ExternalReceiptStatus;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.agent.domain.mcp.service.McpBusinessResource;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimitResolver;
import com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimits;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的外部 MCP 操作排队、派发租约、回执提交与未知状态核实持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisExternalActionStore implements ExternalActionStore {
  /**
   * 外部操作队列、隔离令牌与核实预算的持久化入口。
   */
  private final ExternalActionMapper external;

  /**
   * 审批提案持久化入口，用于任务终态与待确认状态协作。
   */
  private final ApprovalMapper approvals;

  /**
   * 任务状态读取、重新入队与受阻更新的专属 Mapper。
   */
  private final TaskMapper taskMapper;

  /**
   * 会话行锁专属 Mapper。
   */
  private final ConversationMapper conversations;

  /**
   * 与业务修改共同提交的会话事件追加器。
   */
  private final ConversationEvents events;

  /**
   * MCP 连接、授权及调用快照的持久化入口。
   */
  private final McpMapper mcp;

  /**
   * 读取任务并校验执行租约。
   */
  private final TaskFence tasks;

  /**
   * MCP 连接与授权快照访问入口。
   */
  private final McpConnectionStore connections;

  /**
   * 执行 MCP 协议调用与受控工具定义校验的入口。
   */
  private final McpGateway gateway;

  /**
   * 可信设备会话身份与撤销状态查询入口。
   */
  private final ExecutionIdentity identity;

  /** 发送前按原提案参数复核业务范围。 */
  private final McpBusinessAccessStore businessAccess;

  /** 外部动作完成后通知本进程调度器。 */
  private final ObjectProvider<TaskQueueSignal> queueSignal;

  private static void invalid() {
    throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
  }

  private void requireBusinessScope(
      String owner, String task, McpConnectionData connection, McpActionContent action) {
    String resource =
        McpBusinessResource.fromArguments(connection.profile(), action.tool(), action.arguments());
    if (!businessAccess.allowed(owner, task, connection.id(), action.tool(), resource)) {
      invalid();
    }
  }

  @Override
  @Transactional
  public ProposalSummary prepare(RunLease l, String call, McpActionContent content) {
    if (l == null || call == null || call.isBlank() || call.length() > 200) {
      invalid();
    }
    // 在任务租约覆盖的事务内冻结受控写入定义，准备阶段不派发远程请求。
    return tasks.fenced(
        l,
        () -> {
          McpConnectionData c =
              connections.resolveAction(l, content.connectionId(), content.tool());
          requireBusinessScope(l.ownerId(), l.taskId(), c, content);
          if (!content.equals(gateway.actionContent(c, content.tool(), content.arguments()))) {
            invalid();
          }
          // 规范化后的提案摘要绑定完整输入，同一调用或相同写入输入不得创建第二次操作。
          String body = JsonUtils.toCanonicalJson(content);
          String digest = MybatisMcpConnectionStore.hash(body);
          ProposalRow old = approvals.byCall(l.taskId(), l.goalRevision(), call);
          if (old != null) {
            if (!old.getDigest().equals(digest)
                || ProposalKind.fromCode(old.getKind()) != ProposalKind.MCP_ACTION) {
              invalid();
            }
            return old.view();
          }
          for (ProposalRow existing : approvals.list(l.taskId())) {
            if (ProposalKind.fromCode(existing.getKind()) == ProposalKind.MCP_ACTION
                && existing.getGoalRevision() == l.goalRevision()
                && content(l.ownerId(), existing.getId()).inputHash().equals(content.inputHash())) {
              invalid();
            }
          }
          if (approvals.proposalQuotaReached(l.taskId())) {
            throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
          }
          // 只保存待确认提案；真实派发由持久队列领取后执行。
          ProposalRow p = new ProposalRow();
          p.setId(UUID.randomUUID().toString());
          p.setTaskId(l.taskId());
          p.setOwnerId(l.ownerId());
          p.setRunId(l.runId());
          p.setGoalRevision(l.goalRevision());
          p.setCallId(call);
          p.setKind(ProposalKind.MCP_ACTION.getCode());
          p.setTargetId(c.id());
          p.setBaseRevision(0L);
          p.setSummary("服务操作：" + c.name() + " / " + content.tool());
          p.setDigest(digest);
          p.setBody(body);
          approvals.insert(p);
          ProposalRow saved = approvals.get(l.ownerId(), p.getId());
          return saved.view();
        });
  }

  @Override
  @Transactional
  public ProposalSummary approve(SessionReference s, String id, String operation, String digest) {
    // 1. 先锁定所属会话，并核对设备、提案摘要和确认操作的幂等记录。
    ProposalRow p = locked(s, id, digest);
    ProposalRow prior = approvals.operation(s.ownerId(), operation);
    if (prior != null) {
      if (!prior.getId().equals(id)
          || !approvals
              .fingerprint(s.ownerId(), operation)
              .equals(ApprovalAction.CONFIRM.getCode() + ":" + digest)) {
        invalid();
      }
      return p.view();
    }
    if (ProposalStatus.fromCode(p.getStatus()) != ProposalStatus.PENDING
        || !p.getExpiresAt().isAfter(Instant.now())) {
      invalid();
    }
    TaskRow t = taskMapper.task(s.ownerId(), p.getTaskId());
    if (!p.getExpiresAt().isAfter(Instant.now())
        || TaskStatus.fromCode(t.getStatus()) != TaskStatus.WAITING_CONFIRMATION
        || t.getGoalRevision() != p.getGoalRevision()
        || !identity.isActive(new SessionReference(t.getOwnerId(), t.getSessionDigest()))) {
      invalid();
    }
    approvals.record(s.ownerId(), operation, id, ApprovalAction.CONFIRM.getCode(), digest);
    McpActionContent action = content(s.ownerId(), id);
    McpConnectionData c =
        validateActionExecutable(s.ownerId(), t.getId(), t.getSessionDigest(), action);
    if (c == null) {
      invalid();
    }
    // 2. 再核对冻结授权与当前工具定义，原子创建外部操作并推进提案状态。
    external.enqueue(id, s.ownerId(), p.getTaskId(), action.connectionId(), s.digest());
    external.proposal(id, ProposalStatus.EXECUTING.getCode(), null);
    events.appendTask(t, ConversationEventKind.APPROVAL);
    ProposalRow saved = approvals.get(s.ownerId(), id);
    return saved.view();
  }

  @Override
  @Transactional
  public void markAutoApproved(RunLease lease, String proposalId) {
    tasks.fenced(
        lease,
        () -> {
          ProposalRow row = approvals.get(lease.ownerId(), proposalId);
          if (row == null
              || !row.getTaskId().equals(lease.taskId())
              || row.getGoalRevision() != lease.goalRevision()
              || ProposalKind.fromCode(row.getKind()) != ProposalKind.MCP_ACTION) {
            invalid();
          }
          if (ProposalStatus.fromCode(row.getStatus()) == ProposalStatus.PENDING) {
            approvals.markAutoApproved(proposalId);
          }
          return null;
        });
  }

  @Override
  @Transactional
  public void enqueueAutoApproved(
      String ownerId, String taskId, long goalRevision, String sessionDigest) {
    List<ProposalRow> pending =
        approvals.listAutoApprovedPendingMcpActions(ownerId, taskId, goalRevision);
    if (pending.isEmpty()) {
      return;
    }
    TaskRow task = taskMapper.task(ownerId, taskId);
    if (task == null
        || TaskStatus.fromCode(task.getStatus()) != TaskStatus.WAITING_CONFIRMATION
        || task.getGoalRevision() != goalRevision
        || !identity.isActive(new SessionReference(ownerId, sessionDigest))) {
      return;
    }
    Instant now = Instant.now();
    for (ProposalRow row : pending) {
      if (!row.getExpiresAt().isAfter(now)) {
        continue;
      }
      try {
        McpActionContent action = content(ownerId, row.getId());
        McpConnectionData connection =
            validateActionExecutable(ownerId, taskId, task.getSessionDigest(), action);
        if (connection == null) {
          continue;
        }
        external.enqueue(row.getId(), ownerId, taskId, action.connectionId(), sessionDigest);
        external.proposal(row.getId(), ProposalStatus.EXECUTING.getCode(), null);
      } catch (BusinessException ignored) {
        // 个别提案不再满足业务范围或授权条件时保留 pending 等待人工裁决，不破坏任务收尾事务。
      }
    }
  }

  private McpConnectionData validateActionExecutable(
      String ownerId, String taskId, String taskSessionDigest, McpActionContent action) {
    McpConnectionData c = mcp.get(ownerId, action.connectionId());
    if (c == null
        || c.revokedAt() != null
        || !action.equals(gateway.actionContent(c, action.tool(), action.arguments()))) {
      return null;
    }
    requireBusinessScope(ownerId, taskId, c, action);
    List<McpScope> frozenScopes = mcp.scopes(ownerId, taskId, taskSessionDigest);
    boolean allowed =
        frozenScopes.stream()
            .anyMatch(
                v ->
                    v.connectionId().equals(c.id())
                        && v.toolName().equals(action.tool())
                        && v.catalogHash().equals(action.catalogHash()));
    return allowed ? c : null;
  }

  @Override
  @Transactional
  public Optional<ExternalActionLease> claim() {
    // 1. 过期在途操作转为待核实，不假定远程副作用已经取消。
    List<ExternalActionLease> expiring = external.expiring();
    external.expire();
    external.expiredProposals();
    for (ExternalActionLease expired : expiring) {
      events.appendTask(
          taskMapper.task(expired.ownerId(), expired.taskId()), ConversationEventKind.APPROVAL);
    }
    // 2. 领取持久操作并推进隔离令牌，随后预留实际写入预算。
    ExternalActionLease candidate = external.candidate();
    if (candidate == null) {
      return Optional.empty();
    }
    ProposalRow p = approvals.get(candidate.ownerId(), candidate.proposalId());
    if (external.claim(candidate.proposalId()) != 1) {
      return Optional.empty();
    }
    ExternalActionLease lease =
        ExternalActionLease.builder()
            .proposalId(candidate.proposalId())
            .ownerId(candidate.ownerId())
            .taskId(candidate.taskId())
            .connectionId(candidate.connectionId())
            .sessionDigest(candidate.sessionDigest())
            .fencing(candidate.fencing() + 1)
            .build();
    TaskBudgetLimits limits =
        TaskBudgetLimitResolver.resolve(taskMapper.findBudgetPolicyByTask(candidate.taskId()));
    if (external.reserve(p.getRunId(), limits.toolCalls(), limits.activeMillis()) != 1) {
      rejectBeforeDispatch(lease, "budget_exhausted_before_dispatch");
      return Optional.empty();
    }
    if (external.beginWriteReservation(lease) != 1) {
      throw new IllegalStateException("External write reservation was not recorded");
    }
    return Optional.of(lease);
  }

  @Override
  @Transactional
  public McpConnectionData authorize(ExternalActionLease l) {
    // 先锁定会话，再核对操作租约、设备授权与连接当前状态。
    TaskRow original = taskMapper.task(l.ownerId(), l.taskId());
    if (original == null
        || conversations.lockConversation(l.ownerId(), original.getConversationId()) == null) {
      invalid();
    }
    TaskRow t = taskMapper.task(l.ownerId(), l.taskId());
    ProposalRow p = approvals.get(l.ownerId(), l.proposalId());
    if (external.live(l) == null) {
      invalid();
    }
    if (!identity.isActive(new SessionReference(l.ownerId(), l.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    McpConnectionData c = mcp.lock(l.ownerId(), l.connectionId());
    if (c == null || c.revokedAt() != null) {
      invalid();
    }
    McpActionContent a = content(l.ownerId(), p.getId());
    if (!a.equals(gateway.actionContent(c, a.tool(), a.arguments()))) {
      invalid();
    }
    requireBusinessScope(l.ownerId(), l.taskId(), c, a);
    // 原目标、提案和冻结授权必须在派发时继续有效。
    if (!p.getExpiresAt().isAfter(Instant.now())
        || TaskStatus.fromCode(t.getStatus()) != TaskStatus.WAITING_CONFIRMATION
        || t.getGoalRevision() != p.getGoalRevision()
        || ProposalStatus.fromCode(p.getStatus()) != ProposalStatus.EXECUTING
        || !identity.isActive(new SessionReference(t.getOwnerId(), t.getSessionDigest()))) {
      invalid();
    }
    List<McpScope> frozenScopes = mcp.scopes(l.ownerId(), l.taskId(), t.getSessionDigest());
    boolean grant =
        frozenScopes.stream()
            .anyMatch(
                v ->
                    v.connectionId().equals(c.id())
                        && v.toolName().equals(a.tool())
                        && v.catalogHash().equals(a.catalogHash()));
    if (!grant) {
      invalid();
    }
    if (external.live(l) == null) {
      invalid();
    }
    return c;
  }

  @Override
  @Transactional
  public void finish(ExternalActionLease l, ExternalReceipt receipt) {
    ProposalRow p = approvals.get(l.ownerId(), l.proposalId());
    McpActionContent a = content(l.ownerId(), p.getId());
    // 回执绑定原提案、连接和批准的参数；标准返回值与其摘要也必须一致。
    McpActionPolicy.receipt(receipt, p.getId(), a.inputHash(), a.connectionId());
    if (receipt.result() != null
        && !MybatisMcpConnectionStore.hash(JsonUtils.toCanonicalJson(receipt.result()))
            .equals(receipt.resultHash())) {
      invalid();
    }
    ExternalReceiptStatus receiptStatus = receipt.statusEnum();
    if (receiptStatus != ExternalReceiptStatus.APPLIED
        && receiptStatus != ExternalReceiptStatus.REJECTED) {
      unknown(l);
      return;
    }
    TaskRow t = taskMapper.task(l.ownerId(), p.getTaskId());
    conversations.lockConversation(l.ownerId(), t.getConversationId());
    t = taskMapper.task(l.ownerId(), p.getTaskId());
    // 2. 在会话锁内按外部操作隔离令牌提交回执，迟到执行不能覆盖新结果。
    boolean applied = receiptStatus == ExternalReceiptStatus.APPLIED;
    OperationReceipt operation =
        applied
            ? OperationReceipt.builder()
                .action(ProposalKind.MCP_ACTION.getCode())
                .targetId(receipt.targetId())
                .operationId(receipt.operationId())
                .revision(receipt.revision())
                .resultHash(receipt.resultHash())
                .externalResult(receipt.result())
                .changedBlockIds(List.of())
                .build()
            : null;
    String receiptJson = JsonUtils.toJson(receipt);
    ExternalOperationStatus operationStatus =
        applied ? ExternalOperationStatus.APPLIED : ExternalOperationStatus.REJECTED;
    if (external.finish(l, operationStatus.getCode(), receiptJson) != 1) {
      return;
    }
    settleWriteReservation(l, p, false);
    // 3. 提案回执、任务重新排队或阻塞与状态事件共同提交。
    String operationJson = operation == null ? null : JsonUtils.toJson(operation);
    ProposalStatus proposalStatus = applied ? ProposalStatus.APPLIED : ProposalStatus.REJECTED;
    external.proposal(p.getId(), proposalStatus.getCode(), operationJson);
    if (TaskStatus.fromCode(t.getStatus()) == TaskStatus.WAITING_CONFIRMATION
        && t.getGoalRevision() == p.getGoalRevision()) {
      if (operation == null) {
        taskMapper.forceTaskStatus(
            t.getId(), TaskStatus.BLOCKED.getCode(), null, "external_action_rejected");
      } else if (!approvals.pending(t.getId(), t.getGoalRevision())) {
        taskMapper.requeue(t.getId());
        TaskQueueSignal signal = queueSignal == null ? null : queueSignal.getIfAvailable();
        if (signal != null) {
          signal.afterCommitWake();
        }
      }
    }
    events.appendTask(t, ConversationEventKind.APPROVAL);
  }

  @Override
  @Transactional
  public void unknown(ExternalActionLease l) {
    TaskRow t = taskMapper.task(l.ownerId(), l.taskId());
    if (t == null) {
      return;
    }
    conversations.lockConversation(l.ownerId(), t.getConversationId());
    if (external.finish(l, ExternalOperationStatus.UNKNOWN.getCode(), null) == 1) {
      external.proposal(l.proposalId(), ProposalStatus.UNKNOWN.getCode(), null);
      events.appendTask(t, ConversationEventKind.APPROVAL);
    }
  }

  @Override
  @Transactional
  public void rejectBeforeDispatch(ExternalActionLease l, String reason) {
    TaskRow original = taskMapper.task(l.ownerId(), l.taskId());
    if (original == null) {
      return;
    }
    conversations.lockConversation(l.ownerId(), original.getConversationId());
    TaskRow task = taskMapper.task(l.ownerId(), l.taskId());
    ProposalRow proposal = approvals.get(l.ownerId(), l.proposalId());
    String reasonJson = JsonUtils.toJson(Map.of("reason", reason));
    if (external.rejectBeforeDispatch(l, reasonJson) != 1) {
      return;
    }
    settleWriteReservation(l, proposal, true);
    external.proposal(l.proposalId(), ProposalStatus.REJECTED.getCode(), null);
    if (TaskStatus.fromCode(task.getStatus()) == TaskStatus.WAITING_CONFIRMATION
        && task.getGoalRevision() == proposal.getGoalRevision()) {
      taskMapper.forceTaskStatus(task.getId(), TaskStatus.BLOCKED.getCode(), null, reason);
    }
    events.appendTask(task, ConversationEventKind.APPROVAL);
  }

  private void settleWriteReservation(
      ExternalActionLease lease, ProposalRow proposal, boolean beforeDispatch) {
    Long refund = external.settleWriteReservation(lease, beforeDispatch);
    if (refund != null
        && refund > 0
        && external.refundWriteReservation(proposal.getRunId(), refund) != 1) {
      throw new IllegalStateException("External write time settlement failed");
    }
  }

  private ProposalRow locked(SessionReference s, String id, String digest) {
    if (!identity.isActive(s)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    ProposalRow p = approvals.get(s.ownerId(), id);
    if (p == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    TaskRow t = taskMapper.task(s.ownerId(), p.getTaskId());
    conversations.lockConversation(s.ownerId(), t.getConversationId());
    p = approvals.get(s.ownerId(), id);
    if (ProposalKind.fromCode(p.getKind()) != ProposalKind.MCP_ACTION
        || !p.getDigest().equals(digest)) {
      invalid();
    }
    return p;
  }

  private McpActionContent content(String owner, String id) {
    ProposalRow row = approvals.get(owner, id);
    if (row == null
        || row.getBody() == null
        || !MybatisMcpConnectionStore.hash(row.getBody()).equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return JsonUtils.fromJson(row.getBody(), McpActionContent.class);
  }
}

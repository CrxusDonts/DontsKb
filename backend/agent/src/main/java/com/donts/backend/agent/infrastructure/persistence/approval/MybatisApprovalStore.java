package com.donts.backend.agent.infrastructure.persistence.approval;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.LockedProposalContext;
import com.donts.backend.agent.application.approval.dto.McpAccessDetail;
import com.donts.backend.agent.application.approval.dto.McpAccessProposalContent;
import com.donts.backend.agent.application.approval.dto.McpActionProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.dto.SystemActionProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.approval.dto.UserInputProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskDeliveryRow;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.google.common.base.Utf8;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 审批与用户澄清提案的纯 MyBatis 持久化适配器：仅负责会话锁、幂等表、强类型 ProposalContent 编解码、
 * 提案状态与事件追加，不含任何跨业务模块写入编排（已全部迁入应用层 ProposalDecisions）。
 */
@Repository
@RequiredArgsConstructor
public class MybatisApprovalStore implements ApprovalStore {
  /** 提案正文 UTF-8 字节上限（4 MiB）。 */
  private static final int MAX_BODY_BYTES = 4 * 1024 * 1024;

  /** 提案表与决策幂等表 Mapper。 */
  private final ApprovalMapper mapper;

  /** 任务行查询、重新入队与状态更新 Mapper。 */
  private final TaskMapper tasks;

  /** 会话行锁 Mapper。 */
  private final ConversationMapper conversations;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 运行租约围栏端口。 */
  private final TaskFence fence;

  /** 可选的私有附件读取入口，用于加载卸载到对象存储的提案正文。 */
  private final ObjectProvider<AssetApi> assets;

  /** 提案解决后唤醒本进程后台任务调度器的信号器。 */
  private final ObjectProvider<TaskQueueSignal> queueSignal;

  /**
   * 在存储边界编码强类型提案内容的底层载荷 JSON，与外部派发和断点回放保持同一线格式与 SHA-256 摘要。
   *
   * @param content 强类型提案内容
   * @return 规范载荷 JSON 字符串
   */
  public static String encodeBody(ProposalContent content) {
    if (content == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return switch (content) {
      case DocumentCreateContent create -> JsonUtils.toJson(create.payload());
      case DocumentEditContent edit -> JsonUtils.toJson(edit.payload());
      case CaptureNoteContent capture -> JsonUtils.toJson(capture.note());
      case McpActionProposalContent mcp -> JsonUtils.toCanonicalJson(mcp.action());
      case UserInputProposalContent userInput -> JsonUtils.toJson(userInput.prompt());
      case McpAccessProposalContent access -> JsonUtils.toCanonicalJson(access.access());
      case SystemActionProposalContent systemAction ->
          JsonUtils.toCanonicalJson(systemAction.payload());
    };
  }

  private static ProposalContent decodeBody(ProposalKind kind, String targetId, String body) {
    return switch (kind) {
      case DOCUMENT_CREATE ->
          new DocumentCreateContent(JsonUtils.fromJson(body, CreateProposalContent.class));
      case DOCUMENT_EDIT ->
          new DocumentEditContent(targetId, JsonUtils.fromJson(body, EditProposalContent.class));
      case CAPTURE_NOTE -> new CaptureNoteContent(JsonUtils.fromJson(body, Note.class));
      case MCP_ACTION ->
          new McpActionProposalContent(JsonUtils.fromJson(body, McpActionContent.class));
      case MCP_ACCESS ->
          new McpAccessProposalContent(JsonUtils.fromJson(body, McpAccessDetail.class));
      case USER_INPUT ->
          new UserInputProposalContent(JsonUtils.fromJson(body, UserInputContent.class));
      case SYSTEM_ACTION ->
          new SystemActionProposalContent(JsonUtils.fromJson(body, SystemActionPayload.class));
    };
  }

  @Override
  @Transactional
  public ProposalSummary prepare(PrepareProposalCommand command) {
    // 1. 在会话锁与运行租约围栏内校验调用键并编码不可变载荷与摘要。
    if (command == null || command.lease() == null || command.content() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    RunLease lease = command.lease();
    return fence.fenced(lease, () -> prepareFenced(command, lease));
  }

  private ProposalSummary prepareFenced(PrepareProposalCommand command, RunLease lease) {
    TaskRow task = tasks.task(lease.ownerId(), lease.taskId());
    if (task == null || task.isReadOnly() || task.getGoalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String callId = command.callId();
    if (StringUtils.isBlank(callId) || callId.length() > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String body = encodeBody(command.content());
    if (Utf8.encodedLength(body) > MAX_BODY_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String digest = ContentDigests.sha256(body);
    PreparedProposalBody staged = command.body();
    if (staged != null && !digest.equals(staged.digest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 按 (taskId, goalRevision, callId) 幂等复用既有提案，载荷或目标变化时拒绝。
    ProposalKind kind = command.content().kind();
    String proposalId = staged == null ? UUID.randomUUID().toString() : staged.id();
    String targetId =
        StringUtils.isBlank(command.targetId()) ? proposalId : command.targetId().strip();
    ProposalRow previous = mapper.byCall(lease.taskId(), lease.goalRevision(), callId);
    if (previous != null) {
      verifyMatchingPrevious(previous, kind, targetId, digest);
      return previous.view();
    }
    if (mapper.proposalQuotaReached(lease.taskId())) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 3. 写入不可变提案行（附带可选 deliveryId 与附件卸载引用）。
    ProposalRow row = buildProposalRow(command, lease, proposalId, kind, targetId, digest, body);
    if (kind == ProposalKind.DOCUMENT_EDIT || kind == ProposalKind.DOCUMENT_CREATE) {
      bindDocumentDelivery(lease, row, kind);
    }
    persistProposalRow(row, kind, staged);
    return require(lease.ownerId(), row.getId()).view();
  }

  private void bindDocumentDelivery(RunLease lease, ProposalRow row, ProposalKind kind) {
    for (TaskDeliveryRow item :
        tasks.listDeliveries(lease.ownerId(), lease.taskId(), lease.goalRevision())) {
      if (!item.kind().equals(kind.getCode())) {
        continue;
      }
      DeliveryRequirement requirement = item.requirement();
      boolean matches =
          requirement instanceof CreateDocumentRequirement
              || requirement instanceof EditRequirement edit
                  && edit.documentId().equals(row.getTargetId())
                  && edit.baseRevision() == row.getBaseRevision();
      if (matches && (row.getDeliveryId() == null || row.getDeliveryId().equals(item.id()))) {
        row.setDeliveryId(item.id());
        return;
      }
    }
    if (row.getDeliveryId() != null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private static void verifyMatchingPrevious(
      ProposalRow previous, ProposalKind kind, String targetId, String digest) {
    boolean targetMatches =
        kind == ProposalKind.USER_INPUT
            || kind == ProposalKind.MCP_ACCESS
            || targetId.equals(previous.getTargetId());
    if (ProposalKind.fromCode(previous.getKind()) != kind
        || !previous.getDigest().equals(digest)
        || !targetMatches) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private static ProposalRow buildProposalRow(
      PrepareProposalCommand command,
      RunLease lease,
      String proposalId,
      ProposalKind kind,
      String targetId,
      String digest,
      String body) {
    ProposalRow row = new ProposalRow();
    row.setId(proposalId);
    row.setTaskId(lease.taskId());
    row.setOwnerId(lease.ownerId());
    row.setRunId(lease.runId());
    row.setGoalRevision(lease.goalRevision());
    row.setCallId(command.callId());
    row.setKind(kind.getCode());
    row.setTargetId(targetId);
    row.setBaseRevision(command.baseRevision());
    row.setSummary(command.summary());
    row.setDigest(digest);
    row.setBody(body);
    row.setDeliveryId(command.deliveryId());
    return row;
  }

  private void persistProposalRow(ProposalRow row, ProposalKind kind, PreparedProposalBody staged) {
    if (kind == ProposalKind.USER_INPUT) {
      mapper.insertUserInput(row);
    } else {
      mapper.insert(row);
    }
    if (staged != null && staged.assetId() != null) {
      mapper.offload(row.getId(), staged.assetId());
    }
  }

  @Override
  public Optional<ProposalSummary> byCall(
      String ownerId, String taskId, long goalRevision, String callId) {
    ProposalRow row = mapper.byCall(taskId, goalRevision, callId);
    if (row != null && !row.getOwnerId().equals(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return Optional.ofNullable(row).map(ProposalRow::view);
  }

  @Override
  public ProposalSummary inspect(String ownerId, String proposalId) {
    return require(ownerId, proposalId).view();
  }

  @Override
  public List<ProposalSummary> listForTask(String ownerId, String taskId) {
    TaskRow task = tasks.task(ownerId, taskId);
    if (task == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return mapper.list(taskId).stream().map(ProposalRow::view).toList();
  }

  @Override
  public ProposalContent readContent(String ownerId, String proposalId) {
    ProposalRow row = require(ownerId, proposalId);
    String verifiedBody = loadVerifiedBody(ownerId, row);
    return decodeBody(ProposalKind.fromCode(row.getKind()), row.getTargetId(), verifiedBody);
  }

  @Override
  public String body(String ownerId, String proposalId) {
    ProposalRow row = require(ownerId, proposalId);
    return loadVerifiedBody(ownerId, row);
  }

  @Override
  public UserInputDetail userInput(String ownerId, String proposalId) {
    ProposalRow row = require(ownerId, proposalId);
    if (ProposalKind.fromCode(row.getKind()) != ProposalKind.USER_INPUT) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    UserInputContent content =
        JsonUtils.fromJson(loadVerifiedBody(ownerId, row), UserInputContent.class);
    UserInputResponse response =
        row.getResponse() == null
            ? null
            : JsonUtils.fromJson(row.getResponse(), UserInputResponse.class);
    return UserInputDetail.builder()
        .title(content.title())
        .context(content.context())
        .questions(content.questions())
        .response(response)
        .build();
  }

  @Override
  @Transactional
  public void offload(RunLease lease, String proposalId, String assetId) {
    fence.fenced(
        lease,
        () -> {
          ProposalRow row = require(lease.ownerId(), proposalId);
          if (!row.getTaskId().equals(lease.taskId())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          mapper.offload(proposalId, assetId);
          return null;
        });
  }

  @Override
  public List<ProposalResolution> resolutions(RunLease lease) {
    TaskRow task = tasks.task(lease.ownerId(), lease.taskId());
    if (task == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return mapper.list(lease.taskId()).stream()
        .filter(row -> row.getGoalRevision() == lease.goalRevision())
        .map(row -> resolution(lease, row))
        .toList();
  }

  private ProposalResolution resolution(RunLease lease, ProposalRow row) {
    OperationReceipt receipt = row.view().receipt();
    String response = row.getResponse();
    if (receipt != null && ProposalKind.MCP_ACCESS.getCode().equals(row.getKind())) {
      response =
          mapper.mcpAccessResponse(
              lease.ownerId(), lease.taskId(), lease.goalRevision(), receipt.targetId());
    }
    return ProposalResolution.builder()
        .proposalId(row.getId())
        .callId(row.getCallId())
        .goalRevision(row.getGoalRevision())
        .status(row.getStatus())
        .receipt(receipt)
        .response(response)
        .build();
  }

  @Override
  public ProposalSummary operation(String ownerId, String operationId) {
    ProposalRow row = mapper.operation(ownerId, operationId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.view();
  }

  @Override
  public LockedProposalContext lockForDecision(String ownerId, String proposalId) {
    // 严格保持“先查归属 -> 锁定所属会话 FOR UPDATE -> 重读提案与任务 -> 一次性解码强类型载荷”的锁顺序。
    ProposalRow original = require(ownerId, proposalId);
    TaskRow initialTask = tasks.task(ownerId, original.getTaskId());
    if (initialTask == null
        || conversations.lockConversation(ownerId, initialTask.getConversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    ProposalRow lockedProposal = require(ownerId, proposalId);
    TaskRow lockedTask = tasks.task(ownerId, lockedProposal.getTaskId());
    if (lockedTask == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (lockedTask.isReadOnly() && "pending".equals(lockedProposal.getStatus())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String rawBody = loadVerifiedBody(ownerId, lockedProposal);
    ProposalContent content =
        decodeBody(
            ProposalKind.fromCode(lockedProposal.getKind()), lockedProposal.getTargetId(), rawBody);
    return LockedProposalContext.builder()
        .proposal(lockedProposal.view())
        .content(content)
        .conversationId(lockedTask.getConversationId())
        .taskStatus(lockedTask.getStatus())
        .taskSessionDigest(lockedTask.getSessionDigest())
        .taskGoalRevision(lockedTask.getGoalRevision())
        .workflowBacked(lockedTask.workflowSource() != null)
        .rawBody(rawBody)
        .build();
  }

  @Override
  public Optional<ProposalSummary> checkOperation(
      String ownerId, String operationId, String proposalId, String expectedFingerprint) {
    ProposalRow previous = mapper.operation(ownerId, operationId);
    if (previous == null) {
      return Optional.empty();
    }
    String storedFingerprint = mapper.fingerprint(ownerId, operationId);
    if (!previous.getId().equals(proposalId) || !expectedFingerprint.equals(storedFingerprint)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(previous.view());
  }

  @Override
  public void recordOperation(
      String ownerId, String operationId, String proposalId, ApprovalAction action, String digest) {
    mapper.record(ownerId, operationId, proposalId, action.getCode(), digest);
  }

  @Override
  public void markResolved(
      String proposalId,
      ProposalStatus status,
      OperationReceipt receipt,
      UserInputResponse response) {
    String receiptJson = receipt == null ? null : JsonUtils.toJson(receipt);
    if (response != null) {
      String responseJson = JsonUtils.toJson(response);
      mapper.resolveWithResponse(proposalId, status.getCode(), receiptJson, responseJson);
    } else {
      mapper.resolve(proposalId, status.getCode(), receiptJson);
    }
  }

  @Override
  public void markAutoApplied(String proposalId, OperationReceipt receipt) {
    String receiptJson = receipt == null ? null : JsonUtils.toJson(receipt);
    mapper.resolveAutoApproved(proposalId, ProposalStatus.APPLIED.getCode(), receiptJson);
  }

  @Override
  public void recordUsedGrant(String proposalId, String grantId) {
    mapper.usedGrant(proposalId, grantId);
  }

  @Override
  public void invalidatePending(String taskId, ProposalStatus status) {
    mapper.invalidate(taskId, status.getCode());
  }

  @Override
  public boolean hasPending(String taskId, long goalRevision) {
    return mapper.pending(taskId, goalRevision);
  }

  @Override
  public void completeWorkflowTask(
      String ownerId, String taskId, long goalRevision, String answer, String evidenceJson) {
    tasks.insertTaskResult(taskId, goalRevision, answer, evidenceJson);
    tasks.forceTaskStatus(taskId, TaskStatus.COMPLETED.getCode(), answer, null);
    TaskRow saved = tasks.task(ownerId, taskId);
    events.appendTask(saved, ConversationEventKind.RESULT);
  }

  @Override
  public void blockTask(
      String ownerId, String taskId, String blocker, ConversationEventKind eventKind) {
    tasks.forceTaskStatus(taskId, TaskStatus.BLOCKED.getCode(), null, blocker);
    TaskRow saved = tasks.task(ownerId, taskId);
    events.appendTask(saved, eventKind);
  }

  @Override
  public void requeueIfIdleAndNotify(
      String ownerId, String taskId, long goalRevision, ConversationEventKind eventKind) {
    if (!mapper.pending(taskId, goalRevision)) {
      tasks.requeue(taskId);
      TaskQueueSignal signal = queueSignal == null ? null : queueSignal.getIfAvailable();
      if (signal != null) {
        signal.afterCommitWake();
      }
    }
    TaskRow saved = tasks.task(ownerId, taskId);
    events.appendTask(saved, eventKind);
  }

  @Override
  public void appendTaskEvent(String ownerId, String taskId, ConversationEventKind eventKind) {
    TaskRow saved = tasks.task(ownerId, taskId);
    events.appendTask(saved, eventKind);
  }

  private String loadVerifiedBody(String ownerId, ProposalRow row) {
    // 内联与附件原文均以同一 SHA-256 摘要核验，防止正文被替换。
    String data = row.getBody();
    if (data == null) {
      AssetApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      data = new String(api.read(ownerId, row.getAssetId()).bytes(), StandardCharsets.UTF_8);
    }
    if (!ContentDigests.sha256(data).equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return data;
  }

  private ProposalRow require(String ownerId, String proposalId) {
    ProposalRow row = mapper.get(ownerId, proposalId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }
}

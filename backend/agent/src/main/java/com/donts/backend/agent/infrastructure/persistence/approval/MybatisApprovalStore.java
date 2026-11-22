package com.donts.backend.agent.infrastructure.persistence.approval;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.approval.dto.UserInputProtocol;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.task.dto.AgentExecutionOutcome;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.task.AgentMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.asset.api.AssetApi;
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
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisApprovalStore implements ApprovalStore {
  /** 提案完成后唤醒可继续执行的任务。 */
  private com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal queueSignal;

  @org.springframework.beans.factory.annotation.Autowired
  public void setTaskQueueSignal(
      com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal signal) {
    this.queueSignal = signal;
  }

  /**
   * 收集条目提案无固定已有目标时的占位目标标识。
   */
  private static final String TARGET_NEW_INBOX = "new-inbox";

  /**
   * 提案确认因过期而失败时的原因编码。
   */
  private static final String REASON_PROPOSAL_EXPIRED = "proposal_expired";

  /**
   * 收集模块公开业务入口，用于校验和创建收集条目。
   */
  private final CaptureAgentApi captures;

  /**
   * 设备会话范围内的收集授权入口。
   */
  private final CaptureGrantStore captureGrants;

  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final ApprovalMapper mapper;

  /**
   * 读取任务和会话，用于校验归属、状态和锁。
   */
  private final AgentMapper agents;

  /**
   * 与业务修改共同提交的会话事件追加器。
   */
  private final ConversationEvents events;

  /**
   * 读取任务并校验执行租约。
   */
  private final TaskFence tasks;

  /**
   * 知识模块公开编辑入口，负责预览确认与业务回执。
   */
  private final KnowledgeEditApi edits;

  /**
   * 公开知识创建入口，复用创建幂等、导航和历史事务。
   */
  private final KnowledgeApi knowledge;

  /**
   * 可信设备会话身份与撤销状态查询入口。
   */
  private final ExecutionIdentity identity;

  /**
   * 可选的私有附件访问入口。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 正文与作品在同一业务事务绑定。
   */
  private final DocumentArtifactStore documentArtifacts;

  private static String sha(String data) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(data.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  @Override
  @Transactional
  public ProposalSummary prepare(
      ExecutionLease lease, String call, String document, EditProposalContent content) {
    return freeze(lease, call, document, content);
  }

  @Override
  @Transactional
  public ProposalSummary prepareCreate(
      ExecutionLease lease, String call, CreateProposalContent content) {
    if (lease.requireKind() != TaskKind.AGENT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return freeze(lease, call, content.operationId(), content);
  }

  private ProposalSummary freeze(
      ExecutionLease lease, String call, String document, Object content) {
    return freeze(lease, call, document, content, null);
  }

  @Override
  @Transactional
  public ProposalSummary freezeWorkflow(
      ExecutionLease lease, String target, Object content, PreparedProposalBody body) {
    return freeze(lease, body.id(), target, content, body);
  }

  private ProposalSummary freeze(
      ExecutionLease lease,
      String call,
      String document,
      Object content,
      PreparedProposalBody staged) {
    // 在有效租约和会话锁覆盖的事务中准备提案，不在准备阶段执行业务修改。
    return tasks.fenced(
        lease,
        () -> {
          if (call == null || call.isBlank() || call.length() > 200) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          // 1. 固定正文与摘要，按工具调用标识核对重复提案的输入一致性。
          String body = JsonUtils.toJson(content);
          if (body.getBytes(StandardCharsets.UTF_8).length > 4 * 1024 * 1024) {
            throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
          }
          String digest = sha(body);
          if (staged != null && !digest.equals(staged.digest())) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          ProposalRow previous = mapper.byCall(lease.taskId(), lease.goalRevision(), call);
          if (previous != null) {
            if (!previous.getDigest().equals(digest) || !previous.getTargetId().equals(document)) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            return previous.view();
          }
          if (mapper.count(lease.taskId()) >= 10) {
            throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
          }
          // 2. 保存不可变提案及目标修订，后续确认只能执行用户看到的内容。
          ProposalRow row = new ProposalRow();
          row.setId(staged == null ? UUID.randomUUID().toString() : staged.id());
          row.setTaskId(lease.taskId());
          row.setOwnerId(lease.ownerId());
          row.setRunId(lease.runId());
          row.setGoalRevision(lease.goalRevision());
          row.setCallId(call);
          row.setTargetId(document);
          if (content instanceof CreateProposalContent create) {
            row.setKind(ProposalKind.DOCUMENT_CREATE.getCode());
            row.setBaseRevision(0);
            row.setSummary("新建页面：" + create.title());
          } else {
            EditProposalContent edit = (EditProposalContent) content;
            row.setKind(ProposalKind.DOCUMENT_EDIT.getCode());
            row.setBaseRevision(edit.plan().baseRevision());
            row.setSummary("修改文章：" + edit.prepared().before().title());
          }
          row.setDigest(digest);
          row.setBody(body);
          mapper.insert(row);
          if (staged != null && staged.assetId() != null) {
            mapper.offload(row.getId(), staged.assetId());
          }
          ProposalRow saved = mapper.get(lease.ownerId(), row.getId());
          return saved.view();
        });
  }

  @Override
  @Transactional
  public ProposalSummary prepareCapture(ExecutionLease lease, String call, Note note) {
    if (lease.requireKind() != TaskKind.AGENT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Note checked = captures.validateNote(note.title(), note.text());
    return tasks.fenced(
        lease,
        () -> {
          if (call == null || call.isBlank() || call.length() > 200) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          String body = JsonUtils.toJson(checked);
          String digest = sha(body);
          ProposalRow previous = mapper.byCall(lease.taskId(), lease.goalRevision(), call);
          if (previous != null) {
            if (ProposalKind.fromCode(previous.getKind()) != ProposalKind.CAPTURE_NOTE
                || !previous.getDigest().equals(digest)) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            return previous.view();
          }
          if (mapper.count(lease.taskId()) >= 10) {
            throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
          }
          ProposalRow row = new ProposalRow();
          row.setId(UUID.randomUUID().toString());
          row.setTaskId(lease.taskId());
          row.setOwnerId(lease.ownerId());
          row.setRunId(lease.runId());
          row.setGoalRevision(lease.goalRevision());
          row.setCallId(call);
          row.setKind(ProposalKind.CAPTURE_NOTE.getCode());
          row.setTargetId(TARGET_NEW_INBOX);
          row.setBaseRevision(0);
          row.setSummary("新建收集条目：" + (checked.title() == null ? "文字条目" : checked.title()));
          row.setDigest(digest);
          row.setBody(body);
          mapper.insert(row);
          ProposalRow saved = require(lease.ownerId(), row.getId());
          return saved.view();
        });
  }

  @Override
  @Transactional
  public boolean autoCapture(ExecutionLease lease, String id) {
    return tasks.fenced(
        lease,
        () -> {
          ProposalRow row = require(lease.ownerId(), id);
          if (!row.getTaskId().equals(lease.taskId())
              || row.getGoalRevision() != lease.goalRevision()
              || ProposalKind.fromCode(row.getKind()) != ProposalKind.CAPTURE_NOTE) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          ProposalStatus status = ProposalStatus.fromCode(row.getStatus());
          if (status == ProposalStatus.APPLIED) {
            return true;
          }
          if (status != ProposalStatus.PENDING) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          // 自动执行只消费准入时冻结且当前设备仍有效的授权；没有授权则等待确认。
          Optional<String> grant = captureGrants.lockActive(lease);
          if (grant.isEmpty()) {
            return false;
          }
          if (!row.getExpiresAt().isAfter(Instant.now())) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          // 3. 创建收集、保存回执和确认操作后再重新排队，事件与业务写入共同提交。
          applyCapture(row);
          mapper.usedGrant(id, grant.get());
          events.appendTask(
              agents.task(lease.ownerId(), lease.taskId()), ConversationEventKind.RESULT);
          return true;
        });
  }

  @Override
  @Transactional
  public ProposalSummary confirmCapture(
      SessionReference session, String id, String operation, String digest) {
    // 1. 锁定所属会话并核对确认幂等键，终态提案直接返回既有结果。
    ProposalRow row = locked(session.ownerId(), id, operation, ApprovalAction.CONFIRM, digest);
    ProposalStatus status = ProposalStatus.fromCode(row.getStatus());
    if (EnumSet.of(
            ProposalStatus.APPLIED,
            ProposalStatus.EXPIRED,
            ProposalStatus.REJECTED,
            ProposalStatus.CANCELLED)
        .contains(status)) {
      return row.view();
    }
    // 2. 重新核对设备授权、目标修订与提案摘要，避免确认过时内容。
    TaskRow task = agents.task(session.ownerId(), row.getTaskId());
    validate(session, task, row, digest);
    if (status != ProposalStatus.PENDING
        || ProposalKind.fromCode(row.getKind()) != ProposalKind.CAPTURE_NOTE) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!row.getExpiresAt().isAfter(Instant.now())) {
      mapper.record(session.ownerId(), operation, id, ApprovalAction.CONFIRM.getCode(), digest);
      return fail(row, ProposalStatus.EXPIRED, REASON_PROPOSAL_EXPIRED);
    }
    applyCapture(row);
    mapper.record(session.ownerId(), operation, id, ApprovalAction.CONFIRM.getCode(), digest);
    if (!mapper.pending(task.getId(), task.getGoalRevision())) {
      agents.requeue(task.getId());
      if (queueSignal != null) {
        queueSignal.afterCommitWake();
      }
    }
    events.appendTask(task, ConversationEventKind.RESULT);
    ProposalRow resolved = require(session.ownerId(), id);
    return resolved.view();
  }

  private void completeWorkflow(TaskRow task, ProposalKind kind, OperationReceipt receipt) {
    String answer = kind == ProposalKind.DOCUMENT_CREATE ? "文章已创建。" : "图表已更新。";
    String evidence = JsonUtils.toJson(Map.of("policy", "document_workflow", "receipt", receipt));
    agents.result(task.getId(), task.getGoalRevision(), answer, evidence);
    agents.executionOutcome(
        task.getId(), JsonUtils.toJson(new AgentExecutionOutcome(answer, true, null)));
    agents.finishTask(task.getId(), TaskStatus.COMPLETED.getCode(), answer, null);
  }

  private void applyCapture(ProposalRow row) {
    Note note = JsonUtils.fromJson(body(row.getOwnerId(), row.getId()), Note.class);
    // 使用提案标识作为业务幂等键，收集条目与提案回执在调用方事务中共同提交。
    Snapshot saved = captures.createNote(row.getOwnerId(), row.getId(), note);
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.CAPTURE_NOTE.getCode())
            .targetId(saved.id())
            .operationId(row.getId())
            .revision(saved.revision())
            .resultHash(sha(JsonUtils.toJson(saved)))
            .changedBlockIds(List.of())
            .build();
    String receiptJson = JsonUtils.toJson(receipt);
    mapper.resolve(row.getId(), ProposalStatus.APPLIED.getCode(), receiptJson);
  }

  @Override
  public Optional<ProposalSummary> byCall(String owner, String task, long revision, String call) {
    ProposalRow row = mapper.byCall(task, revision, call);
    if (row != null && !row.getOwnerId().equals(owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return Optional.ofNullable(row).map(ProposalRow::view);
  }

  @Override
  public ProposalSummary inspect(String owner, String id) {
    ProposalRow row = require(owner, id);
    return row.view();
  }

  @Override
  public String body(String owner, String id) {
    ProposalRow row = require(owner, id);
    // 内联和附件原文使用同一摘要核验，确认时不接受被替换的正文。
    String data = row.getBody();
    if (data == null) {
      AssetApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      data = new String(api.read(owner, row.getAssetId()).bytes(), StandardCharsets.UTF_8);
    }
    if (!sha(data).equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return data;
  }

  @Override
  @Transactional
  public void offload(ExecutionLease lease, String id, String asset) {
    tasks.fenced(
        lease,
        () -> {
          ProposalRow row = require(lease.ownerId(), id);
          if (!row.getTaskId().equals(lease.taskId())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          mapper.offload(id, asset);
          return null;
        });
  }

  @Override
  @Transactional
  public ProposalSummary confirm(
      SessionReference session,
      String id,
      String operation,
      String digest,
      EditProposalContent content) {
    return confirmDocument(session, id, operation, digest, content);
  }

  @Override
  @Transactional
  public ProposalSummary confirmCreate(
      SessionReference session,
      String id,
      String operation,
      String digest,
      CreateProposalContent content) {
    return confirmDocument(session, id, operation, digest, content);
  }

  private ProposalSummary confirmDocument(
      SessionReference session, String id, String operation, String digest, Object content) {
    // 1. 在会话锁内核对确认操作与提案摘要，已完成请求返回原有回执。
    ProposalRow row = locked(session.ownerId(), id, operation, ApprovalAction.CONFIRM, digest);
    ProposalStatus status = ProposalStatus.fromCode(row.getStatus());
    if (status != ProposalStatus.PENDING) {
      if (EnumSet.of(ProposalStatus.APPLIED, ProposalStatus.CONFLICTED, ProposalStatus.EXPIRED)
          .contains(status)) {
        return row.view();
      }
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    TaskRow task = agents.task(session.ownerId(), row.getTaskId());
    validate(session, task, row, digest);
    if (!sha(JsonUtils.toJson(content)).equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!row.getExpiresAt().isAfter(Instant.now())) {
      mapper.record(session.ownerId(), operation, id, ApprovalAction.CONFIRM.getCode(), digest);
      return fail(row, ProposalStatus.EXPIRED, REASON_PROPOSAL_EXPIRED);
    }
    OperationReceipt receipt;
    ProposalKind kind = ProposalKind.fromCode(row.getKind());
    if (kind == ProposalKind.DOCUMENT_CREATE && content instanceof CreateProposalContent create) {
      DocumentSnapshot saved =
          knowledge.createDocument(
              session.ownerId(),
              create.operationId(),
              create.title(),
              create.content(),
              null,
              null);
      String resultHash =
          sha(
              JsonUtils.toCanonicalJson(
                  Map.of("title", saved.title(), "content", saved.content())));
      receipt =
          OperationReceipt.builder()
              .action(ProposalKind.DOCUMENT_CREATE.getCode())
              .targetId(saved.id())
              .operationId(create.operationId())
              .revision(saved.revision())
              .resultHash(resultHash)
              .changedBlockIds(
                  saved.content().editor().children().stream().map(n -> n.blockId()).toList())
              .build();
    } else if (kind == ProposalKind.DOCUMENT_EDIT && content instanceof EditProposalContent edit) {
      // 2. 旧编辑提案仍要求原修订有效；新建页面没有已有修订可比较。
      if (!edits.currentRevision(session.ownerId(), row.getTargetId(), row.getBaseRevision())) {
        mapper.record(session.ownerId(), operation, id, ApprovalAction.CONFIRM.getCode(), digest);
        return fail(row, ProposalStatus.CONFLICTED, "revision_conflict");
      }
      CommitContentEdit command =
          new CommitContentEdit(edit.plan(), edit.prepared().preview().digest());
      EditReceipt saved = edits.commit(session.ownerId(), row.getTargetId(), command);
      receipt =
          OperationReceipt.builder()
              .action(ProposalKind.DOCUMENT_EDIT.getCode())
              .targetId(saved.documentId())
              .operationId(saved.operationId())
              .revision(saved.revision())
              .resultHash(saved.resultHash())
              .changedBlockIds(saved.changedBlockIds())
              .build();
    } else {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    documentArtifacts.bind(session.ownerId(), id);
    // 4. 编辑回执、确认幂等记录、重新排队和事件与正文修改共同提交。
    String receiptJson = JsonUtils.toJson(receipt);
    mapper.resolve(id, ProposalStatus.APPLIED.getCode(), receiptJson);
    mapper.record(session.ownerId(), operation, id, ApprovalAction.CONFIRM.getCode(), digest);
    if (task.workflowSource() != null) {
      completeWorkflow(task, kind, receipt);
    } else if (!mapper.pending(task.getId(), task.getGoalRevision())) {
      agents.requeue(task.getId());
      if (queueSignal != null) {
        queueSignal.afterCommitWake();
      }
    }
    events.appendTask(agents.task(session.ownerId(), task.getId()), ConversationEventKind.RESULT);
    ProposalRow resolved = require(session.ownerId(), id);
    return resolved.view();
  }

  @Override
  @Transactional
  public ProposalSummary reject(
      SessionReference session, String id, String operation, String digest) {
    // 在同一会话锁下记录拒绝并使其他提案失效，任务受阻而不执行任何提案内容。
    ProposalRow row = locked(session.ownerId(), id, operation, ApprovalAction.REJECT, digest);
    ProposalStatus status = ProposalStatus.fromCode(row.getStatus());
    if (status == ProposalStatus.REJECTED) {
      return row.view();
    }
    TaskRow task = agents.task(session.ownerId(), row.getTaskId());
    validate(session, task, row, digest);
    if (status != ProposalStatus.PENDING) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    mapper.record(session.ownerId(), operation, id, ApprovalAction.REJECT.getCode(), digest);
    mapper.resolve(id, ProposalStatus.REJECTED.getCode(), null);
    mapper.invalidate(task.getId(), ProposalStatus.CANCELLED.getCode());
    agents.finishTask(task.getId(), TaskStatus.BLOCKED.getCode(), null, "proposal_rejected");
    events.appendTask(task, ConversationEventKind.APPROVAL);
    ProposalRow resolved = require(session.ownerId(), id);
    return resolved.view();
  }

  @Override
  @Transactional
  public ProposalSummary prepareUserInput(
      ExecutionLease lease, String call, UserInputContent content) {
    if (lease.requireKind() != TaskKind.AGENT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    UserInputContent normalized;
    try {
      normalized = UserInputProtocol.normalizeContent(content);
    } catch (IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return tasks.fenced(
        lease,
        () -> {
          if (call == null || call.isBlank() || call.length() > 200) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          String body = JsonUtils.toJson(normalized);
          String digest = sha(body);
          ProposalRow previous = mapper.byCall(lease.taskId(), lease.goalRevision(), call);
          if (previous != null) {
            if (ProposalKind.fromCode(previous.getKind()) != ProposalKind.USER_INPUT
                || !previous.getDigest().equals(digest)) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            return previous.view();
          }
          if (mapper.count(lease.taskId()) >= 10) {
            throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
          }
          ProposalRow row = new ProposalRow();
          String proposalId = UUID.randomUUID().toString();
          row.setId(proposalId);
          row.setTaskId(lease.taskId());
          row.setOwnerId(lease.ownerId());
          row.setRunId(lease.runId());
          row.setGoalRevision(lease.goalRevision());
          row.setCallId(call);
          row.setKind(ProposalKind.USER_INPUT.getCode());
          row.setTargetId(proposalId);
          row.setBaseRevision(0);
          row.setSummary("向用户确认：" + normalized.title());
          row.setDigest(digest);
          row.setBody(body);
          mapper.insertUserInput(row);
          ProposalRow saved = require(lease.ownerId(), row.getId());
          return saved.view();
        });
  }

  @Override
  public UserInputDetail userInput(String owner, String id) {
    ProposalRow row = require(owner, id);
    if (ProposalKind.fromCode(row.getKind()) != ProposalKind.USER_INPUT) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    UserInputContent content = JsonUtils.fromJson(body(owner, id), UserInputContent.class);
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
  public ProposalSummary respondUserInput(
      SessionReference session,
      String id,
      String operation,
      String digest,
      boolean skipped,
      List<UserInputAnswer> answers) {
    ProposalRow original = require(session.ownerId(), id);
    TaskRow lockedTask = agents.task(session.ownerId(), original.getTaskId());
    if (lockedTask == null
        || agents.lockConversation(session.ownerId(), lockedTask.getConversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    ProposalRow row = require(session.ownerId(), id);
    if (ProposalKind.fromCode(row.getKind()) != ProposalKind.USER_INPUT
        || digest == null
        || !digest.equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    UserInputContent content =
        JsonUtils.fromJson(body(session.ownerId(), id), UserInputContent.class);
    UserInputResponse normalizedNoTs =
        UserInputProtocol.normalizeSubmission(content, skipped, answers, null);
    String canonicalPayload =
        JsonUtils.toJson(
            Map.of("skipped", normalizedNoTs.skipped(), "answers", normalizedNoTs.answers()));
    String submissionDigest = sha(digest + ":" + canonicalPayload);
    ProposalRow previous = mapper.operation(session.ownerId(), operation);
    if (previous != null
        && (!previous.getId().equals(id)
            || !mapper
                .fingerprint(session.ownerId(), operation)
                .equals(ApprovalAction.RESPOND.getCode() + ":" + submissionDigest))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status = ProposalStatus.fromCode(row.getStatus());
    if (EnumSet.of(
            ProposalStatus.APPLIED,
            ProposalStatus.EXPIRED,
            ProposalStatus.REJECTED,
            ProposalStatus.CANCELLED)
        .contains(status)) {
      return row.view();
    }
    TaskRow task = agents.task(session.ownerId(), row.getTaskId());
    validate(session, task, row, digest);
    if (status != ProposalStatus.PENDING) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Instant now = Instant.now();
    if (!row.getExpiresAt().isAfter(now)) {
      mapper.record(
          session.ownerId(), operation, id, ApprovalAction.RESPOND.getCode(), submissionDigest);
      return fail(row, ProposalStatus.EXPIRED, REASON_PROPOSAL_EXPIRED);
    }
    UserInputResponse finalResponse =
        normalizedNoTs.toBuilder().respondedAt(now.toString()).build();
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(ProposalKind.USER_INPUT.getCode())
            .targetId(row.getId())
            .operationId(operation)
            .revision(1L)
            .resultHash(sha(canonicalPayload))
            .changedBlockIds(List.of())
            .build();
    mapper.resolveWithResponse(
        id,
        ProposalStatus.APPLIED.getCode(),
        JsonUtils.toJson(receipt),
        JsonUtils.toJson(finalResponse));
    mapper.record(
        session.ownerId(), operation, id, ApprovalAction.RESPOND.getCode(), submissionDigest);
    if (!mapper.pending(task.getId(), task.getGoalRevision())) {
      agents.requeue(task.getId());
      if (queueSignal != null) {
        queueSignal.afterCommitWake();
      }
    }
    events.appendTask(agents.task(session.ownerId(), task.getId()), ConversationEventKind.RESULT);
    return require(session.ownerId(), id).view();
  }

  @Override
  public List<ProposalResolution> resolutions(ExecutionLease lease) {
    TaskRow task = agents.task(lease.ownerId(), lease.taskId());
    if (task == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<ProposalRow> rows = mapper.list(lease.taskId());
    return rows.stream()
        .map(
            row ->
                new ProposalResolution(
                    row.getCallId(),
                    row.getGoalRevision(),
                    row.getStatus(),
                    row.view().receipt(),
                    row.getResponse()))
        .toList();
  }

  @Override
  public ProposalSummary operation(String owner, String operation) {
    ProposalRow row = mapper.operation(owner, operation);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.view();
  }

  private ProposalRow locked(
      String owner, String id, String operation, ApprovalAction action, String digest) {
    // 先以可信账号定位提案与会话，再在会话锁内检查操作键和摘要。
    ProposalRow original = require(owner, id);
    TaskRow task = agents.task(owner, original.getTaskId());
    if (task == null || agents.lockConversation(owner, task.getConversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    ProposalRow previous = mapper.operation(owner, operation);
    if (previous != null
        && (!previous.getId().equals(id)
            || !mapper.fingerprint(owner, operation).equals(action.getCode() + ":" + digest))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalRow row = require(owner, id);
    if (digest == null || !digest.equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return row;
  }

  private void validate(SessionReference session, TaskRow task, ProposalRow row, String digest) {
    if (!identity.isActive(session)
        || !identity.isActive(new SessionReference(task.getOwnerId(), task.getSessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (TaskStatus.fromCode(task.getStatus()) != TaskStatus.WAITING_CONFIRMATION
        || task.getGoalRevision() != row.getGoalRevision()
        || !digest.equals(row.getDigest())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private ProposalSummary fail(ProposalRow row, ProposalStatus status, String reason) {
    mapper.resolve(row.getId(), status.getCode(), null);
    mapper.invalidate(row.getTaskId(), ProposalStatus.CANCELLED.getCode());
    agents.finishTask(row.getTaskId(), TaskStatus.BLOCKED.getCode(), null, reason);
    events.appendTask(
        agents.task(row.getOwnerId(), row.getTaskId()), ConversationEventKind.APPROVAL);
    ProposalRow saved = require(row.getOwnerId(), row.getId());
    return saved.view();
  }

  private ProposalRow require(String owner, String id) {
    ProposalRow row = mapper.get(owner, id);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }
}

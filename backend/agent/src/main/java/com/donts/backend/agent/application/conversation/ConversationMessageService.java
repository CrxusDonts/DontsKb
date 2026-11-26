package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.ConversationMessageRoute.Plan;
import com.donts.backend.agent.application.conversation.ConversationStatusResponder.StatusReply;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnJob;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.PostMessageResolution;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationTurnQueue;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowAdmission;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 统一会话消息受理与路由编排服务（POST /api/v1/agent/conversations/{id}/messages）。 严格遵循“先幂等校验 -> 准备无锁外部事实 ->
 * 单事务原子提交消息、关联任务与事件”的处理顺序：
 *
 * <ul>
 *   <li>状态问答（status_query 或自然进度追问）：零沙箱、零新任务、零预算扣减直接返回权威答复；
 *   <li>继续执行（resume）：定位受阻任务与预期修订，核对无未知外部操作后恢复（已运行则平稳答复）；
 *   <li>引导或修改（steer / targetRef / 改旧版）：运行中推进目标修订，已完成成果建立关联任务并保留来源版本，目标歧义时先问一句澄清；
 *   <li>新要求（new_task / 独立 auto）：原子写入用户消息并经单一 EnqueueTaskCommand 入队。
 * </ul>
 */
@Service
@RequiredArgsConstructor
public class ConversationMessageService {
  /** 单次任务准入最多自动冻结的文档/收集上下文材料数量。 */
  private static final int MAX_FROZEN_MATERIALS = 5;

  /** 可信执行身份入口。 */
  private final ExecutionIdentity identity;

  /** 会话消息、快照与引用索引持久化端口。 */
  private final ConversationStore conversations;

  /** 任务准入、引导、恢复与查询持久化端口。 */
  private final TaskStore tasks;

  /** 零副作用状态问答响应器。 */
  private final ConversationStatusResponder statusResponder;

  /** 会话引用归属核验与摘要解析服务。 */
  private final ConversationReferences referenceService;

  /** 知识文档与收集材料冻结服务。 */
  private final KnowledgeMaterials materials;

  /** 沙箱执行输入准入校验服务。 */
  private final SandboxAdmissions sandboxes;

  /** 解析已核验会话引用对应的原始资产。 */
  private final WorkspaceOutputs workspaceOutputs;

  /** 编程式事务模板，确保准备阶段与原子提交阶段边界清晰。 */
  private final TransactionTemplate transactions;

  /** 将显式动作或首轮答复转换为已校验的提交计划。 */
  private final ConversationMessageRouter router;

  /** 持久异步轮次状态，用于与同步入口保持幂等和顺序。 */
  private final ConversationTurnQueue turnQueue;

  /** 合并本实例同时收到的同一消息重试；数据库会话锁校验跨实例最终写入。 */
  private final ConcurrentHashMap<MessageOperation, PendingMessage> operations =
      new ConcurrentHashMap<>();

  /**
   * @param fingerprint 同一操作必须匹配的请求指纹
   * @param result 同时提交的同一请求共享的回执
   */
  private record PendingMessage(String fingerprint, CompletableFuture<MessageAcceptedView> result) {
    MessageAcceptedView await(String expected) {
      if (!fingerprint.equals(expected)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      try {
        return result.join();
      } catch (CompletionException failed) {
        if (failed.getCause() instanceof RuntimeException cause) {
          throw cause;
        }
        throw failed;
      }
    }
  }

  /**
   * @param owner 会话归属账号
   * @param conversation 会话标识
   * @param operation 客户端操作标识
   */
  private record MessageOperation(String owner, String conversation, String operation) {}

  /**
   * 受理一条统一会话消息，按幂等键、显式动作或自然语言上下文完成分派并原子返回受理回执。
   *
   * @param raw 客户端提交的原始消息命令
   * @return 权威受理回执（含分派结果、用户消息、可选即时助手消息、可选任务快照与最新序号）
   */
  public MessageAcceptedView postMessage(PostMessageCommand raw) {
    // 1. 捕获可信身份、规范化完整输入并计算稳定请求指纹。
    SessionReference session = identity.capture();
    ConversationMessageRequest req = ConversationMessageRequest.normalize(raw);

    MessageOperation key =
        new MessageOperation(session.ownerId(), req.conversationId(), req.operationId());
    PendingMessage pending = new PendingMessage(req.fingerprint(), new CompletableFuture<>());
    PendingMessage running = operations.putIfAbsent(key, pending);
    if (running != null) {
      return running.await(req.fingerprint());
    }
    try {
      MessageAcceptedView result = postMessage(session, req);
      pending.result().complete(result);
      return result;
    } catch (RuntimeException | Error failure) {
      pending.result().completeExceptionally(failure);
      throw failure;
    } finally {
      operations.remove(key, pending);
    }
  }

  private MessageAcceptedView postMessage(
      SessionReference session, ConversationMessageRequest req) {
    // 2. 优先无副作用核对幂等操作键；重放命中直接重建原回执，不触发任何准备或写入。
    Optional<ConversationMessageView> existing =
        conversations.findMessageByOperationWithFingerprint(
            session.ownerId(), req.conversationId(), req.operationId(), req.fingerprint());
    if (existing.isPresent()) {
      Optional<ConversationTurnJob> job =
          turnQueue.find(session.ownerId(), req.conversationId(), req.operationId());
      if (job.isPresent()
          && ("queued".equals(job.get().status()) || "running".equals(job.get().status()))) {
        return queued(session.ownerId(), req.conversationId(), existing.get());
      }
      return replayAccepted(session.ownerId(), req.conversationId(), existing.get());
    }
    if (turnQueue.hasPending(session.ownerId(), req.conversationId())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }

    // 3. 事务外确定本次消息关系和操作，提交时继续核对幂等与资源归属。
    ConversationMessageRoute route = router.route(session, req);
    return commitRoute(session, route);
  }

  MessageAcceptedView commitRoute(SessionReference session, ConversationMessageRoute route) {
    ConversationMessageRequest routed = route.request();
    String owner = session.ownerId();
    return switch (route.plan()) {
      case Plan.Answer answer ->
          commitConversationReply(
              owner, routed, ConversationMessageKind.ANSWER, answer.text(), List.of());
      case Plan.StatusQuery statusQuery ->
          commitStatusQuery(owner, routed, statusQuery.targetTaskId());
      case Plan.AlreadyRunning running -> commitAlreadyRunning(owner, routed, running.task());
      case Plan.UnresolvedExternal unresolved ->
          commitUnresolvedExternal(owner, routed, unresolved.task());
      case Plan.Clarification clarification ->
          commitConversationReply(
              owner,
              routed,
              ConversationMessageKind.CLARIFICATION,
              clarification.text(),
              clarification.candidates());
      case Plan.Resume resume ->
          commitResume(session, routed, resume.taskId(), resume.expectedGoalRevision());
      case Plan.Steer steer ->
          commitSteer(session, routed, steer.taskId(), steer.expectedGoalRevision());
      case Plan.NewTask newTask -> prepareAndCommitNewTask(session, routed, newTask);
    };
  }

  private Optional<ConversationMessageView> lockedReplay(
      String owner, ConversationMessageRequest req) {
    conversations.lockForMessage(owner, req.conversationId());
    Optional<ConversationMessageView> existing =
        conversations.findMessageByOperationWithFingerprint(
            owner, req.conversationId(), req.operationId(), req.fingerprint());
    if (req.pendingMessageId() != null) {
      if (existing.isEmpty() || !req.pendingMessageId().equals(existing.get().id())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return Optional.empty();
    }
    if (existing.isEmpty() && turnQueue.hasPending(owner, req.conversationId())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return existing;
  }

  private StatusReply requestedStatus(String owner, ConversationMessageRequest req) {
    String target = req.turn() == null ? null : req.turn().decision().statusTaskId();
    return target == null ? null : statusResponder.buildReply(owner, req.conversationId(), target);
  }

  private ConversationMessageView appendRequestedStatus(
      String owner, ConversationMessageView user, StatusReply reply) {
    if (reply == null) {
      return null;
    }
    return appendAssistantReply(
        owner,
        user.conversationId(),
        replyIdFor(user.id()),
        ConversationMessageKind.TASK_LINK,
        reply.content(),
        reply.targetTaskId(),
        reply.targetGoalRevision(),
        reply.references());
  }

  private MessageAcceptedView commitStatusQuery(
      String ownerId, ConversationMessageRequest req, String targetTaskId) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(ownerId, req);
          if (duplicate.isPresent()) {
            return replayAccepted(ownerId, req.conversationId(), duplicate.get());
          }
          // 零副作用只读生成状态答复，并在同一事务写入用户提问与独立 status_reply 消息。
          StatusReply reply =
              statusResponder.buildReply(ownerId, req.conversationId(), targetTaskId);
          ConversationMessageView userMsg =
              appendUserMessage(
                  ownerId,
                  req,
                  ConversationMessageAction.STATUS_QUERY,
                  reply.targetTaskId(),
                  reply.targetGoalRevision(),
                  null);
          ConversationMessageView assistantMsg =
              appendAssistantReply(
                  ownerId,
                  req.conversationId(),
                  replyIdFor(userMsg.id()),
                  ConversationMessageKind.STATUS_REPLY,
                  reply.content(),
                  reply.targetTaskId(),
                  reply.targetGoalRevision(),
                  reply.references());
          long seq = conversations.currentSequence(ownerId, req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.REPLIED.getCode(), userMsg, assistantMsg, null, seq);
        });
  }

  private MessageAcceptedView commitAlreadyRunning(
      String ownerId, ConversationMessageRequest req, TaskView runningTask) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(ownerId, req);
          if (duplicate.isPresent()) {
            return replayAccepted(ownerId, req.conversationId(), duplicate.get());
          }
          StatusReply reply = statusResponder.buildAlreadyRunningReply(ownerId, runningTask);
          ConversationMessageView userMsg =
              appendUserMessage(
                  ownerId,
                  req,
                  ConversationMessageAction.RESUME,
                  runningTask.id(),
                  runningTask.goalRevision(),
                  runningTask.id());
          ConversationMessageView assistantMsg =
              appendAssistantReply(
                  ownerId,
                  req.conversationId(),
                  replyIdFor(userMsg.id()),
                  ConversationMessageKind.STATUS_REPLY,
                  reply.content(),
                  runningTask.id(),
                  runningTask.goalRevision(),
                  reply.references());
          long seq = conversations.currentSequence(ownerId, req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.REPLIED.getCode(), userMsg, assistantMsg, runningTask, seq);
        });
  }

  private MessageAcceptedView commitUnresolvedExternal(
      String ownerId, ConversationMessageRequest req, TaskView blockedTask) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(ownerId, req);
          if (duplicate.isPresent()) {
            return replayAccepted(ownerId, req.conversationId(), duplicate.get());
          }
          StatusReply reply = statusResponder.buildUnresolvedExternalReply(blockedTask);
          ConversationMessageView userMsg =
              appendUserMessage(
                  ownerId,
                  req,
                  ConversationMessageAction.RESUME,
                  blockedTask.id(),
                  blockedTask.goalRevision(),
                  null);
          ConversationMessageView assistantMsg =
              appendAssistantReply(
                  ownerId,
                  req.conversationId(),
                  replyIdFor(userMsg.id()),
                  ConversationMessageKind.STATUS_REPLY,
                  reply.content(),
                  blockedTask.id(),
                  blockedTask.goalRevision(),
                  reply.references());
          long seq = conversations.currentSequence(ownerId, req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.REPLIED.getCode(), userMsg, assistantMsg, blockedTask, seq);
        });
  }

  private MessageAcceptedView commitConversationReply(
      String ownerId,
      ConversationMessageRequest req,
      ConversationMessageKind kind,
      String replyText,
      List<WorkRefSummary> candidates) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(ownerId, req);
          if (duplicate.isPresent()) {
            return replayAccepted(ownerId, req.conversationId(), duplicate.get());
          }
          // 直接回答和澄清都形成可重放的独立会话消息。
          List<WorkRef> refs = candidates.stream().map(WorkRefSummary::ref).toList();
          ConversationMessageView userMsg =
              appendUserMessage(ownerId, req, req.action(), null, null, null);
          ConversationMessageView assistantMsg =
              appendAssistantReply(
                  ownerId,
                  req.conversationId(),
                  replyIdFor(userMsg.id()),
                  kind,
                  replyText,
                  null,
                  null,
                  refs);
          long seq = conversations.currentSequence(ownerId, req.conversationId());
          return new MessageAcceptedView(
              kind == ConversationMessageKind.ANSWER
                  ? PostMessageResolution.REPLIED.getCode()
                  : PostMessageResolution.CLARIFICATION_NEEDED.getCode(),
              userMsg,
              assistantMsg,
              null,
              seq);
        });
  }

  private MessageAcceptedView commitResume(
      SessionReference session,
      ConversationMessageRequest req,
      String targetTaskId,
      long expectedGoalRevision) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(session.ownerId(), req);
          if (duplicate.isPresent()) {
            return replayAccepted(session.ownerId(), req.conversationId(), duplicate.get());
          }
          // 先核对目标任务属于当前会话，再在同一事务中落库用户消息并恢复任务。
          requireConversationTask(session.ownerId(), req.conversationId(), targetTaskId);
          StatusReply progress = requestedStatus(session.ownerId(), req);
          TaskView resumed =
              tasks.resume(session, targetTaskId, req.operationId(), expectedGoalRevision);
          ConversationMessageView userMsg =
              appendUserMessage(
                  session.ownerId(),
                  req,
                  ConversationMessageAction.RESUME,
                  targetTaskId,
                  expectedGoalRevision,
                  resumed.id());
          ConversationMessageView reply =
              appendRequestedStatus(session.ownerId(), userMsg, progress);
          long seq = conversations.currentSequence(session.ownerId(), req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.TASK_RESUMED.getCode(), userMsg, reply, resumed, seq);
        });
  }

  private MessageAcceptedView commitSteer(
      SessionReference session,
      ConversationMessageRequest req,
      String targetTaskId,
      long expectedGoalRevision) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(session.ownerId(), req);
          if (duplicate.isPresent()) {
            return replayAccepted(session.ownerId(), req.conversationId(), duplicate.get());
          }
          // 先核对目标任务属于当前会话，再在同一事务推进目标修订、作废旧提案并关联发起消息。
          requireConversationTask(session.ownerId(), req.conversationId(), targetTaskId);
          StatusReply progress = requestedStatus(session.ownerId(), req);
          TaskView steered =
              tasks.steer(
                  session,
                  targetTaskId,
                  req.operationId(),
                  expectedGoalRevision,
                  req.content(),
                  req.turn() == null ? List.of() : req.turn().decision().outputs());
          ConversationMessageView userMsg =
              appendUserMessage(
                  session.ownerId(),
                  req,
                  ConversationMessageAction.STEER,
                  targetTaskId,
                  expectedGoalRevision,
                  steered.id());
          ConversationMessageView reply =
              appendRequestedStatus(session.ownerId(), userMsg, progress);
          long seq = conversations.currentSequence(session.ownerId(), req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.TASK_STEERED.getCode(), userMsg, reply, steered, seq);
        });
  }

  private MessageAcceptedView prepareAndCommitNewTask(
      SessionReference session, ConversationMessageRequest req, Plan.NewTask plan) {
    // 1. 事务外准备：核验沙箱输入、工作流源或强类型上下文引用，并冻结文档/收集材料。
    PreparedNewTask prepared = prepareNewTaskInputs(session.ownerId(), req, plan.sourceRef());

    // 2. 在单一数据库事务内再次核对幂等、写入用户消息、入队任务并登记会话引用索引。
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate = lockedReplay(session.ownerId(), req);
          if (duplicate.isPresent()) {
            return replayAccepted(session.ownerId(), req.conversationId(), duplicate.get());
          }
          ConversationMessageView userMsg =
              appendUserMessage(
                  session.ownerId(), req, ConversationMessageAction.NEW_TASK, null, null, null);
          StatusReply progress = requestedStatus(session.ownerId(), req);
          EnqueueTaskCommand enqueue =
              EnqueueTaskCommand.builder()
                  .session(session)
                  .conversationId(req.conversationId())
                  .operationId(req.operationId())
                  .goal(prepared.effectiveGoal())
                  .initialApproach(plan.initialApproach())
                  .requestedOutputs(
                      req.turn() == null ? List.of() : req.turn().decision().outputs())
                  .contextMaterials(prepared.materials())
                  .executionInputs(prepared.executionInputs())
                  .inputOutputs(prepared.inputOutputs())
                  .documentDraft(req.documentDraft())
                  .expectedSelectionRevision(
                      req.pendingMessageId() != null
                          ? null
                          : req.turn() == null
                              ? req.expectedSelectionRevision()
                              : Long.valueOf(req.turn().selectionRevision()))
                  .workflow(prepared.workflowSource())
                  .skillIds(req.skillIds())
                  .triggerMessageId(userMsg.id())
                  .parentTaskId(plan.parentTaskId())
                  .sourceRef(prepared.sourceRef())
                  .reworkOfTaskId(plan.reworkOfTaskId())
                  .initialDeliveries(DocumentDraftRequest.deliveries(req.documentDraft(), 1))
                  .build();
          ConversationMessageView reply =
              appendRequestedStatus(session.ownerId(), userMsg, progress);
          TaskView created = tasks.enqueue(enqueue);
          referenceService.recordAll(
              session.ownerId(), req.conversationId(), prepared.referencesToIndex());
          ConversationMessageView linkedUserMsg =
              userMsg.toBuilder().linkedTaskId(created.id()).build();
          long seq = conversations.currentSequence(session.ownerId(), req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.TASK_CREATED.getCode(), linkedUserMsg, reply, created, seq);
        });
  }

  private PreparedNewTask prepareNewTaskInputs(
      String ownerId, ConversationMessageRequest req, WorkRefSummary resolvedSourceRef) {
    if (req.workflow() != null) {
      DocumentWorkflowAdmission frozen = materials.freezeWorkflow(ownerId, req.workflow());
      return new PreparedNewTask(
          req.content(),
          List.of(frozen.material()),
          frozen.source(),
          null,
          List.of(),
          ExecutionInputs.empty(),
          List.of());
    }
    List<WorkRefSummary> toIndex = new ArrayList<>();
    Map<String, WorkRef> freezeSources = new LinkedHashMap<>();
    WorkRefSummary sourceRef = resolvedSourceRef;
    if (sourceRef == null && req.targetRef() != null) {
      sourceRef =
          referenceService.verifyAndSummarize(ownerId, req.conversationId(), req.targetRef());
    }
    if (sourceRef != null) {
      toIndex.add(sourceRef);
      collectFreezableSource(freezeSources, sourceRef.ref());
    }
    for (WorkRef contextRef : req.contextRefs()) {
      WorkRefSummary verified =
          referenceService.verifyAndSummarize(ownerId, req.conversationId(), contextRef);
      toIndex.add(verified);
      collectFreezableSource(freezeSources, verified.ref());
    }
    DocumentRef targetDocument = req.documentDraft() == null ? null : req.documentDraft().target();
    if (targetDocument != null) {
      WorkRefSummary target = referenceService.verifyDraftTarget(ownerId, targetDocument);
      toIndex.add(target);
      collectFreezableSource(freezeSources, target.ref());
    }
    List<OutputRef> inputOutputs =
        toIndex.stream()
            .map(WorkRefSummary::ref)
            .filter(OutputRef.class::isInstance)
            .map(OutputRef.class::cast)
            .distinct()
            .toList();
    LinkedHashSet<String> inputAssetIds =
        new LinkedHashSet<>(req.executionInputs().inputAssetIds());
    for (OutputRef ref : inputOutputs) {
      inputAssetIds.add(
          workspaceOutputs
              .findByRef(ownerId, ref)
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
              .assetId());
    }
    ExecutionInputs executionInputs = new ExecutionInputs(List.copyOf(inputAssetIds));
    sandboxes.validate(ownerId, executionInputs);
    if (freezeSources.size() > MAX_FROZEN_MATERIALS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<MaterialContent> frozenMaterials =
        freezeSources.values().stream()
            .map(ref -> materials.freezeReference(ownerId, ref))
            .toList();
    String effectiveGoal = composeEffectiveGoal(req.content(), sourceRef);
    return new PreparedNewTask(
        effectiveGoal, frozenMaterials, null, sourceRef, toIndex, executionInputs, inputOutputs);
  }

  private static void collectFreezableSource(Map<String, WorkRef> sources, WorkRef ref) {
    String sourceId =
        switch (ref) {
          case DocumentRef document -> document.documentId();
          case CaptureRef capture -> MaterialView.CAPTURE_PREFIX + capture.captureId();
          default -> null;
        };
    if (sourceId != null) {
      WorkRef existing = sources.putIfAbsent(sourceId, ref);
      if (existing != null && !existing.equals(ref)) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
    }
  }

  private static String composeEffectiveGoal(String userInstruction, WorkRefSummary sourceRef) {
    if (sourceRef == null) {
      return userInstruction;
    }
    // 关联修改任务在目标中保留来源对象标题与版本号，同时保留用户本次修改指令。
    String version = sourceRef.versionLabel() == null ? "" : " " + sourceRef.versionLabel();
    String prefix = "基于既有版本《" + sourceRef.title() + "》" + version + "继续修改：";
    String combined = prefix + userInstruction;
    return combined.codePointCount(0, combined.length()) <= 18000 ? combined : userInstruction;
  }

  private ConversationMessageView appendUserMessage(
      String ownerId,
      ConversationMessageRequest req,
      ConversationMessageAction effectiveAction,
      String targetTaskId,
      Long targetGoalRevision,
      String linkedTaskId) {
    List<WorkRef> refs = new ArrayList<>(req.contextRefs());
    if (req.documentDraft() != null
        && req.documentDraft().target() != null
        && !refs.contains(req.documentDraft().target())) {
      refs.add(req.documentDraft().target());
    }
    if (req.targetRef() != null) {
      refs.addFirst(req.targetRef());
    }
    ConversationMessageCommand command =
        ConversationMessageCommand.builder()
            .conversationId(req.conversationId())
            .ownerId(ownerId)
            .operationId(req.operationId())
            .turnStatus(req.pendingMessageId() == null ? null : "completed")
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .content(req.content())
            .action(effectiveAction)
            .targetTaskId(targetTaskId)
            .targetGoalRevision(targetGoalRevision)
            .linkedTaskId(linkedTaskId)
            .references(refs)
            .usage(req.turn() == null ? null : req.turn().usage())
            .requestFingerprint(req.fingerprint())
            .build();
    return req.pendingMessageId() == null
        ? conversations.appendMessage(command)
        : conversations.finalizeUserMessage(req.pendingMessageId(), command);
  }

  MessageAcceptedView queued(String owner, String conversation, ConversationMessageView user) {
    return new MessageAcceptedView(
        PostMessageResolution.QUEUED.getCode(),
        user,
        null,
        null,
        conversations.currentSequence(owner, conversation));
  }

  MessageAcceptedView replay(String owner, String conversation, ConversationMessageView user) {
    return replayAccepted(owner, conversation, user);
  }

  void failQueued(ConversationTurnJob job, String reason) {
    ConversationMessageCommand update =
        ConversationMessageCommand.builder()
            .ownerId(job.ownerId())
            .conversationId(job.conversationId())
            .turnStatus("failed")
            .action(ConversationMessageAction.AUTO)
            .build();
    conversations.finalizeUserMessage(job.messageId(), update);
    appendAssistantReply(
        job.ownerId(),
        job.conversationId(),
        replyIdFor(job.messageId()),
        ConversationMessageKind.ANSWER,
        reason,
        null,
        null,
        List.of());
  }

  private ConversationMessageView appendAssistantReply(
      String ownerId,
      String conversationId,
      String messageId,
      ConversationMessageKind kind,
      String content,
      String targetTaskId,
      Long targetGoalRevision,
      List<WorkRef> references) {
    ConversationMessageCommand command =
        ConversationMessageCommand.builder()
            .id(messageId)
            .conversationId(conversationId)
            .ownerId(ownerId)
            .role(ConversationMessageRole.ASSISTANT)
            .kind(kind)
            .content(content)
            .targetTaskId(targetTaskId)
            .targetGoalRevision(targetGoalRevision)
            .references(references)
            .build();
    return conversations.appendMessage(command);
  }

  private MessageAcceptedView replayAccepted(
      String ownerId, String conversationId, ConversationMessageView userMessage) {
    String expectedReplyId = replyIdFor(userMessage.id());
    ConversationMessageView assistantMessage =
        conversations.messages(ownerId, conversationId).stream()
            .filter(msg -> expectedReplyId.equals(msg.id()))
            .findFirst()
            .orElse(null);
    TaskView task =
        userMessage.linkedTaskId() == null
            ? null
            : tasks.findView(ownerId, userMessage.linkedTaskId()).orElse(null);
    PostMessageResolution resolution = resolveReplayResolution(userMessage, assistantMessage, task);
    long seq = conversations.currentSequence(ownerId, conversationId);
    return new MessageAcceptedView(resolution.getCode(), userMessage, assistantMessage, task, seq);
  }

  private static PostMessageResolution resolveReplayResolution(
      ConversationMessageView userMessage,
      ConversationMessageView assistantMessage,
      TaskView task) {
    if (assistantMessage != null
        && !ConversationMessageKind.TASK_LINK.getCode().equals(assistantMessage.kind())) {
      if (ConversationMessageKind.CLARIFICATION.getCode().equals(assistantMessage.kind())) {
        return PostMessageResolution.CLARIFICATION_NEEDED;
      }
      return PostMessageResolution.REPLIED;
    }
    if (task != null && userMessage.id().equals(task.triggerMessageId())) {
      return PostMessageResolution.TASK_CREATED;
    }
    if (ConversationMessageAction.STEER.getCode().equals(userMessage.action())) {
      return PostMessageResolution.TASK_STEERED;
    }
    if (ConversationMessageAction.RESUME.getCode().equals(userMessage.action())) {
      return PostMessageResolution.TASK_RESUMED;
    }
    return PostMessageResolution.TASK_CREATED;
  }

  private void requireConversationTask(String ownerId, String conversationId, String taskId) {
    Optional<TaskView> found = tasks.findView(ownerId, taskId);
    if (found.isEmpty() || !conversationId.equals(found.get().conversationId())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private static String replyIdFor(String userMessageId) {
    return UUID.nameUUIDFromBytes(("reply:" + userMessageId).getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  /**
   * 事务外准备完成的新建任务输入包。
   *
   * @param effectiveGoal 合并来源版本信息后的有效任务目标
   * @param materials 冻结完成的初始材料列表
   * @param workflowSource 显式工作流源
   * @param sourceRef 核验后的来源对象引用摘要
   * @param referencesToIndex 事务内一并登记到会话引用索引的摘要列表
   * @param executionInputs 已验证的工作区输入附件
   * @param inputOutputs 本轮选中的精确产物版本
   */
  private record PreparedNewTask(
      String effectiveGoal,
      List<MaterialContent> materials,
      DocumentWorkflowSource workflowSource,
      WorkRefSummary sourceRef,
      List<WorkRefSummary> referencesToIndex,
      ExecutionInputs executionInputs,
      List<OutputRef> inputOutputs) {}
}

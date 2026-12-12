package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.ConversationMessageRoute.Plan;
import com.donts.backend.agent.application.conversation.ConversationStatusResponder.StatusReply;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.PostMessageResolution;
import com.donts.backend.agent.application.conversation.dto.SentReference;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.TaskReplacePort;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.memory.port.MemoryReviewSubmissions;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DeliveryTarget;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowAdmission;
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

  /** 将显式动作及常规消息直接转换为已校验的提交计划。 */
  private final ConversationMessageRouter router;

  /** 仅在真实用户消息与独立任务关联完成后登记偏好回顾。 */
  private final MemoryReviewSubmissions reviews;

  /** 最近一轮替换重跑的准入核验、旧任务软标记与重放反查端口。 */
  private final TaskReplacePort taskReplace;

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
      return replayAccepted(session.ownerId(), req.conversationId(), existing.get());
    }

    // 3. 事务外确定本次消息关系和操作，提交时继续核对幂等与资源归属。
    ConversationMessageRoute route = router.route(session, req);
    return commitRoute(session, route);
  }

  private MessageAcceptedView commitRoute(
      SessionReference session, ConversationMessageRoute route) {
    String owner = session.ownerId();
    Plan plan = route.plan();
    WorkRefSummary source = plan instanceof Plan.NewTask newTask ? newTask.sourceRef() : null;
    VerifiedInputs inputs = verifyInputs(owner, route.request(), source);
    ConversationMessageRequest req =
        route.request().toBuilder().sentReferences(inputs.sentReferences()).build();
    PreparedNewTask prepared =
        plan instanceof Plan.NewTask ? prepareNewTaskInputs(owner, req, source, inputs) : null;

    return transactions.execute(
        status -> {
          conversations.lockForMessage(owner, req.conversationId());
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  owner, req.conversationId(), req.operationId(), req.fingerprint());
          if (duplicate.isPresent()) {
            return replayAccepted(owner, req.conversationId(), duplicate.get());
          }
          return switch (plan) {
            case Plan.StatusQuery query -> {
              StatusReply reply =
                  statusResponder.buildReply(owner, req.conversationId(), query.targetTaskId());
              yield appendImmediateReply(owner, req, reply, null, null);
            }
            case Plan.AlreadyRunning running -> {
              TaskView task = running.task();
              StatusReply reply = statusResponder.buildAlreadyRunningReply(owner, task);
              yield appendImmediateReply(owner, req, reply, task, task.id());
            }
            case Plan.UnresolvedExternal unresolved -> {
              TaskView task = unresolved.task();
              StatusReply reply = statusResponder.buildUnresolvedExternalReply(task);
              yield appendImmediateReply(owner, req, reply, task, null);
            }
            case Plan.Resume resume -> {
              requireConversationTask(owner, req.conversationId(), resume.taskId());
              TaskView task =
                  tasks.resume(
                      session, resume.taskId(), req.operationId(), resume.expectedGoalRevision());
              yield appendTaskAction(
                  owner,
                  req,
                  task,
                  resume.expectedGoalRevision(),
                  PostMessageResolution.TASK_RESUMED);
            }
            case Plan.Steer steer -> {
              requireConversationTask(owner, req.conversationId(), steer.taskId());
              if (req.executionInputs().readOnly()) {
                tasks.restrictToReadOnly(owner, steer.taskId(), steer.expectedGoalRevision());
              }
              TaskView task =
                  tasks.steer(
                      session,
                      steer.taskId(),
                      req.operationId(),
                      steer.expectedGoalRevision(),
                      req.content());
              yield appendTaskAction(
                  owner,
                  req,
                  task,
                  steer.expectedGoalRevision(),
                  PostMessageResolution.TASK_STEERED);
            }
            case Plan.NewTask newTask -> enqueue(session, req, newTask, prepared);
          };
        });
  }

  private MessageAcceptedView appendImmediateReply(
      String owner,
      ConversationMessageRequest req,
      StatusReply reply,
      TaskView responseTask,
      String linkedTaskId) {
    ConversationMessageView user =
        appendUserMessage(
            owner,
            req,
            req.action(),
            reply.targetTaskId(),
            reply.targetGoalRevision(),
            linkedTaskId);
    ConversationMessageCommand assistant =
        ConversationMessageCommand.builder()
            .id(replyIdFor(user.id()))
            .conversationId(req.conversationId())
            .ownerId(owner)
            .role(ConversationMessageRole.ASSISTANT)
            .kind(ConversationMessageKind.STATUS_REPLY)
            .content(reply.content())
            .targetTaskId(reply.targetTaskId())
            .targetGoalRevision(reply.targetGoalRevision())
            .references(reply.references())
            .build();
    ConversationMessageView saved = conversations.appendMessage(assistant);
    long sequence = conversations.currentSequence(owner, req.conversationId());
    return MessageAcceptedView.of(
        PostMessageResolution.REPLIED, user, saved, responseTask, null, sequence);
  }

  private MessageAcceptedView appendTaskAction(
      String owner,
      ConversationMessageRequest req,
      TaskView task,
      long expectedRevision,
      PostMessageResolution resolution) {
    ConversationMessageView user =
        appendUserMessage(
            owner, req, req.action(), req.targetTaskId(), expectedRevision, task.id());
    if (resolution == PostMessageResolution.TASK_STEERED && !Boolean.TRUE.equals(task.readOnly())) {
      reviews.enqueue(owner, user.id());
    }
    long sequence = conversations.currentSequence(owner, req.conversationId());
    return MessageAcceptedView.of(resolution, user, null, task, null, sequence);
  }

  private MessageAcceptedView enqueue(
      SessionReference session,
      ConversationMessageRequest req,
      Plan.NewTask plan,
      PreparedNewTask prepared) {
    String ownerId = session.ownerId();
    boolean replacing = req.replaceTaskId() != null;
    String preallocatedTaskId = replacing ? UUID.randomUUID().toString() : null;
    if (replacing) {
      taskReplace.prepareAndSupersede(
          ownerId,
          req.conversationId(),
          req.replaceTaskId(),
          req.replaceTaskRevision(),
          preallocatedTaskId,
          req.content());
    }
    ConversationMessageView user =
        appendUserMessage(ownerId, req, ConversationMessageAction.NEW_TASK, null, null, null);
    EnqueueTaskCommand enqueue =
        EnqueueTaskCommand.builder()
            .taskId(preallocatedTaskId)
            .replacingTask(replacing)
            .session(session)
            .conversationId(req.conversationId())
            .operationId(req.operationId())
            .goal(prepared.effectiveGoal())
            .contextMaterials(prepared.materials())
            .executionInputs(prepared.executionInputs())
            .inputOutputs(prepared.inputOutputs())
            .documentDraft(req.documentDraft())
            .expectedSelectionRevision(req.expectedSelectionRevision())
            .expectedApprovalMode(req.expectedApprovalMode())
            .workflow(prepared.workflowSource())
            .skillIds(req.skillIds())
            .triggerMessageId(user.id())
            .parentTaskId(plan.parentTaskId())
            .sourceRef(prepared.sourceRef())
            .reworkOfTaskId(plan.reworkOfTaskId())
            .initialDeliveries(DocumentDraftRequest.deliveries(req.documentDraft(), 1))
            .build();
    TaskView created = tasks.enqueue(enqueue);
    if (!req.executionInputs().readOnly()) {
      reviews.enqueue(ownerId, user.id());
    }
    referenceService.recordAll(ownerId, req.conversationId(), prepared.referencesToIndex());
    ConversationMessageView linked = user.toBuilder().linkedTaskId(created.id()).build();
    long sequence = conversations.currentSequence(ownerId, req.conversationId());
    PostMessageResolution resolution =
        replacing ? PostMessageResolution.TASK_REPLACED : PostMessageResolution.TASK_CREATED;
    return MessageAcceptedView.of(resolution, linked, null, created, req.replaceTaskId(), sequence);
  }

  /**
   * @param sentReferences 消息保存的有用途快照
   * @param summaries 用于冻结任务材料与更新会话索引的引用
   * @param workflow 明确选择的工作流材料
   */
  private record VerifiedInputs(
      List<SentReference> sentReferences,
      List<WorkRefSummary> summaries,
      DocumentWorkflowAdmission workflow) {}

  private VerifiedInputs verifyInputs(
      String owner, ConversationMessageRequest req, WorkRefSummary source) {
    if (req.workflow() != null) {
      DocumentWorkflowAdmission workflow = materials.freezeWorkflow(owner, req.workflow());
      MaterialView material = workflow.material().metadata();
      boolean capture = material.captureId() != null;
      WorkRef ref =
          capture
              ? new CaptureRef(material.captureId(), material.revision())
              : new DocumentRef(material.documentId(), material.revision());
      SentReference snapshot =
          new SentReference(
              capture ? SentReference.CONTEXT : SentReference.EDIT_TARGET,
              ref,
              material.title(),
              "r" + material.revision());
      return new VerifiedInputs(List.of(snapshot), List.of(), workflow);
    }
    List<WorkRefSummary> verified = new ArrayList<>();
    LinkedHashSet<SentReference> sent = new LinkedHashSet<>();
    for (WorkRef context : req.contextRefs()) {
      WorkRefSummary summary =
          referenceService.verifyAndSummarize(owner, req.conversationId(), context);
      verified.add(summary);
      sent.add(SentReference.atSend(SentReference.CONTEXT, summary));
    }
    if (req.targetRef() != null) {
      WorkRefSummary target =
          source == null
              ? referenceService.verifyAndSummarize(owner, req.conversationId(), req.targetRef())
              : source;
      verified.add(target);
      sent.add(SentReference.atSend(SentReference.EDIT_TARGET, target));
    }
    for (DeliveryTarget delivery : req.executionInputs().deliveries()) {
      if (delivery.documentId() != null) {
        WorkRefSummary target =
            referenceService.verifyDraftTarget(
                owner, new DocumentRef(delivery.documentId(), delivery.baseRevision()));
        verified.add(target);
        sent.add(SentReference.atSend(SentReference.EDIT_TARGET, target));
      }
    }
    DocumentRef document = req.documentDraft() == null ? null : req.documentDraft().target();
    if (document != null) {
      WorkRefSummary target = referenceService.verifyDraftTarget(owner, document);
      verified.add(target);
      sent.add(SentReference.atSend(SentReference.EDIT_TARGET, target));
    }
    return new VerifiedInputs(List.copyOf(sent), List.copyOf(verified), null);
  }

  private PreparedNewTask prepareNewTaskInputs(
      String ownerId,
      ConversationMessageRequest req,
      WorkRefSummary sourceRef,
      VerifiedInputs inputs) {
    if (inputs.workflow() != null) {
      DocumentWorkflowAdmission frozen = inputs.workflow();
      return new PreparedNewTask(
          req.content(),
          List.of(frozen.material()),
          frozen.source(),
          null,
          List.of(),
          req.executionInputs(),
          List.of());
    }
    List<WorkRefSummary> toIndex = inputs.summaries();
    Map<String, WorkRef> freezeSources = new LinkedHashMap<>();
    for (WorkRefSummary verified : toIndex) {
      collectFreezableSource(freezeSources, verified.ref());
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
    ExecutionInputs executionInputs =
        new ExecutionInputs(
            List.copyOf(inputAssetIds),
            req.executionInputs().timeZone(),
            req.executionInputs().readOnly(),
            req.executionInputs().deliveries());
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
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .content(req.content())
            .action(effectiveAction)
            .targetTaskId(targetTaskId)
            .targetGoalRevision(targetGoalRevision)
            .linkedTaskId(linkedTaskId)
            .sentReferences(req.sentReferences())
            .references(refs)
            .requestFingerprint(req.fingerprint())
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
    // “继续”的即时答复展示目标任务；消息在时间线中的归属独立由 linkedTaskId 决定。
    String responseTaskId =
        assistantMessage != null
                && ConversationMessageAction.RESUME.getCode().equals(userMessage.action())
            ? userMessage.targetTaskId()
            : userMessage.linkedTaskId();
    TaskView task =
        responseTaskId == null ? null : tasks.findView(ownerId, responseTaskId).orElse(null);
    String supersededTaskId =
        task == null ? null : taskReplace.findSupersededTaskId(ownerId, task.id()).orElse(null);
    PostMessageResolution resolution =
        supersededTaskId != null
            ? PostMessageResolution.TASK_REPLACED
            : resolveReplayResolution(userMessage, assistantMessage, task);
    long seq = conversations.currentSequence(ownerId, conversationId);
    return MessageAcceptedView.of(
        resolution, userMessage, assistantMessage, task, supersededTaskId, seq);
  }

  private static PostMessageResolution resolveReplayResolution(
      ConversationMessageView userMessage,
      ConversationMessageView assistantMessage,
      TaskView task) {
    if (assistantMessage != null) {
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
}

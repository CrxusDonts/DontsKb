package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.conversation.ConversationStatusResponder.StatusReply;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.PostMessageResolution;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowAdmission;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 统一会话消息受理与路由编排服务（POST /api/v1/agent/conversations/{id}/messages）。
 * 严格遵循“先幂等校验 -> 准备无锁外部事实 -> 单事务原子提交消息、关联任务与事件”的处理顺序：
 * <ul>
 *   <li>状态问答（status_query 或自然进度追问）：零沙箱、零新任务、零预算扣减直接返回权威答复；</li>
 *   <li>继续执行（resume）：定位受阻任务与预期修订，核对无未知外部操作后恢复（已运行则平稳答复）；</li>
 *   <li>引导或修改（steer / targetRef / 改旧版）：运行中推进目标修订，已完成成果建立关联任务并保留来源版本，目标歧义时先问一句澄清；</li>
 *   <li>新要求（new_task / 独立 auto）：原子写入用户消息并经单一 EnqueueTaskCommand 入队。</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
public class ConversationMessageService {
  /** 单条消息最多允许显式选中的工作引用数量。 */
  private static final int MAX_CONTEXT_REFS = 10;

  /** 单次任务准入最多自动冻结的文档/收集上下文材料数量。 */
  private static final int MAX_FROZEN_MATERIALS = 5;

  /** 自动判定为纯状态查询的消息最大字符长度（长消息含新指令，不误判为纯状态问答）。 */
  private static final int MAX_STATUS_QUERY_CHARS = 40;

  /** 显式继续执行动作且用户未填正文时的默认落库文案。 */
  private static final String DEFAULT_RESUME_CONTENT = "继续执行";

  /** 显式状态查询动作且用户未填正文时的默认落库文案。 */
  private static final String DEFAULT_STATUS_CONTENT = "查询当前进展";

  /** 自然语言状态/进度追问匹配模式（不含实质修改要求）。 */
  private static final Pattern NATURAL_STATUS_PATTERN =
      Pattern.compile(
          "^(?:请问|帮我看下|看下|查看|查一下)?(?:现在|目前|刚才|这个任务|任务)?(?:到哪了|做到哪了|进行到哪了|进展怎么样|进度怎么样|进度如何|现在怎么样|什么状态|状态如何|卡在哪|卡在哪了|为什么卡|为什么受阻|发生了什么|做了什么|已完成哪些|进展|进度|状态|status|progress|where are we|what happened)[？?！!。.]*$");

  /** 自然语言继续/恢复意图匹配模式。 */
  private static final Pattern NATURAL_RESUME_PATTERN =
      Pattern.compile("^(?:请)?(?:继续|接着做|接着|恢复|恢复执行|继续执行|继续吧|continue|resume)[！!。.]*$");

  /** 自然语言修改或返工已有成果的指示关键词。 */
  private static final List<String> MODIFY_CUES =
      List.of(
          "改刚才", "改一下", "修改刚才", "修改那份", "改那份", "修改上", "改上", "去掉", "删掉", "删除第", "调整一下", "缩短", "加长",
          "重写", "重做", "把刚才", "把那份");

  /** 明确要求质量返工而非追加需求的自然语言线索。 */
  private static final List<String> REWORK_CUES = List.of("重做", "重写", "重新做", "重新写", "返工");

  /** 会话运行或等待确认态（可引导状态集合）。 */
  private static final Set<String> STEERABLE_STATUSES =
      Set.of(TaskStatus.RUNNING.getCode(), TaskStatus.WAITING_CONFIRMATION.getCode());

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

  /** 编程式事务模板，确保准备阶段与原子提交阶段边界清晰。 */
  private final TransactionTemplate transactions;

  /**
   * 受理一条统一会话消息，按幂等键、显式动作或自然语言上下文完成分派并原子返回受理回执。
   *
   * @param raw 客户端提交的原始消息命令
   * @return 权威受理回执（含分派结果、用户消息、可选即时助手消息、可选任务快照与最新序号）
   */
  public MessageAcceptedView postMessage(PostMessageCommand raw) {
    // 1. 捕获可信身份、规范化完整输入并计算稳定请求指纹。
    SessionReference session = identity.capture();
    NormalizedRequest req = normalize(raw);

    // 2. 优先无副作用核对幂等操作键；重放命中直接重建原回执，不触发任何准备或写入。
    Optional<ConversationMessageView> existing =
        conversations.findMessageByOperationWithFingerprint(
            session.ownerId(), req.conversationId(), req.operationId(), req.fingerprint());
    if (existing.isPresent()) {
      return replayAccepted(session.ownerId(), req.conversationId(), existing.get());
    }

    // 3. 依据显式动作或当前会话快照决定路由计划（状态查询 / 恢复 / 引导 / 澄清 / 关联修改 / 新任务）。
    ConversationSnapshot snapshot = conversations.snapshot(session.ownerId(), req.conversationId());
    RoutePlan plan = resolveRoute(session.ownerId(), req, snapshot);

    // 4. 按路由计划在事务外完成只读校验与材料冻结，再在单一事务内原子提交消息、任务及事件。
    return switch (plan.kind()) {
      case STATUS_QUERY -> commitStatusQuery(session.ownerId(), req, plan.targetTaskId());
      case ALREADY_RUNNING -> commitAlreadyRunning(session.ownerId(), req, plan.targetTask());
      case UNRESOLVED_EXTERNAL ->
          commitUnresolvedExternal(session.ownerId(), req, plan.targetTask());
      case CLARIFICATION ->
          commitClarification(session.ownerId(), req, plan.clarificationCandidates());
      case RESUME -> commitResume(session, req, plan.targetTaskId(), plan.expectedGoalRevision());
      case STEER -> commitSteer(session, req, plan.targetTaskId(), plan.expectedGoalRevision());
      case NEW_TASK ->
          prepareAndCommitNewTask(
              session, req, plan.parentTaskId(), plan.sourceRef(), plan.reworkOfTaskId());
    };
  }

  private MessageAcceptedView commitStatusQuery(
      String ownerId, NormalizedRequest req, String targetTaskId) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  ownerId, req.conversationId(), req.operationId(), req.fingerprint());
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
      String ownerId, NormalizedRequest req, TaskView runningTask) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  ownerId, req.conversationId(), req.operationId(), req.fingerprint());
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
      String ownerId, NormalizedRequest req, TaskView blockedTask) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  ownerId, req.conversationId(), req.operationId(), req.fingerprint());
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

  private MessageAcceptedView commitClarification(
      String ownerId, NormalizedRequest req, List<WorkRefSummary> candidates) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  ownerId, req.conversationId(), req.operationId(), req.fingerprint());
          if (duplicate.isPresent()) {
            return replayAccepted(ownerId, req.conversationId(), duplicate.get());
          }
          // 仅发出 1 句精准定位对象的澄清提问，不创建任务、不触发任何写入。
          String question = buildDisambiguationQuestion(candidates);
          List<WorkRef> refs = candidates.stream().map(WorkRefSummary::ref).toList();
          ConversationMessageView userMsg =
              appendUserMessage(ownerId, req, req.action(), null, null, null);
          ConversationMessageView assistantMsg =
              appendAssistantReply(
                  ownerId,
                  req.conversationId(),
                  replyIdFor(userMsg.id()),
                  ConversationMessageKind.CLARIFICATION,
                  question,
                  null,
                  null,
                  refs);
          long seq = conversations.currentSequence(ownerId, req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.CLARIFICATION_NEEDED.getCode(),
              userMsg,
              assistantMsg,
              null,
              seq);
        });
  }

  private MessageAcceptedView commitResume(
      SessionReference session,
      NormalizedRequest req,
      String targetTaskId,
      long expectedGoalRevision) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  session.ownerId(), req.conversationId(), req.operationId(), req.fingerprint());
          if (duplicate.isPresent()) {
            return replayAccepted(session.ownerId(), req.conversationId(), duplicate.get());
          }
          // 先核对目标任务属于当前会话，再在同一事务中落库用户消息并恢复任务。
          requireConversationTask(session.ownerId(), req.conversationId(), targetTaskId);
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
          long seq = conversations.currentSequence(session.ownerId(), req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.TASK_RESUMED.getCode(), userMsg, null, resumed, seq);
        });
  }

  private MessageAcceptedView commitSteer(
      SessionReference session,
      NormalizedRequest req,
      String targetTaskId,
      long expectedGoalRevision) {
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  session.ownerId(), req.conversationId(), req.operationId(), req.fingerprint());
          if (duplicate.isPresent()) {
            return replayAccepted(session.ownerId(), req.conversationId(), duplicate.get());
          }
          // 先核对目标任务属于当前会话，再在同一事务推进目标修订、作废旧提案并关联发起消息。
          requireConversationTask(session.ownerId(), req.conversationId(), targetTaskId);
          TaskView steered =
              tasks.steer(
                  session, targetTaskId, req.operationId(), expectedGoalRevision, req.content());
          ConversationMessageView userMsg =
              appendUserMessage(
                  session.ownerId(),
                  req,
                  ConversationMessageAction.STEER,
                  targetTaskId,
                  expectedGoalRevision,
                  steered.id());
          long seq = conversations.currentSequence(session.ownerId(), req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.TASK_STEERED.getCode(), userMsg, null, steered, seq);
        });
  }

  private MessageAcceptedView prepareAndCommitNewTask(
      SessionReference session,
      NormalizedRequest req,
      String parentTaskId,
      WorkRefSummary verifiedSourceRef,
      String reworkOfTaskId) {
    // 1. 事务外准备：核验沙箱输入、工作流源或强类型上下文引用，并冻结文档/收集材料。
    PreparedNewTask prepared = prepareNewTaskInputs(session.ownerId(), req, verifiedSourceRef);

    // 2. 在单一数据库事务内再次核对幂等、写入用户消息、入队任务并登记会话引用索引。
    return transactions.execute(
        status -> {
          Optional<ConversationMessageView> duplicate =
              conversations.findMessageByOperationWithFingerprint(
                  session.ownerId(), req.conversationId(), req.operationId(), req.fingerprint());
          if (duplicate.isPresent()) {
            return replayAccepted(session.ownerId(), req.conversationId(), duplicate.get());
          }
          ConversationMessageView userMsg =
              appendUserMessage(
                  session.ownerId(), req, ConversationMessageAction.NEW_TASK, null, null, null);
          EnqueueTaskCommand enqueue =
              EnqueueTaskCommand.builder()
                  .session(session)
                  .conversationId(req.conversationId())
                  .operationId(req.operationId())
                  .goal(prepared.effectiveGoal())
                  .contextMaterials(prepared.materials())
                  .executionInputs(req.executionInputs())
                  .expectedSelectionRevision(req.expectedSelectionRevision())
                  .workflow(prepared.workflowSource())
                  .skillIds(req.skillIds())
                  .triggerMessageId(userMsg.id())
                  .parentTaskId(parentTaskId)
                  .sourceRef(prepared.sourceRef())
                  .reworkOfTaskId(reworkOfTaskId)
                  .initialDeliveries(List.of())
                  .build();
          TaskView created = tasks.enqueue(enqueue);
          referenceService.recordAll(
              session.ownerId(), req.conversationId(), prepared.referencesToIndex());
          ConversationMessageView linkedUserMsg =
              userMsg.toBuilder().linkedTaskId(created.id()).build();
          long seq = conversations.currentSequence(session.ownerId(), req.conversationId());
          return new MessageAcceptedView(
              PostMessageResolution.TASK_CREATED.getCode(), linkedUserMsg, null, created, seq);
        });
  }

  private PreparedNewTask prepareNewTaskInputs(
      String ownerId, NormalizedRequest req, WorkRefSummary resolvedSourceRef) {
    if (req.workflow() != null) {
      DocumentWorkflowAdmission frozen = materials.freezeWorkflow(ownerId, req.workflow());
      return new PreparedNewTask(
          req.content(), List.of(frozen.material()), frozen.source(), null, List.of());
    }
    sandboxes.validate(ownerId, req.executionInputs());
    List<WorkRefSummary> toIndex = new ArrayList<>();
    Set<String> freezeSourceKeys = new LinkedHashSet<>();
    WorkRefSummary sourceRef = resolvedSourceRef;
    if (sourceRef == null && req.targetRef() != null) {
      sourceRef =
          referenceService.verifyAndSummarize(ownerId, req.conversationId(), req.targetRef());
    }
    if (sourceRef != null) {
      toIndex.add(sourceRef);
      collectFreezableSourceKey(freezeSourceKeys, sourceRef.ref());
    }
    for (WorkRef contextRef : req.contextRefs()) {
      WorkRefSummary verified =
          referenceService.verifyAndSummarize(ownerId, req.conversationId(), contextRef);
      toIndex.add(verified);
      collectFreezableSourceKey(freezeSourceKeys, verified.ref());
    }
    if (freezeSourceKeys.size() > MAX_FROZEN_MATERIALS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<MaterialContent> frozenMaterials =
        freezeSourceKeys.stream().map(key -> materials.freeze(ownerId, key)).toList();
    String effectiveGoal = composeEffectiveGoal(req.content(), sourceRef);
    return new PreparedNewTask(effectiveGoal, frozenMaterials, null, sourceRef, toIndex);
  }

  private static void collectFreezableSourceKey(Set<String> keys, WorkRef ref) {
    if (ref instanceof DocumentRef doc) {
      keys.add(doc.documentId());
    } else if (ref instanceof CaptureRef cap) {
      keys.add(MaterialView.CAPTURE_PREFIX + cap.captureId());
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

  private RoutePlan resolveRoute(
      String ownerId, NormalizedRequest req, ConversationSnapshot snapshot) {
    // 1. 显式动作直接映射权威服务，不经过自然语言启发式。
    if (req.action() == ConversationMessageAction.STATUS_QUERY) {
      return RoutePlan.statusQuery(req.targetTaskId());
    }
    if (req.action() == ConversationMessageAction.RESUME) {
      return resolveExplicitResume(req, snapshot);
    }
    if (req.action() == ConversationMessageAction.STEER) {
      return RoutePlan.steer(req.targetTaskId(), req.expectedGoalRevision());
    }
    if (req.action() == ConversationMessageAction.NEW_TASK) {
      return resolveNewTaskLinkage(ownerId, req);
    }

    // 2. AUTO 模式且携带显式工作流、目标引用、沙箱输入、技能或上下文引用时，按新建/关联修改处理。
    if (req.workflow() != null
        || req.targetRef() != null
        || !req.contextRefs().isEmpty()
        || !req.executionInputs().equals(ExecutionInputs.empty())
        || !req.skillIds().isEmpty()
        || req.rework()) {
      return resolveNewTaskLinkage(ownerId, req);
    }

    // 3. AUTO 纯文本且会话内存在活跃/受阻/历史任务时，先判定状态查询与显式继续。
    List<TaskView> existingTasks = snapshot.tasks();
    if (!existingTasks.isEmpty()) {
      if (isNaturalStatusQuery(req.content())) {
        return RoutePlan.statusQuery(req.targetTaskId());
      }
      if (isNaturalResume(req.content())) {
        return resolveAutoResume(existingTasks);
      }
      if (isNaturalModification(req.content())) {
        return resolveAutoModification(ownerId, req, snapshot);
      }
    }
    // 4. 其余独立需求直接创建新任务。
    return RoutePlan.newTask(null, null, null);
  }

  private RoutePlan resolveExplicitResume(NormalizedRequest req, ConversationSnapshot snapshot) {
    TaskView target =
        snapshot.tasks().stream()
            .filter(t -> req.targetTaskId().equals(t.id()))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (TaskStatus.RUNNING.getCode().equals(target.status())
        || TaskStatus.QUEUED.getCode().equals(target.status())) {
      return RoutePlan.alreadyRunning(target);
    }
    return RoutePlan.resume(target.id(), req.expectedGoalRevision());
  }

  private RoutePlan resolveAutoResume(List<TaskView> tasksList) {
    for (int i = tasksList.size() - 1; i >= 0; i--) {
      TaskView task = tasksList.get(i);
      if (TaskStatus.RUNNING.getCode().equals(task.status())
          || TaskStatus.QUEUED.getCode().equals(task.status())) {
        return RoutePlan.alreadyRunning(task);
      }
      if (TaskStatus.BLOCKED.getCode().equals(task.status())) {
        if (hasInFlightExternalAction(task)) {
          return RoutePlan.unresolvedExternal(task);
        }
        return RoutePlan.resume(task.id(), task.goalRevision());
      }
    }
    return RoutePlan.statusQuery(null);
  }

  private RoutePlan resolveAutoModification(
      String ownerId, NormalizedRequest req, ConversationSnapshot snapshot) {
    // 1. 若存在运行中或待确认的非工作流任务且无未知外部写入，直接引导推进当前任务修订。
    for (int i = snapshot.tasks().size() - 1; i >= 0; i--) {
      TaskView task = snapshot.tasks().get(i);
      if (STEERABLE_STATUSES.contains(task.status())
          && task.workflow() == null
          && !hasInFlightExternalAction(task)) {
        return RoutePlan.steer(task.id(), task.goalRevision());
      }
    }
    // 2. 否则在已完成交付物中匹配修改目标；多个同等合理候选无法唯一区分时先发 1 句澄清问题。
    List<WorkRefSummary> candidates = collectCompletedDeliverableTargets(snapshot);
    if (candidates.isEmpty()) {
      return RoutePlan.newTask(null, null, null);
    }
    List<WorkRefSummary> matched = filterMatchingTargets(candidates, req.content());
    List<WorkRefSummary> effective = matched.isEmpty() ? candidates : matched;
    if (effective.size() > 1) {
      return RoutePlan.clarification(effective.subList(0, Math.min(effective.size(), 5)));
    }
    WorkRefSummary chosen = effective.getFirst();
    WorkRefSummary verified =
        referenceService.verifyAndSummarize(ownerId, req.conversationId(), chosen.ref());
    String parentTaskId = verified.sourceTaskId();
    boolean isRework = req.rework() || isNaturalRework(req.content());
    return RoutePlan.newTask(parentTaskId, verified, isRework ? parentTaskId : null);
  }

  private RoutePlan resolveNewTaskLinkage(String ownerId, NormalizedRequest req) {
    if (req.targetRef() == null) {
      return RoutePlan.newTask(null, null, null);
    }
    WorkRefSummary verified =
        referenceService.verifyAndSummarize(ownerId, req.conversationId(), req.targetRef());
    String parentTaskId = verified.sourceTaskId();
    String reworkOfTaskId = req.rework() ? parentTaskId : null;
    return RoutePlan.newTask(parentTaskId, verified, reworkOfTaskId);
  }

  private List<WorkRefSummary> collectCompletedDeliverableTargets(ConversationSnapshot snapshot) {
    Map<String, WorkRefSummary> targets = new LinkedHashMap<>();
    for (int i = snapshot.tasks().size() - 1; i >= 0; i--) {
      TaskView task = snapshot.tasks().get(i);
      if (!TaskStatus.COMPLETED.getCode().equals(task.status())
          && !TaskStatus.BLOCKED.getCode().equals(task.status())) {
        continue;
      }
      for (WorkspaceOutputView output : task.workspaceOutputs()) {
        if ("output".equals(output.role())) {
          int version = Math.max(1, output.version());
          OutputRef ref =
              new OutputRef(
                  task.id(), output.id(), version, output.sha256(), output.relativePath());
          WorkRefSummary summary =
              WorkRefSummary.builder()
                  .ref(ref)
                  .title(output.fileName())
                  .versionLabel("v" + version)
                  .status(output.role())
                  .sourceTaskId(task.id())
                  .goalRevision(task.goalRevision())
                  .touchedAt(output.updatedAt() == null ? Instant.now() : output.updatedAt())
                  .build();
          targets.putIfAbsent(ref.refType() + ":" + ref.objectKey(), summary);
        }
      }
      for (DeliveryItem delivery : task.deliveries()) {
        if (delivery.isDelivered()
            && (delivery.ref() instanceof OutputRef || delivery.ref() instanceof DocumentRef)) {
          WorkRef ref = delivery.ref();
          WorkRefSummary summary =
              WorkRefSummary.builder()
                  .ref(ref)
                  .title(delivery.label())
                  .versionLabel(ref instanceof OutputRef out ? "v" + out.version() : null)
                  .status(delivery.status())
                  .sourceTaskId(task.id())
                  .goalRevision(task.goalRevision())
                  .touchedAt(task.updatedAt() == null ? Instant.now() : task.updatedAt())
                  .build();
          targets.putIfAbsent(ref.refType() + ":" + ref.objectKey(), summary);
        }
      }
    }
    return List.copyOf(targets.values());
  }

  private static List<WorkRefSummary> filterMatchingTargets(
      List<WorkRefSummary> candidates, String message) {
    String lower = message.toLowerCase(Locale.ROOT);
    List<WorkRefSummary> matched = new ArrayList<>();
    for (WorkRefSummary candidate : candidates) {
      String title = candidate.title().toLowerCase(Locale.ROOT);
      if (!title.isBlank() && lower.contains(title)) {
        matched.add(candidate);
      }
    }
    return matched;
  }

  private static String buildDisambiguationQuestion(List<WorkRefSummary> candidates) {
    StringBuilder out = new StringBuilder("当前会话中有多份可修改的成果，请确认你要修改哪一份：");
    for (int i = 0; i < candidates.size(); i++) {
      WorkRefSummary candidate = candidates.get(i);
      out.append("\n").append(i + 1).append(". 《").append(candidate.title()).append("》");
      if (candidate.versionLabel() != null && !candidate.versionLabel().isBlank()) {
        out.append("（").append(candidate.versionLabel()).append("）");
      }
    }
    return out.toString();
  }

  private ConversationMessageView appendUserMessage(
      String ownerId,
      NormalizedRequest req,
      ConversationMessageAction effectiveAction,
      String targetTaskId,
      Long targetGoalRevision,
      String linkedTaskId) {
    List<WorkRef> refs = new ArrayList<>(req.contextRefs());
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
            .references(refs)
            .requestFingerprint(req.fingerprint())
            .build();
    return conversations.appendMessage(command);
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
    if (assistantMessage != null) {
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

  private static boolean hasInFlightExternalAction(TaskView task) {
    return task.proposals().stream()
        .anyMatch(
            p ->
                ProposalStatus.EXECUTING.getCode().equals(p.status())
                    || ProposalStatus.UNKNOWN.getCode().equals(p.status()));
  }

  private static boolean isNaturalStatusQuery(String content) {
    if (content == null || content.length() > MAX_STATUS_QUERY_CHARS) {
      return false;
    }
    return NATURAL_STATUS_PATTERN.matcher(content.strip().toLowerCase(Locale.ROOT)).matches();
  }

  private static boolean isNaturalResume(String content) {
    if (content == null || content.length() > 24) {
      return false;
    }
    return NATURAL_RESUME_PATTERN.matcher(content.strip().toLowerCase(Locale.ROOT)).matches();
  }

  private static boolean isNaturalModification(String content) {
    if (content == null || content.isBlank()) {
      return false;
    }
    for (String cue : MODIFY_CUES) {
      if (content.contains(cue)) {
        return true;
      }
    }
    return false;
  }

  private static boolean isNaturalRework(String content) {
    if (content == null) {
      return false;
    }
    for (String cue : REWORK_CUES) {
      if (content.contains(cue)) {
        return true;
      }
    }
    return false;
  }

  private static String replyIdFor(String userMessageId) {
    return UUID.nameUUIDFromBytes(("reply:" + userMessageId).getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  private static NormalizedRequest normalize(PostMessageCommand raw) {
    if (raw == null || raw.conversationId() == null || raw.conversationId().isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operationId = requireUuid(raw.operationId());
    ConversationMessageAction action =
        raw.action() == null ? ConversationMessageAction.AUTO : raw.action();
    String targetTaskId = optionalUuid(raw.targetTaskId());
    Long expectedRevision = raw.expectedGoalRevision();
    validateActionTarget(action, targetTaskId, expectedRevision);
    String normalizedContent = normalizeContent(action, raw.content());
    if (raw.contextRefs().size() > MAX_CONTEXT_REFS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ExecutionInputs executionInputs =
        raw.executionInputs() == null ? ExecutionInputs.empty() : raw.executionInputs();
    List<String> skillIds = AgentSkills.normalizeTaskSkillIds(raw.skillIds());
    DocumentWorkflowInput workflow = raw.workflow() == null ? null : raw.workflow().normalized();
    validateWorkflowCompatibility(workflow, action, raw, executionInputs, skillIds);
    String fingerprint =
        computeFingerprint(
            action,
            normalizedContent,
            targetTaskId,
            expectedRevision,
            raw,
            executionInputs,
            skillIds,
            workflow);
    return new NormalizedRequest(
        raw.conversationId().strip(),
        operationId,
        normalizedContent,
        action,
        targetTaskId,
        expectedRevision,
        raw.targetRef(),
        raw.rework(),
        raw.contextRefs(),
        executionInputs,
        skillIds,
        raw.expectedSelectionRevision(),
        workflow,
        fingerprint);
  }

  private static String optionalUuid(String rawId) {
    if (rawId == null || rawId.isBlank()) {
      return null;
    }
    return requireUuid(rawId);
  }

  private static void validateActionTarget(
      ConversationMessageAction action, String targetTaskId, Long expectedRevision) {
    boolean requiresTarget =
        action == ConversationMessageAction.STEER || action == ConversationMessageAction.RESUME;
    if (requiresTarget
        && (targetTaskId == null || expectedRevision == null || expectedRevision < 1)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (expectedRevision != null && expectedRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String normalizeContent(ConversationMessageAction action, String rawContent) {
    boolean blank = rawContent == null || rawContent.isBlank();
    if (action == ConversationMessageAction.RESUME && blank) {
      return DEFAULT_RESUME_CONTENT;
    }
    if (action == ConversationMessageAction.STATUS_QUERY && blank) {
      return DEFAULT_STATUS_CONTENT;
    }
    return TaskPolicy.goal(rawContent);
  }

  private static void validateWorkflowCompatibility(
      DocumentWorkflowInput workflow,
      ConversationMessageAction action,
      PostMessageCommand raw,
      ExecutionInputs executionInputs,
      List<String> skillIds) {
    if (workflow == null) {
      return;
    }
    boolean actionAllowed =
        action == ConversationMessageAction.AUTO || action == ConversationMessageAction.NEW_TASK;
    if (!actionAllowed
        || !raw.contextRefs().isEmpty()
        || raw.targetRef() != null
        || !executionInputs.equals(ExecutionInputs.empty())
        || !skillIds.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String computeFingerprint(
      ConversationMessageAction action,
      String normalizedContent,
      String targetTaskId,
      Long expectedRevision,
      PostMessageCommand raw,
      ExecutionInputs executionInputs,
      List<String> skillIds,
      DocumentWorkflowInput workflow) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("action", action.getCode());
    payload.put("content", normalizedContent);
    payload.put("targetTaskId", targetTaskId);
    payload.put("expectedGoalRevision", expectedRevision);
    payload.put("targetRef", raw.targetRef());
    payload.put("rework", raw.rework());
    payload.put("contextRefs", raw.contextRefs());
    payload.put("executionInputs", executionInputs);
    payload.put("skillIds", skillIds);
    payload.put("expectedSelectionRevision", raw.expectedSelectionRevision());
    payload.put("workflowDigest", workflow == null ? null : workflow.digest());
    return sha256(JsonUtils.toCanonicalJson(payload));
  }

  private static String requireUuid(String id) {
    try {
      return UUID.fromString(id).toString();
    } catch (RuntimeException error) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String sha256(String raw) {
    try {
      byte[] digest =
          MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  /**
   * 规范化并带请求指纹的内部消息输入。
   *
   * @param conversationId 会话标识
   * @param operationId 规范化 UUID 操作标识
   * @param content 规范化消息正文
   * @param action 规范化路由动作
   * @param targetTaskId 可选目标任务标识
   * @param expectedGoalRevision 可选预期目标修订号
   * @param targetRef 可选目标对象引用
   * @param rework 是否明确质量返工
   * @param contextRefs 显式选中的上下文引用列表
   * @param executionInputs 沙箱执行输入选项
   * @param skillIds 规范化技能标识列表
   * @param expectedSelectionRevision 可选预期模型选择修订号
   * @param workflow 规范化文档工作流输入
   * @param fingerprint 规范化请求 SHA-256 指纹
   */
  private record NormalizedRequest(
      String conversationId,
      String operationId,
      String content,
      ConversationMessageAction action,
      String targetTaskId,
      Long expectedGoalRevision,
      WorkRef targetRef,
      boolean rework,
      List<WorkRef> contextRefs,
      ExecutionInputs executionInputs,
      List<String> skillIds,
      Long expectedSelectionRevision,
      DocumentWorkflowInput workflow,
      String fingerprint) {}

  /**
   * 路由计划类别。
   */
  private enum RouteKind {
    /** 零副作用状态问答。 */
    STATUS_QUERY,
    /** 目标任务已在运行或排队，平稳返回现状。 */
    ALREADY_RUNNING,
    /** 目标任务存在未知外部写入，提示先核实。 */
    UNRESOLVED_EXTERNAL,
    /** 目标对象存在歧义，返回一句定位澄清问题。 */
    CLARIFICATION,
    /** 恢复受阻任务。 */
    RESUME,
    /** 引导推进运行中或待批任务。 */
    STEER,
    /** 创建独立新任务或关联修改任务。 */
    NEW_TASK
  }

  /**
   * 单次消息路由判定产物。
   *
   * @param kind 路由类别
   * @param targetTaskId 目标任务标识
   * @param expectedGoalRevision 预期目标修订号
   * @param targetTask 目标任务快照
   * @param parentTaskId 关联修改父任务标识
   * @param sourceRef 关联修改来源引用摘要
   * @param reworkOfTaskId 明确返工原任务标识
   * @param clarificationCandidates 澄清候选引用列表
   */
  private record RoutePlan(
      RouteKind kind,
      String targetTaskId,
      Long expectedGoalRevision,
      TaskView targetTask,
      String parentTaskId,
      WorkRefSummary sourceRef,
      String reworkOfTaskId,
      List<WorkRefSummary> clarificationCandidates) {
    static RoutePlan statusQuery(String taskId) {
      return new RoutePlan(RouteKind.STATUS_QUERY, taskId, null, null, null, null, null, List.of());
    }

    static RoutePlan alreadyRunning(TaskView task) {
      return new RoutePlan(
          RouteKind.ALREADY_RUNNING,
          task.id(),
          task.goalRevision(),
          task,
          null,
          null,
          null,
          List.of());
    }

    static RoutePlan unresolvedExternal(TaskView task) {
      return new RoutePlan(
          RouteKind.UNRESOLVED_EXTERNAL,
          task.id(),
          task.goalRevision(),
          task,
          null,
          null,
          null,
          List.of());
    }

    static RoutePlan clarification(List<WorkRefSummary> candidates) {
      return new RoutePlan(RouteKind.CLARIFICATION, null, null, null, null, null, null, candidates);
    }

    static RoutePlan resume(String taskId, long expectedRevision) {
      return new RoutePlan(
          RouteKind.RESUME, taskId, expectedRevision, null, null, null, null, List.of());
    }

    static RoutePlan steer(String taskId, long expectedRevision) {
      return new RoutePlan(
          RouteKind.STEER, taskId, expectedRevision, null, null, null, null, List.of());
    }

    static RoutePlan newTask(String parentTaskId, WorkRefSummary sourceRef, String reworkOfTaskId) {
      return new RoutePlan(
          RouteKind.NEW_TASK, null, null, null, parentTaskId, sourceRef, reworkOfTaskId, List.of());
    }
  }

  /**
   * 事务外准备完成的新建任务输入包。
   *
   * @param effectiveGoal 合并来源版本信息后的有效任务目标
   * @param materials 冻结完成的初始材料列表
   * @param workflowSource 显式工作流源
   * @param sourceRef 核验后的来源对象引用摘要
   * @param referencesToIndex 事务内一并登记到会话引用索引的摘要列表
   */
  private record PreparedNewTask(
      String effectiveGoal,
      List<MaterialContent> materials,
      DocumentWorkflowSource workflowSource,
      WorkRefSummary sourceRef,
      List<WorkRefSummary> referencesToIndex) {}
}

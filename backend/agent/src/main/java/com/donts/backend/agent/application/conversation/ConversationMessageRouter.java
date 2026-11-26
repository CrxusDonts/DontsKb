package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.conversation.ConversationMessageRoute.Plan;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationTurn;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationTurnModel;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.service.RequestedOutputs;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 把显式动作或首轮模型决策核对为可提交的会话路由计划。 */
@Component
@RequiredArgsConstructor
public class ConversationMessageRouter {
  /** 允许追加引导的任务状态。 */
  private static final Set<String> STEERABLE_STATUSES =
      Set.of(TaskStatus.RUNNING.getCode(), TaskStatus.WAITING_CONFIRMATION.getCode());

  /** 查询会话快照。 */
  private final ConversationStore conversations;

  /** 模型响应后重新检查请求会话。 */
  private final ExecutionIdentity identity;

  /** 核对任务来源引用的归属和版本。 */
  private final ConversationReferences referenceService;

  /** 为自由文本生成首轮答复或操作意图。 */
  private final ConversationTurnModel turnModel;

  ConversationMessageRoute route(SessionReference session, ConversationMessageRequest request) {
    ConversationSnapshot snapshot =
        request.pendingSequence() == null
            ? conversations.snapshot(session.ownerId(), request.conversationId())
            : conversations.snapshotForTurn(
                session.ownerId(), request.conversationId(), request.pendingSequence());
    if (!requiresConversationTurn(request)) {
      Plan explicit =
          switch (request.action()) {
            case STATUS_QUERY -> new Plan.StatusQuery(request.targetTaskId());
            case RESUME -> resolveExplicitResume(request, snapshot);
            case STEER -> new Plan.Steer(request.targetTaskId(), request.expectedGoalRevision());
            case NEW_TASK, AUTO -> resolveNewTaskLinkage(session.ownerId(), request);
          };
      return new ConversationMessageRoute(request, explicit);
    }

    // 只把当前快照内的交付物候选发给模型，回包后用同一快照还原候选身份。
    List<WorkRefSummary> sources =
        collectCompletedDeliverableTargets(snapshot).stream().limit(20).toList();
    ConversationTurn turn =
        request.turnBinding() == null
            ? turnModel.respond(
                session, request.content(), snapshot, sources, request.expectedSelectionRevision())
            : turnModel.respondBound(
                session, request.content(), snapshot, sources, request.turnBinding());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (turn == null || turn.decision() == null || turn.decision().action() == null) {
      throw invalidTurn();
    }
    Plan planned =
        resolveModelRoute(session.ownerId(), request, snapshot, sources, turn.decision());
    return new ConversationMessageRoute(request.withTurn(turn), planned);
  }

  static boolean requiresConversationTurn(ConversationMessageRequest req) {
    return req.action() == ConversationMessageAction.AUTO
        && req.workflow() == null
        && req.documentDraft() == null
        && req.targetRef() == null
        && req.contextRefs().isEmpty()
        && req.executionInputs().equals(ExecutionInputs.empty())
        && req.skillIds().isEmpty()
        && !req.rework();
  }

  private Plan resolveModelRoute(
      String ownerId,
      ConversationMessageRequest req,
      ConversationSnapshot snapshot,
      List<WorkRefSummary> sources,
      ConversationTurn.Decision decision) {
    if (decision.statusTaskId() != null) {
      taskInSnapshot(snapshot, decision.statusTaskId());
    }
    return switch (decision.action()) {
      case STATUS -> {
        if (decision.taskId() != null) {
          taskInSnapshot(snapshot, decision.taskId());
        }
        yield new Plan.StatusQuery(decision.taskId());
      }
      case ANSWER ->
          !decision.outputs().isEmpty() || RequestedOutputs.isRequested(req.content())
              ? new Plan.NewTask(null, null, null, null)
              : new Plan.Answer(requireText(decision));
      case CLARIFY ->
          new Plan.Clarification(requireText(decision), sources.stream().limit(5).toList());
      case START -> new Plan.NewTask(null, null, null, requireText(decision));
      case STEER, RESUME -> resolveModelTaskRoute(snapshot, decision);
      case REVISE -> resolveModelRevision(ownerId, req.conversationId(), sources, decision);
    };
  }

  private Plan resolveModelTaskRoute(
      ConversationSnapshot snapshot, ConversationTurn.Decision decision) {
    TaskView target = taskInSnapshot(snapshot, decision.taskId());
    if (!Long.valueOf(target.goalRevision()).equals(decision.goalRevision())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (hasInFlightExternalAction(target)) {
      return new Plan.UnresolvedExternal(target);
    }
    if (decision.action() == ConversationTurn.Action.RESUME) {
      return resumePlan(target, target.goalRevision());
    }
    if (target.workflow() != null || !STEERABLE_STATUSES.contains(target.status())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return new Plan.Steer(target.id(), target.goalRevision());
  }

  private Plan.NewTask resolveModelRevision(
      String ownerId,
      String conversationId,
      List<WorkRefSummary> sources,
      ConversationTurn.Decision decision) {
    String initialApproach = requireText(decision);
    Integer position = decision.source();
    if (position == null || position < 1 || position > sources.size()) {
      throw invalidTurn();
    }
    WorkRefSummary chosen = sources.get(position - 1);
    WorkRefSummary verified =
        referenceService.verifyAndSummarize(ownerId, conversationId, chosen.ref());
    String parent = chosen.sourceTaskId();
    WorkRefSummary source = verified.toBuilder().sourceTaskId(parent).build();
    return new Plan.NewTask(
        parent, source, Boolean.TRUE.equals(decision.rework()) ? parent : null, initialApproach);
  }

  private static TaskView taskInSnapshot(ConversationSnapshot snapshot, String id) {
    return snapshot.tasks().stream()
        .filter(t -> t.id().equals(id))
        .findFirst()
        .orElseThrow(ConversationMessageRouter::invalidTurn);
  }

  private static String requireText(ConversationTurn.Decision decision) {
    if (decision.text() == null || decision.text().isBlank() || decision.text().length() > 12000) {
      throw invalidTurn();
    }
    return decision.text().strip();
  }

  private static BusinessException invalidTurn() {
    return new BusinessException(ErrorCode.AGENT_TURN_UNAVAILABLE);
  }

  private Plan resolveExplicitResume(
      ConversationMessageRequest req, ConversationSnapshot snapshot) {
    TaskView target =
        snapshot.tasks().stream()
            .filter(t -> req.targetTaskId().equals(t.id()))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return resumePlan(target, req.expectedGoalRevision());
  }

  private Plan resumePlan(TaskView target, long revision) {
    if (hasInFlightExternalAction(target)) {
      return new Plan.UnresolvedExternal(target);
    }
    if (TaskStatus.RUNNING.getCode().equals(target.status())
        || TaskStatus.QUEUED.getCode().equals(target.status())) {
      return new Plan.AlreadyRunning(target);
    }
    return new Plan.Resume(target.id(), revision);
  }

  private Plan resolveNewTaskLinkage(String ownerId, ConversationMessageRequest req) {
    if (req.targetRef() == null) {
      return new Plan.NewTask(null, null, null, null);
    }
    WorkRefSummary verified =
        referenceService.verifyAndSummarize(ownerId, req.conversationId(), req.targetRef());
    String parentTaskId = verified.sourceTaskId();
    String reworkOfTaskId = req.rework() ? parentTaskId : null;
    return new Plan.NewTask(parentTaskId, verified, reworkOfTaskId, null);
  }

  private static List<WorkRefSummary> collectCompletedDeliverableTargets(
      ConversationSnapshot snapshot) {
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

  private static boolean hasInFlightExternalAction(TaskView task) {
    return task.proposals().stream()
        .anyMatch(
            p ->
                ProposalStatus.EXECUTING.getCode().equals(p.status())
                    || ProposalStatus.UNKNOWN.getCode().equals(p.status()));
  }
}

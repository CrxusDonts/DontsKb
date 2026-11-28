package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.conversation.ConversationMessageRoute.Plan;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 把显式动作及常规消息直接核对为可提交的会话路由计划。 */
@Component
@RequiredArgsConstructor
public class ConversationMessageRouter {
  /** 查询会话快照。 */
  private final ConversationStore conversations;

  /** 核对任务来源引用的归属和版本。 */
  private final ConversationReferences referenceService;

  ConversationMessageRoute route(SessionReference session, ConversationMessageRequest request) {
    Plan plan =
        switch (request.action()) {
          case STATUS_QUERY -> new Plan.StatusQuery(request.targetTaskId());
          case RESUME ->
              resolveExplicitResume(
                  request, conversations.snapshot(session.ownerId(), request.conversationId()));
          case STEER -> new Plan.Steer(request.targetTaskId(), request.expectedGoalRevision());
          case NEW_TASK, AUTO -> resolveNewTaskLinkage(session.ownerId(), request);
        };
    return new ConversationMessageRoute(request, plan);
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
      return new Plan.NewTask(null, null, null);
    }
    WorkRefSummary verified =
        referenceService.verifyAndSummarize(ownerId, req.conversationId(), req.targetRef());
    String parentTaskId = verified.sourceTaskId();
    String reworkOfTaskId = req.rework() ? parentTaskId : null;
    return new Plan.NewTask(parentTaskId, verified, reworkOfTaskId);
  }

  private static boolean hasInFlightExternalAction(TaskView task) {
    return task.proposals().stream()
        .anyMatch(
            p ->
                ProposalStatus.EXECUTING.getCode().equals(p.status())
                    || ProposalStatus.UNKNOWN.getCode().equals(p.status()));
  }
}

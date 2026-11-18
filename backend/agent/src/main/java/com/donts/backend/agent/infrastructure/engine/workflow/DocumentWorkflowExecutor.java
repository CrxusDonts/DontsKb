package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.content.dto.PreparedWorkflowReview;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskRunContext;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import java.util.List;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 复用两种任务的审阅发布和失败恢复。 */
@Component
@RequiredArgsConstructor
public class DocumentWorkflowExecutor {
  /** 准备发布审阅的状态。 */
  private static final String REVIEW = "prepare_review";

  /** 复用已完成候选的检查点。 */
  private static final String CANDIDATE = "review_candidate";

  /** 各业务目标的内容准备器。 */
  private final List<DocumentWorkflow> workflows;

  /** 恢复上一阶段的成功结果。 */
  private final DocumentWorkflowProgress progress;

  /** 校验候选及冻结审批的入口。 */
  private final DocumentCandidates candidates;

  /** 保证发布审批与停止执行一次提交。 */
  private final TaskFence fence;

  /** 将任务推进到待确认。 */
  private final TaskRunContext tasks;

  public DocumentWorkflowSource source(ExecutionLease lease) {
    return progress.source(lease);
  }

  public PreparedWorkflowReview prepare(
      ExecutionLease lease, DocumentWorkflowSource source, BooleanSupplier active) {
    CandidateView candidate = progress.get(lease, CANDIDATE, CandidateView.class);
    if (candidate == null) {
      DocumentWorkflow workflow =
          workflows.stream()
              .filter(item -> item.type().equals(source.target().type()))
              .findFirst()
              .orElseThrow();
      candidate = workflow.prepare(lease, source, active);
      progress.save(lease, REVIEW, CANDIDATE, candidate);
    }
    return candidates.stageWorkflowReview(lease, source, candidate);
  }

  public void publishReview(
      ExecutionLease lease, DocumentWorkflowSource source, PreparedWorkflowReview staged) {
    fence.fenced(
        lease,
        () -> {
          candidates.publishWorkflowReview(lease, source, staged);
          tasks.finish(lease, null, TaskBlockerCode.APPROVAL_REQUIRED.getCode());
          return null;
        });
  }
}

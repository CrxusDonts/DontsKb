package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;

/**
 * 已根据当前会话快照和可信身份核对的消息处理计划。
 *
 * @param request 规范化的消息输入，包含路由时取得的模型决策和用量
 * @param plan 本次事务消费的计划
 */
record ConversationMessageRoute(ConversationMessageRequest request, Plan plan) {
  /** 消息提交或任务操作需要的可信参数。 */
  sealed interface Plan {
    /**
     * @param text 直接答复的正文
     */
    record Answer(String text) implements Plan {}

    /**
     * @param targetTaskId 用户查询的任务，可缺省以查询当前进展
     */
    record StatusQuery(String targetTaskId) implements Plan {}

    /**
     * @param task 已运行或已排队的任务快照
     */
    record AlreadyRunning(TaskView task) implements Plan {}

    /**
     * @param task 有尚待核实外部操作的任务快照
     */
    record UnresolvedExternal(TaskView task) implements Plan {}

    /**
     * @param text 澄清问题正文
     * @param candidates 可供选择的来源候选
     */
    record Clarification(String text, List<WorkRefSummary> candidates) implements Plan {}

    /**
     * @param taskId 待恢复任务
     * @param expectedGoalRevision 事务提交时必须核对的目标修订
     */
    record Resume(String taskId, long expectedGoalRevision) implements Plan {}

    /**
     * @param taskId 待引导任务
     * @param expectedGoalRevision 事务提交时必须核对的目标修订
     */
    record Steer(String taskId, long expectedGoalRevision) implements Plan {}

    /**
     * @param parentTaskId 可选来源任务
     * @param sourceRef 可选核验后的来源引用
     * @param reworkOfTaskId 显式返工时对应的原任务
     * @param initialApproach 首轮模型给执行器的第一步，可为空
     */
    record NewTask(
        String parentTaskId,
        WorkRefSummary sourceRef,
        String reworkOfTaskId,
        String initialApproach)
        implements Plan {}
  }
}

package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import lombok.Builder;

/**
 * {@code delegate_tasks} 工具回传给父 Agent 的单条结构化结果，在摘要截断时显式携带只读引用。
 *
 * @param id 派生子任务 UUID 标识
 * @param goal 本项分工目标
 * @param role 子 Agent 角色短标签，可为空
 * @param status 终态编码：succeeded、failed 或 cancelled
 * @param summary 回传摘要（上限 4000 字）或未完成原因，可为空
 * @param truncated 摘要是否相对完整正文发生截断
 * @param fullResultRef 截断时供父 Agent 通过 read_execution_result 读取全文的引用 ID，未截断为空
 * @param fullResultChars 完整正文字符数，未产出时为空
 * @param errorCode 结构化失败或取消原因编码，成功时为空
 * @param errorMessage 面向用户的脱敏中文诊断说明，成功时为空
 * @param iterationCount 已执行的模型迭代轮次
 * @param toolCallCount 已执行的只读工具调用次数
 * @param durationMs 执行耗时（毫秒），可为空
 */
@Builder
record DelegatedToolResultItem(
    String id,
    String goal,
    String role,
    String status,
    String summary,
    boolean truncated,
    String fullResultRef,
    Integer fullResultChars,
    String errorCode,
    String errorMessage,
    int iterationCount,
    int toolCallCount,
    Long durationMs) {

  static DelegatedToolResultItem from(DelegatedTaskView view, String fullResultRef) {
    return DelegatedToolResultItem.builder()
        .id(view.id())
        .goal(view.goal())
        .role(view.role())
        .status(view.status())
        .summary(view.summary())
        .truncated(view.truncated())
        .fullResultRef(fullResultRef)
        .fullResultChars(view.fullResultChars())
        .errorCode(view.errorCode())
        .errorMessage(view.errorMessage())
        .iterationCount(view.iterationCount())
        .toolCallCount(view.toolCallCount())
        .durationMs(view.durationMs())
        .build();
  }
}

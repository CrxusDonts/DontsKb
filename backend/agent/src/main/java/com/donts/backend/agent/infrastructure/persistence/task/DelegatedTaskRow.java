package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import java.time.Instant;
import lombok.Builder;

/**
 * 派生子任务完整持久化行投影；字段顺序与 {@link DelegatedTaskMapper#COLUMNS} 严格一致。
 *
 * @param id 派生子任务 UUID 标识
 * @param parentTaskId 所属父任务标识
 * @param ownerId 所属可信账号标识
 * @param goalRevision 所属父任务目标修订
 * @param runId 初始化该分工的父运行标识
 * @param fingerprint 精确分工（目标、背景、角色）的 SHA-256 摘要
 * @param goal 分工目标
 * @param role 子 Agent 角色短标签，可为空
 * @param contextText 父任务传入的原始背景材料，可为空
 * @param status 当前状态编码
 * @param summary 结果摘要或未完成说明，可为空
 * @param currentActivity 运行中当前活动提示，终态为空
 * @param iterationCount 已执行的模型迭代轮次
 * @param maxIterations 允许的最大迭代轮次
 * @param toolCallCount 已执行的只读工具调用次数
 * @param traceVersion 单调递增轨迹版本号
 * @param errorCode 结构化失败或取消原因编码，可为空
 * @param errorMessage 面向用户的脱敏中文诊断说明，可为空
 * @param errorDiagnostic 脱敏后的技术诊断行，可为空
 * @param truncated 摘要是否相对完整正文发生截断
 * @param fullResultRef 超长正文在 ExecutionResults 中的引用 UUID，可为空
 * @param fullResultChars 完整正文字符数，可为空
 * @param startedAt 开始执行时刻，可为空
 * @param finishedAt 结束时刻，可为空
 * @param durationMs 执行耗时（毫秒），可为空
 */
@Builder
public record DelegatedTaskRow(
    String id,
    String parentTaskId,
    String ownerId,
    long goalRevision,
    String runId,
    String fingerprint,
    String goal,
    String role,
    String contextText,
    String status,
    String summary,
    String currentActivity,
    int iterationCount,
    int maxIterations,
    int toolCallCount,
    int traceVersion,
    String errorCode,
    String errorMessage,
    String errorDiagnostic,
    boolean truncated,
    String fullResultRef,
    Integer fullResultChars,
    Instant startedAt,
    Instant finishedAt,
    Long durationMs) {

  /**
   * 映射为父任务快照与 SSE 共用的轻量摘要视图（不包含背景、完整正文与技术诊断）。
   *
   * @return 轻量派生子任务摘要
   */
  DelegatedTaskView view() {
    return DelegatedTaskView.builder()
        .id(id)
        .goal(goal)
        .role(role)
        .status(status)
        .summary(summary)
        .currentActivity(currentActivity)
        .iterationCount(iterationCount)
        .maxIterations(maxIterations)
        .toolCallCount(toolCallCount)
        .traceVersion(traceVersion)
        .durationMs(durationMs)
        .errorCode(errorCode)
        .errorMessage(errorMessage)
        .truncated(truncated)
        .fullResultChars(fullResultChars)
        .startedAt(startedAt)
        .finishedAt(finishedAt)
        .build();
  }
}

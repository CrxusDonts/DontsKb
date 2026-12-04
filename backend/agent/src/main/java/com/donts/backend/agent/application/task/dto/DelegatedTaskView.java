package com.donts.backend.agent.application.task.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.time.Instant;
import lombok.Builder;

/**
 * 父任务上展示的派生子任务轻量摘要，与公开 OpenAPI {@code AgentDelegatedTask} 字段一一对应。
 *
 * @param id 分工的稳定 UUID 标识
 * @param goal 分工目标
 * @param role 子 Agent 角色短标签（如 知识调研、协议对照、内容审阅），可为空
 * @param status 当前状态：running、succeeded、failed 或 cancelled
 * @param summary 完成摘要或本次未完成的原因，可为空
 * @param currentActivity 运行中当前动作或工具阶段，终态时为空
 * @param iterationCount 已执行的模型迭代轮次
 * @param maxIterations 本次子任务允许的最大迭代轮次
 * @param toolCallCount 已执行的只读工具调用次数
 * @param traceVersion 单调递增的轨迹版本号，仅在用户打开详情时触发增量拉取
 * @param durationMs 子任务执行耗时（毫秒），运行中为空
 * @param errorCode 结构化失败或取消原因编码，正常时为空
 * @param errorMessage 面向用户的脱敏中文诊断说明，正常时为空
 * @param truncated 回传摘要是否相对完整正文发生截断
 * @param fullResultChars 完整产出正文的字符数，未产出时为空
 * @param startedAt 子任务开始执行时刻（UTC），可为空
 * @param finishedAt 子任务结束时刻（UTC），运行中为空
 */
@Builder(toBuilder = true)
@JsonInclude(Include.ALWAYS)
public record DelegatedTaskView(
    String id,
    String goal,
    String role,
    String status,
    String summary,
    String currentActivity,
    int iterationCount,
    int maxIterations,
    int toolCallCount,
    int traceVersion,
    Long durationMs,
    String errorCode,
    String errorMessage,
    boolean truncated,
    Integer fullResultChars,
    Instant startedAt,
    Instant finishedAt) {}

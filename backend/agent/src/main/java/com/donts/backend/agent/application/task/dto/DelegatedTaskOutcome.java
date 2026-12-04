package com.donts.backend.agent.application.task.dto;

import lombok.Builder;

/**
 * 派生子任务结束时提交给存储层的完整终态载荷。
 *
 * @param status 终态编码：succeeded、failed 或 cancelled
 * @param summary 回传给父任务与摘要展示的有界正文（上限 4000 字符），可为空
 * @param errorCode 结构化失败或取消原因编码，成功时为空
 * @param errorMessage 面向用户的脱敏中文诊断说明，成功时为空
 * @param errorDiagnostic 脱敏后的技术诊断行，供详情页折叠展示，成功时为空
 * @param truncated 摘要是否相对完整正文发生截断
 * @param fullResultRef 超过 4000 字时在 ExecutionResults 中保存的只读引用 UUID，可为空
 * @param fullResultChars 完整产出的字符数，未产出时为空
 * @param durationMs 子任务总执行耗时（毫秒），可为空
 */
@Builder
public record DelegatedTaskOutcome(
    String status,
    String summary,
    String errorCode,
    String errorMessage,
    String errorDiagnostic,
    boolean truncated,
    String fullResultRef,
    Integer fullResultChars,
    Long durationMs) {}

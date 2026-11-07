package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.task.dto.TaskView;

/**
 * 事件对应的任务、文本与错误信息。
 *
 * @param task 最新任务快照，无任务快照时为 null
 * @param text 增量文本，无文本时为 null
 * @param code 稳定业务编码，无对应错误时为 null
 */
public record EventPayload(TaskView task, String text, String code) {}

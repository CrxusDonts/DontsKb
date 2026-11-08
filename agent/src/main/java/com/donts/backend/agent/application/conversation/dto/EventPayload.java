package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.task.dto.TaskView;
import lombok.Builder;

/**
 * 事件对应的任务、文本与错误信息。
 *
 * @param task 最新任务快照，无任务快照时为 null
 * @param text 增量文本，无文本时为 null
 * @param code 稳定业务编码，无对应错误时为 null
 * @param kind 自动判断后的具体类型，仅 kind_resolved 事件存在
 * @param reason 判断或回退理由，最多200个Unicode码点，仅 kind_resolved 事件存在
 * @param fallback 是否因约束或判断失败回退，仅 kind_resolved 事件存在
 */
@Builder
public record EventPayload(
    TaskView task, String text, String code, String kind, String reason, Boolean fallback) {
  public EventPayload(TaskView task, String text, String code) {
    this(task, text, code, null, null, null);
  }
}

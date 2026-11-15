package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.task.dto.TaskView;
import lombok.Builder;

/**
 * 事件对应的任务、文本与错误信息。
 *
 * @param task     最新任务快照，无任务快照时为 null
 * @param text     增量文本，无文本时为 null
 * @param code     稳定业务编码，无对应错误时为 null
 * @param kind     历史类型解析迁移为 activity 后保留的具体类型，新事件不写入
 * @param reason   历史类型解析迁移后保留的理由，最多200个Unicode码点，新事件不写入
 * @param sandbox  新沙箱事件安全元数据，可为空
 * @param fallback 历史类型解析迁移后保留的回退标记，新事件不写入
 * @param executionItem 脱敏执行项摘要，可空；完整输入返回通过详情接口读取
 * @param messageId 片段或消息关闭事件对应的稳定消息标识
 */
@Builder
public record EventPayload(
    TaskView task,
    String text,
    String code,
    String kind,
    String reason,
    Boolean fallback,
    SandboxEventView sandbox,
    ExecutionItem executionItem,
    String messageId) {
  public EventPayload(TaskView task, String text, String code) {
    this(task, text, code, null, null, null, null, null, null);
  }
}

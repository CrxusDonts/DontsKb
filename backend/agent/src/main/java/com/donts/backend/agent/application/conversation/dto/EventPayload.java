package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import java.util.List;
import lombok.Builder;

/**
 * 会话增量事件的公开载荷，统一覆盖消息、交付项、工作引用、任务快照、流片段、沙箱及执行项事件。
 *
 * @param task 最新任务快照，无任务快照时为 null
 * @param text 增量文本，无文本时为 null
 * @param code 稳定业务编码，无对应错误时为 null
 * @param sandbox 沙箱事件安全元数据，可为空
 * @param executionItem 脱敏执行项摘要，可空；完整输入返回通过详情接口读取
 * @param messageId 片段或消息关闭事件对应的稳定流消息标识
 * @param discarded 闭合时为 true 表示撤回该候选答复，未撤回时省略
 * @param message 会话消息事件对应的公开消息视图，非消息事件时为 null
 * @param deliveries 交付状态变更事件对应的最新逐项交付列表，非交付事件时为 null
 * @param reference 随事件一并通知的新增或更新工作对象引用摘要，可为 null
 * @param approvalMode 会话审批模式变更事件携带的最新模式编码，可为 null
 * @param reasoningEffort 会话思考强度变更事件携带的最新强度编码，恢复跟随默认时为 null
 * @param currentAction 轻量活动进展事件携带的最新任务当前动作（空串表示清空），非进展事件时为 null
 * @param contextUsage 手动压缩完成事件携带的最新会话上下文窗口占用遥测，非压缩事件时为 null
 * @param title 会话标题变更事件携带的最新标题文本，非标题事件时为 null
 * @param memoryUpdate 个人记忆变更事件携带的记忆回执载荷，非记忆变更事件时为 null
 */
@Builder(toBuilder = true)
public record EventPayload(
    TaskView task,
    String text,
    String code,
    SandboxEventView sandbox,
    ExecutionItem executionItem,
    String messageId,
    Boolean discarded,
    ConversationMessageView message,
    List<DeliveryItem> deliveries,
    WorkRefSummary reference,
    String approvalMode,
    String reasoningEffort,
    String currentAction,
    ConversationContextUsage contextUsage,
    String title,
    MemoryUpdateEvent memoryUpdate) {
  public EventPayload {
    deliveries = deliveries == null ? null : List.copyOf(deliveries);
  }

  public EventPayload(TaskView task, String text, String code) {
    this(
        task, text, code, null, null, null, null, null, null, null, null, null, null, null, null,
        null);
  }
}

package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.schedule.dto.ScheduleTrigger;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import lombok.Builder;

/**
 * 统一的任务准入与入队命令，替换旧版六层重载的 enqueue 签名。
 *
 * @param session 发起请求的可信设备会话引用
 * @param conversationId 所属会话标识
 * @param operationId 同一会话内的幂等操作标识
 * @param requestedOutputs 此轮需要正式发布的文件清单
 * @param goal 经规范化校验的任务目标正文
 * @param contextMaterials 准入时随任务冻结的初始材料内容列表
 * @param executionInputs 沙箱输入附件
 * @param inputOutputs 用户选中并已核验的产物版本列表
 * @param documentDraft 用户选定的文章草稿交付
 * @param expectedSelectionRevision 调用方确认的会话模型选择修订，可为空
 * @param expectedApprovalMode 调用方确认的会话审批模式，可为空
 * @param workflow 显式文档工作流源，普通对话任务为 null
 * @param skillIds 用户显式钉选的技能标识列表
 * @param triggerMessageId 触发本任务的会话消息标识，可为空
 * @param parentTaskId 续改已有任务时的父任务标识，可为空
 * @param sourceRef 续改已完成产物或文档时的来源引用摘要，可为空
 * @param reworkOfTaskId 用户明确要求质量返工时的原任务标识，可为空
 * @param scheduleTrigger 定时投递来源；存在时冻结计划专属权限快照
 * @param initialDeliveries 准入时确定的初始逐项交付要求，为空时自动生成默认答复交付要求
 * @param taskId 可选预分配任务标识（用于替换重跑场景保持软标记与新任务 ID 一致），为空时自动生成 UUID
 * @param replacingTask 本次入队是否用于替换最近一轮任务（为真时在入队 TASK 事件中附带重算后的 contextUsage）
 */
@Builder(toBuilder = true)
public record EnqueueTaskCommand(
    SessionReference session,
    String conversationId,
    String operationId,
    String goal,
    List<RequestedOutput> requestedOutputs,
    List<MaterialContent> contextMaterials,
    ExecutionInputs executionInputs,
    List<OutputRef> inputOutputs,
    DocumentDraftRequest documentDraft,
    Long expectedSelectionRevision,
    String expectedApprovalMode,
    DocumentWorkflowSource workflow,
    List<String> skillIds,
    String triggerMessageId,
    String parentTaskId,
    WorkRefSummary sourceRef,
    String reworkOfTaskId,
    List<DeliveryRequirement> initialDeliveries,
    ScheduleTrigger scheduleTrigger,
    String taskId,
    boolean replacingTask) {
  public EnqueueTaskCommand {
    requestedOutputs = requestedOutputs == null ? List.of() : List.copyOf(requestedOutputs);
    contextMaterials = contextMaterials == null ? List.of() : List.copyOf(contextMaterials);
    inputOutputs = inputOutputs == null ? List.of() : List.copyOf(inputOutputs);
    executionInputs = executionInputs == null ? ExecutionInputs.empty() : executionInputs;
    skillIds = skillIds == null ? List.of() : List.copyOf(skillIds);
    initialDeliveries = initialDeliveries == null ? List.of() : List.copyOf(initialDeliveries);
  }
}

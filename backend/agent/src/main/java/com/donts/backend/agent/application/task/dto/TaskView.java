package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.dto.UsedSource;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.schedule.dto.ScheduleTrigger;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.TaskBlockerCatalog;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 任务详情与事件共享的公开状态快照；使用逐项交付列表替代旧版 AgentExecutionOutcome 与单值 TaskKind。
 *
 * @param readOnly 本任务是否只允许查询
 * @param id 任务稳定标识
 * @param conversationId 所属会话标识
 * @param goal 当前执行目标
 * @param goalRevision 目标修订号，防止旧目标结果覆盖新目标
 * @param status 当前处理状态的稳定字符串编码
 * @param modelName 任务绑定版本的模型名，不随会话切换而变化
 * @param modelId 固定到本次任务的模型标识
 * @param answer 已通过完成检查的回答，未完成时为 null
 * @param currentText 当前模型响应正文，不含早前执行说明
 * @param blocker 阻塞原因编码或说明，未阻塞时为 null
 * @param blockerMessage 服务端权威阻塞原因中文说明，未阻塞或未知编码时为 null
 * @param modelRequests 任务所有运行累计预留的模型请求次数
 * @param activeMillis 任务各运行与外部核实累计活跃时间，单位毫秒
 * @param historyTurns 冻结历史中实际保留的完整问答轮数
 * @param historyOmitted 因轮数或字符预算省略的历史问答轮数
 * @param plan 任务计划文本，尚未形成时为 null
 * @param currentAction 当前执行阶段的说明，可为空
 * @param toolCalls 任务各轮工具额度扣减与外部核实请求的累计次数
 * @param authorization 任务预算授权轮次，用于区分续跑预算
 * @param usedSources 此修订的回答引用且有阅读记录的冻结材料
 * @param materials 当前任务冻结并记录读取进度的材料列表
 * @param proposals 任务关联的审批提案列表
 * @param editProgress 当前目标中已保存的编辑进度，来自正式文章写入回执
 * @param deliveries 当前目标修订的逐项交付状态列表
 * @param sandbox 显式代码任务的安全快照，普通任务为 null
 * @param inputAssets 任务挂载的本地上传输入资产元数据
 * @param workspaceOutputs 沙箱自动采集或主动发布的工作区产物清单
 * @param executionPolicy 当前预算周期的执行限额快照
 * @param executionUsage 当前预算周期的实际消耗统计
 * @param inFlightModelRequest 当前实际派发且未结束的安全模型身份
 * @param messageHistory 固定快照中的已闭合消息首页
 * @param currentMessageId 当前尚未闭合的流式消息标识
 * @param workflow 明确选择的工作流目标和进度
 * @param scheduleTrigger 可由投递账本核实的本次计划运行，普通任务为空
 * @param triggerMessageId 触发本任务的会话消息标识，可为 null
 * @param parentTaskId 关联修改的父任务标识，独立任务为 null
 * @param sourceRef 正在修改的来源产物或文档引用摘要，驱动界面来源徽章
 * @param reworkOfTaskId 用户明确要求返工的原任务标识，非返工任务为 null
 * @param delegatedTasks 当前目标修订的派生工作，按发起顺序排列
 * @param queueDisposition 排队操作后的源任务处置状态，普通任务为 null
 * @param supersededByTaskId 若已被用户修改重跑替代，指向替代新任务标识，否则为 null
 * @param canManageQueuedTask 任务处于从未运行的首次排队阶段
 * @param canApplyQueuedText 此排队任务可作为纯文本补充
 * @param createdAt 创建时刻，对外采用 ISO 8601 UTC 字符串
 * @param updatedAt 最近更新时刻，对外采用 ISO 8601 UTC 字符串
 */
@Builder(toBuilder = true)
public record TaskView(
    String id,
    Boolean readOnly,
    String conversationId,
    String goal,
    long goalRevision,
    String status,
    String modelId,
    String modelName,
    String answer,
    String currentText,
    String blocker,
    String blockerMessage,
    int modelRequests,
    long activeMillis,
    int historyTurns,
    int historyOmitted,
    String plan,
    String currentAction,
    int toolCalls,
    int authorization,
    List<MaterialView> materials,
    List<UsedSource> usedSources,
    List<ProposalSummary> proposals,
    List<DeliveryItem> deliveries,
    DocumentEditProgress editProgress,
    SandboxTaskView sandbox,
    List<WorkspaceInputAssetView> inputAssets,
    List<WorkspaceOutputView> workspaceOutputs,
    ExecutionPolicySnapshot executionPolicy,
    ExecutionUsageView executionUsage,
    InFlightModelRequest inFlightModelRequest,
    StreamMessagePage messageHistory,
    String currentMessageId,
    DocumentWorkflowView workflow,
    ScheduleTrigger scheduleTrigger,
    String triggerMessageId,
    String parentTaskId,
    WorkRefSummary sourceRef,
    String reworkOfTaskId,
    List<DelegatedTaskView> delegatedTasks,
    String queueDisposition,
    String supersededByTaskId,
    Boolean canManageQueuedTask,
    Boolean canApplyQueuedText,
    Instant createdAt,
    Instant updatedAt) {
  public TaskView {
    blockerMessage =
        blockerMessage != null ? blockerMessage : TaskBlockerCatalog.messageFor(blocker);
    usedSources = usedSources == null ? List.of() : List.copyOf(usedSources);
    materials = materials == null ? List.of() : List.copyOf(materials);
    proposals = proposals == null ? List.of() : List.copyOf(proposals);
    deliveries = deliveries == null ? List.of() : List.copyOf(deliveries);
    inputAssets = inputAssets == null ? List.of() : List.copyOf(inputAssets);
    delegatedTasks = delegatedTasks == null ? List.of() : List.copyOf(delegatedTasks);
    workspaceOutputs = workspaceOutputs == null ? List.of() : List.copyOf(workspaceOutputs);
  }

  /** 在当前快照下是否允许原地继续任务。 */
  @JsonProperty(access = JsonProperty.Access.READ_ONLY)
  public boolean canResume() {
    return TaskPolicy.canResume(
        status,
        blocker,
        workflow != null,
        hasInFlightExternalAction(),
        deliveries.stream().anyMatch(item -> item.statusEnum() == DeliveryStatus.UNKNOWN));
  }

  /** 提案的外部写入仍在执行或结果尚未核实。 */
  public boolean hasInFlightExternalAction() {
    return proposals.stream()
        .anyMatch(
            proposal ->
                ProposalStatus.findByCode(proposal.status())
                    .map(ProposalStatus::isInFlightExternalAction)
                    .orElse(false));
  }
}

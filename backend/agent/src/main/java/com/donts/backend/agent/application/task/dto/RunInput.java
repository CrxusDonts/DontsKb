package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.List;
import java.util.Set;
import lombok.Builder;

/**
 * 一次运行的不可变输入快照，将模型执行上下文与租约隔离状态解耦；仅 TaskRunner 与 AgentEngine 持有。
 *
 * @param lease 本次运行的可信租约围栏
 * @param goal 当前目标修订对应的完整执行目标
 * @param modelId 准入时冻结的模型标识
 * @param modelVersion 准入时冻结的模型部署版本
 * @param history 执行开始时冻结的有界历史问答窗口
 * @param visibleRefs 服务端签发给本轮的可见短引用列表
 * @param previousOutput 断点恢复前的已持久化文本输出，可为空
 * @param policy 当前预算周期冻结的执行限额与模型参数
 * @param capabilities 准入时冻结的工具、技能与沙箱能力快照
 * @param workflow 显式选择的固定文档工作流源，非工作流任务为 null
 * @param deliveryRequirements 当前目标修订的逐项交付要求列表
 * @param completedTargets 当前目标已经核验通过的结果，供恢复时避免重复执行
 * @param activatedSkills 本任务已激活并持久化的技能名称集合，用于沙箱重启或续跑时自动重挂
 */
@Builder(toBuilder = true)
public record RunInput(
    RunLease lease,
    String goal,
    String modelId,
    String modelVersion,
    HistoryWindow history,
    List<VisibleWorkRef> visibleRefs,
    String previousOutput,
    ExecutionPolicySnapshot policy,
    CapabilitySnapshot capabilities,
    DocumentWorkflowSource workflow,
    List<DeliveryRequirement> deliveryRequirements,
    List<DeliveryItem> completedTargets,
    Set<String> activatedSkills) {
  public RunInput {
    completedTargets = completedTargets == null ? List.of() : List.copyOf(completedTargets);
    visibleRefs = visibleRefs == null ? List.of() : List.copyOf(visibleRefs);
    deliveryRequirements =
        deliveryRequirements == null ? List.of() : List.copyOf(deliveryRequirements);
    activatedSkills = activatedSkills == null ? Set.of() : Set.copyOf(activatedSkills);
  }
}

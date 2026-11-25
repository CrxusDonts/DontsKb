package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.List;
import lombok.Builder;

/**
 * 一次运行的不可变输入快照，将模型执行上下文与租约隔离状态解耦；仅 TaskRunner 与 AgentEngine 持有。
 *
 * @param lease 本次运行的可信租约围栏
 * @param initialApproach 首轮会话已形成的执行建议，可为空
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
 */
@Builder(toBuilder = true)
public record RunInput(
    RunLease lease,
    String goal,
    String initialApproach,
    String modelId,
    String modelVersion,
    HistoryWindow history,
    List<VisibleWorkRef> visibleRefs,
    String previousOutput,
    ExecutionPolicySnapshot policy,
    CapabilitySnapshot capabilities,
    DocumentWorkflowSource workflow,
    List<DeliveryRequirement> deliveryRequirements) {
  public RunInput {
    visibleRefs = visibleRefs == null ? List.of() : List.copyOf(visibleRefs);
    deliveryRequirements =
        deliveryRequirements == null ? List.of() : List.copyOf(deliveryRequirements);
  }
}

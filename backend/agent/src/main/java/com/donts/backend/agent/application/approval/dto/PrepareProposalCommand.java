package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.agent.application.task.dto.RunLease;
import lombok.Builder;

/**
 * 持久化新建审批提案的命名构造命令，统一携带交付项绑定与强类型提案内容。
 *
 * @param lease 本次运行的可信租约围栏
 * @param callId 对应的工具调用或工作流步骤标识
 * @param deliveryId 可选绑定的交付项标识，用于回执归属核实
 * @param targetId 目标资源标识
 * @param baseRevision 目标资源基准修订号
 * @param summary 供用户审阅的提案摘要
 * @param content 强类型提案内容
 * @param body 可选的预计算编码正文与摘要（工作流冻结场景使用），常规场景为空
 */
@Builder(toBuilder = true)
public record PrepareProposalCommand(
    RunLease lease,
    String callId,
    String deliveryId,
    String targetId,
    long baseRevision,
    String summary,
    ProposalContent content,
    PreparedProposalBody body) {}

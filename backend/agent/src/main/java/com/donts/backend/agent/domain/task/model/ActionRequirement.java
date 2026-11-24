package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.Builder;

/**
 * 外部受控连接操作交付要求；严格区分已核实完成、等待批准与结果未知三种状态。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param connectionId 目标外部连接标识，可为空
 * @param toolName 目标外部工具名称，可为空
 * @param required 是否为本轮必选交付项
 */
@Builder(toBuilder = true)
public record ActionRequirement(
    String deliveryId,
    long goalRevision,
    String label,
    String connectionId,
    String toolName,
    boolean required)
    implements DeliveryRequirement {
  public ActionRequirement {
    if (deliveryId == null
        || deliveryId.isBlank()
        || goalRevision < 1
        || label == null
        || label.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    deliveryId = deliveryId.strip();
    label = label.strip();
  }

  @Override
  public DeliveryKind deliveryKind() {
    return DeliveryKind.MCP_ACTION;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    // 1. 按“已执行确认 > 结果待核实 > 待用户批准”的优先级归集外部操作证据。
    UnknownActionEvidence unknown = null;
    PendingActionEvidence pending = null;
    if (evidence != null) {
      for (DeliveryEvidence item : evidence) {
        if (item instanceof ExecutedActionEvidence executed
            && deliveryId.equals(executed.deliveryId())) {
          return DeliveryItem.builder()
              .deliveryId(deliveryId)
              .kind(DeliveryKind.MCP_ACTION.getCode())
              .label(label)
              .required(required)
              .status(DeliveryStatus.DELIVERED.getCode())
              .ref(executed.ref())
              .receiptOperationId(executed.operationId())
              .build();
        }
        if (item instanceof UnknownActionEvidence candidate
            && deliveryId.equals(candidate.deliveryId())) {
          unknown = candidate;
        } else if (item instanceof PendingActionEvidence candidate
            && deliveryId.equals(candidate.deliveryId())) {
          pending = candidate;
        }
      }
    }
    // 2. 远端结果未知时绝不自动重放，显式引导用户或系统核实原操作。
    if (unknown != null) {
      ProposalRef ref =
          new ProposalRef(unknown.proposalId(), DeliveryKind.MCP_ACTION.getCode(), null);
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.MCP_ACTION.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.UNKNOWN.getCode())
          .ref(ref)
          .reason(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode())
          .nextAction("reconcile_proposal")
          .receiptOperationId(unknown.operationId())
          .build();
    }
    if (pending != null) {
      ProposalRef ref =
          new ProposalRef(pending.proposalId(), pending.proposalKind(), pending.targetId());
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.MCP_ACTION.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.PENDING_APPROVAL.getCode())
          .ref(ref)
          .reason(TaskBlockerCode.APPROVAL_REQUIRED.getCode())
          .nextAction("confirm_proposal")
          .build();
    }
    return DeliveryItem.builder()
        .deliveryId(deliveryId)
        .kind(DeliveryKind.MCP_ACTION.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.INCOMPLETE.getCode())
        .reason(TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode())
        .nextAction(AgentToolNames.PREPARE_CONNECTION_ACTION)
        .build();
  }
}

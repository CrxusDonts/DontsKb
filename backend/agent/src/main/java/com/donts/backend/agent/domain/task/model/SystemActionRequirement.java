package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.Builder;

/**
 * 通用系统级写操作交付要求；仅在提案已批准并落盘回执后认定为已交付。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param required 是否为本轮必选交付项
 */
@Builder(toBuilder = true)
public record SystemActionRequirement(
    String deliveryId, long goalRevision, String label, boolean required)
    implements DeliveryRequirement {
  public SystemActionRequirement {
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
    return DeliveryKind.SYSTEM_ACTION;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    PendingActionEvidence pending = null;
    if (evidence != null) {
      for (DeliveryEvidence item : evidence) {
        if (item instanceof ExecutedActionEvidence executed
            && deliveryId.equals(executed.deliveryId())) {
          return DeliveryItem.builder()
              .deliveryId(deliveryId)
              .kind(DeliveryKind.SYSTEM_ACTION.getCode())
              .label(label)
              .required(required)
              .status(DeliveryStatus.DELIVERED.getCode())
              .ref(executed.ref())
              .receiptOperationId(executed.operationId())
              .build();
        }
        if (item instanceof PendingActionEvidence candidate
            && deliveryId.equals(candidate.deliveryId())) {
          pending = candidate;
        }
      }
    }
    if (pending != null) {
      ProposalRef ref =
          new ProposalRef(pending.proposalId(), pending.proposalKind(), pending.targetId());
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.SYSTEM_ACTION.getCode())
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
        .kind(DeliveryKind.SYSTEM_ACTION.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.INCOMPLETE.getCode())
        .reason(TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode())
        .nextAction("system_action")
        .build();
  }
}

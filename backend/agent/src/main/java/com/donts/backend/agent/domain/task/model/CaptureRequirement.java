package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;

/**
 * 收集条目写入交付要求；仅在收集模块返回权威写入回执后才认定已交付。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param required 是否为本轮必选交付项
 */
public record CaptureRequirement(
    String deliveryId, long goalRevision, String label, boolean required)
    implements DeliveryRequirement {
  /**
   * 提案待审批状态编码。
   */
  private static final String STATUS_PENDING = "pending";

  /**
   * 提案执行中状态编码。
   */
  private static final String STATUS_EXECUTING = "executing";

  /**
   * 提案结果未知状态编码。
   */
  private static final String STATUS_UNKNOWN = "unknown";

  public CaptureRequirement {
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
    return DeliveryKind.CAPTURE_NOTE;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    // 1. 优先识别正式写入收集箱的回执证据。
    PreparedCaptureEvidence prepared = null;
    if (evidence != null) {
      for (DeliveryEvidence item : evidence) {
        if (item instanceof SavedCaptureEvidence saved && deliveryId.equals(saved.deliveryId())) {
          return DeliveryItem.builder()
              .deliveryId(deliveryId)
              .kind(DeliveryKind.CAPTURE_NOTE.getCode())
              .label(label)
              .required(required)
              .status(DeliveryStatus.DELIVERED.getCode())
              .ref(saved.ref())
              .receiptOperationId(saved.operationId())
              .build();
        }
        if (item instanceof PreparedCaptureEvidence candidate
            && deliveryId.equals(candidate.deliveryId())) {
          prepared = candidate;
        }
      }
    }
    // 2. 存在未决收集提案时按审批状态投影，避免未批准即显示完成。
    if (prepared != null) {
      WorkRef ref =
          prepared.proposalId() != null && !prepared.proposalId().isBlank()
              ? new ProposalRef(prepared.proposalId(), DeliveryKind.CAPTURE_NOTE.getCode(), null)
              : null;
      if (STATUS_PENDING.equals(prepared.proposalStatus())) {
        return DeliveryItem.builder()
            .deliveryId(deliveryId)
            .kind(DeliveryKind.CAPTURE_NOTE.getCode())
            .label(label)
            .required(required)
            .status(DeliveryStatus.PENDING_APPROVAL.getCode())
            .ref(ref)
            .reason(TaskBlockerCode.APPROVAL_REQUIRED.getCode())
            .nextAction("confirm_proposal")
            .build();
      }
      if (STATUS_EXECUTING.equals(prepared.proposalStatus())
          || STATUS_UNKNOWN.equals(prepared.proposalStatus())) {
        return DeliveryItem.builder()
            .deliveryId(deliveryId)
            .kind(DeliveryKind.CAPTURE_NOTE.getCode())
            .label(label)
            .required(required)
            .status(DeliveryStatus.UNKNOWN.getCode())
            .ref(ref)
            .reason(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode())
            .nextAction("reconcile_proposal")
            .build();
      }
    }
    return DeliveryItem.builder()
        .deliveryId(deliveryId)
        .kind(DeliveryKind.CAPTURE_NOTE.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.INCOMPLETE.getCode())
        .reason(TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode())
        .nextAction(AgentToolNames.CREATE_CAPTURE_NOTE)
        .build();
  }
}

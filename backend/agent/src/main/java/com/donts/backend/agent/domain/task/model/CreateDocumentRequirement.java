package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;

/**
 * 正式新建知识文档的交付要求；以知识模块返回的新建文档回执为交付依据。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param required 是否为本轮必选交付项
 */
public record CreateDocumentRequirement(
    String deliveryId, long goalRevision, String label, boolean required)
    implements DeliveryRequirement {
  /**
   * 待用户确认的提案状态编码。
   */
  private static final String STATUS_PENDING = "pending";

  /**
   * 执行中状态编码。
   */
  private static final String STATUS_EXECUTING = "executing";

  /**
   * 结果待核实状态编码。
   */
  private static final String STATUS_UNKNOWN = "unknown";

  public CreateDocumentRequirement {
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
    return DeliveryKind.DOCUMENT_CREATE;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    // 1. 优先识别正式创建文档的业务回执。
    PreparedDocumentEvidence prepared = null;
    if (evidence != null) {
      for (DeliveryEvidence item : evidence) {
        if (item instanceof CreatedDocumentEvidence created
            && deliveryId.equals(created.deliveryId())) {
          return DeliveryItem.builder()
              .deliveryId(deliveryId)
              .kind(DeliveryKind.DOCUMENT_CREATE.getCode())
              .label(label)
              .required(required)
              .status(DeliveryStatus.DELIVERED.getCode())
              .ref(created.ref())
              .receiptOperationId(created.operationId())
              .build();
        }
        if (item instanceof PreparedDocumentEvidence candidate
            && deliveryId.equals(candidate.deliveryId())) {
          prepared = candidate;
        }
      }
    }
    // 2. 未确认的新建提案按审批/未知/草稿状态返回，不提前宣告完成。
    if (prepared != null) {
      WorkRef ref =
          prepared.proposalId() != null && !prepared.proposalId().isBlank()
              ? new ProposalRef(prepared.proposalId(), DeliveryKind.DOCUMENT_CREATE.getCode(), null)
              : null;
      if (STATUS_PENDING.equals(prepared.proposalStatus())) {
        return DeliveryItem.builder()
            .deliveryId(deliveryId)
            .kind(DeliveryKind.DOCUMENT_CREATE.getCode())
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
            .kind(DeliveryKind.DOCUMENT_CREATE.getCode())
            .label(label)
            .required(required)
            .status(DeliveryStatus.UNKNOWN.getCode())
            .ref(ref)
            .reason(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode())
            .nextAction("reconcile_proposal")
            .build();
      }
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.DOCUMENT_CREATE.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.DRAFT.getCode())
          .ref(ref)
          .reason(TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode())
          .nextAction(AgentToolNames.APPLY_DOCUMENT_CANDIDATE)
          .build();
    }
    return DeliveryItem.builder()
        .deliveryId(deliveryId)
        .kind(DeliveryKind.DOCUMENT_CREATE.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.INCOMPLETE.getCode())
        .reason(TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode())
        .nextAction(AgentToolNames.PREPARE_DOCUMENT_CREATE)
        .build();
  }
}

package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Comparator;
import java.util.List;
import lombok.Builder;

/**
 * 正式文章编辑交付要求；仅当权威编辑回执精确绑定本要求且产出严格递增的新修订时才视为已交付。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param documentId 目标知识文档标识
 * @param baseRevision 发起修改时的基准文档修订号
 * @param required 是否为本轮必选交付项
 */
@Builder(toBuilder = true)
public record EditRequirement(
    String deliveryId,
    long goalRevision,
    String label,
    String documentId,
    long baseRevision,
    boolean required)
    implements DeliveryRequirement {
  /**
   * 提案待用户审批的持久化状态编码。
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

  public EditRequirement {
    if (deliveryId == null
        || deliveryId.isBlank()
        || goalRevision < 1
        || label == null
        || label.isBlank()
        || documentId == null
        || documentId.isBlank()
        || baseRevision < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    deliveryId = deliveryId.strip();
    label = label.strip();
    documentId = documentId.strip();
  }

  /**
   * 判断一条证据是否直接满足本编辑交付要求（同一交付项、同一文档且保存了更新后的修订）。
   *
   * @param evidence 待检验的交付证据
   * @return 满足要求时返回 true
   */
  public boolean fulfilledBy(DeliveryEvidence evidence) {
    return evidence instanceof SavedEditEvidence saved && equals(saved.appliedTo());
  }

  @Override
  public DeliveryKind deliveryKind() {
    return DeliveryKind.DOCUMENT_EDIT;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    List<DeliveryEvidence> facts = evidence == null ? List.of() : evidence;
    PreparedEditEvidence prepared =
        facts.stream()
            .filter(PreparedEditEvidence.class::isInstance)
            .map(PreparedEditEvidence.class::cast)
            .filter(
                item ->
                    deliveryId.equals(item.deliveryId()) && documentId.equals(item.documentId()))
            .max(Comparator.comparingInt(EditRequirement::decisionPriority))
            .orElse(null);
    if (prepared != null && decisionPriority(prepared) > 0) {
      return evaluatePrepared(prepared);
    }
    SavedEditEvidence saved =
        facts.stream()
            .filter(this::fulfilledBy)
            .map(SavedEditEvidence.class::cast)
            .max(Comparator.comparingLong(SavedEditEvidence::savedRevision))
            .orElse(null);
    if (saved != null) {
      DocumentRef savedDoc = new DocumentRef(documentId, saved.savedRevision());
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.DOCUMENT_EDIT.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.DELIVERED.getCode())
          .ref(savedDoc)
          .receiptOperationId(saved.operationId())
          .build();
    }
    // 2. 若已提交提案待批或结果未知，按提案权威状态返回对应交付态；候选未提交审批只记为草稿。
    if (prepared != null) {
      return evaluatePrepared(prepared);
    }
    DocumentRef targetDoc = new DocumentRef(documentId, baseRevision);
    return DeliveryItem.builder()
        .deliveryId(deliveryId)
        .kind(DeliveryKind.DOCUMENT_EDIT.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.INCOMPLETE.getCode())
        .ref(targetDoc)
        .reason(TaskBlockerCode.EDIT_CHECK_FAILED.getCode())
        .nextAction(AgentToolNames.APPLY_DOCUMENT_CANDIDATE)
        .build();
  }

  private static int decisionPriority(PreparedEditEvidence item) {
    if (STATUS_UNKNOWN.equals(item.proposalStatus())
        || STATUS_EXECUTING.equals(item.proposalStatus())) {
      return 2;
    }
    return STATUS_PENDING.equals(item.proposalStatus()) ? 1 : 0;
  }

  private DeliveryItem evaluatePrepared(PreparedEditEvidence prepared) {
    WorkRef ref =
        prepared.proposalId() != null && !prepared.proposalId().isBlank()
            ? new ProposalRef(
                prepared.proposalId(), DeliveryKind.DOCUMENT_EDIT.getCode(), documentId)
            : new DocumentRef(documentId, baseRevision);
    if (STATUS_PENDING.equals(prepared.proposalStatus())) {
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.DOCUMENT_EDIT.getCode())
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
          .kind(DeliveryKind.DOCUMENT_EDIT.getCode())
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
        .kind(DeliveryKind.DOCUMENT_EDIT.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.DRAFT.getCode())
        .ref(ref)
        .reason(TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode())
        .nextAction(AgentToolNames.APPLY_DOCUMENT_CANDIDATE)
        .build();
  }
}

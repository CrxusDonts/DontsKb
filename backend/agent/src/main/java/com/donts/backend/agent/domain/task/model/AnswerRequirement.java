package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * 面向用户的直接文字答复交付要求；要求非空、在字节预算内且全部引用经过阅读校验。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param required 是否为本轮必选交付项
 */
public record AnswerRequirement(
    String deliveryId, long goalRevision, String label, boolean required)
    implements DeliveryRequirement {
  /**
   * 答复正文最大 UTF-8 字节预算。
   */
  private static final int MAX_ANSWER_BYTES = 65536;

  public AnswerRequirement {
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
    return DeliveryKind.ANSWER;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    // 1. 优先匹配绑定同一 deliveryId 的答复证据，其次匹配默认答复证据（deliveryId 为空）。
    AnswerEvidence matched = null;
    if (evidence != null) {
      for (DeliveryEvidence item : evidence) {
        if (item instanceof AnswerEvidence candidate
            && (candidate.deliveryId() == null || deliveryId.equals(candidate.deliveryId()))) {
          matched = candidate;
          if (deliveryId.equals(candidate.deliveryId())) {
            break;
          }
        }
      }
    }
    // 2. 无答复或答复为空/超限时判为未完成；引用未核验时标明调研引用校验失败。
    if (matched == null
        || matched.text() == null
        || matched.text().isBlank()
        || matched.text().getBytes(StandardCharsets.UTF_8).length > MAX_ANSWER_BYTES) {
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.ANSWER.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.INCOMPLETE.getCode())
          .reason(TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode())
          .nextAction("provide_final_answer")
          .build();
    }
    if (!matched.citationsValid()) {
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.ANSWER.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.INCOMPLETE.getCode())
          .reason(TaskBlockerCode.ANSWER_CITATIONS_UNVERIFIED.getCode())
          .nextAction("verify_material_citations")
          .build();
    }
    return DeliveryItem.builder()
        .deliveryId(deliveryId)
        .kind(DeliveryKind.ANSWER.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.DELIVERED.getCode())
        .build();
  }
}
